import {
    assert,
    fs,
    os,
    path,
    test,
    runCliMain,
    runLegacyCliMain,
    runLegacyMcpMain,
    runInit,
    runScan,
    contextModule,
    taskModule,
    computeContextFreshness,
    createMcpServer,
    MCP_CAPABILITY_TIERS,
    buildMcpCapabilityPolicy,
    appendLoopEvent,
    listRecentLoopEvents,
    validateRuntimeContract,
    CONTEXT_BUDGET,
    budgetJsonPayload,
    estimateTokenUnits,
    serializeCompactJson,
    detectHumanLanguage,
    formatAuditProtocolOutput,
    formatCompactOutput,
    formatCompactReport,
    formatSmartProtocolOutput,
    compressionModule,
    computeRelevanceScore,
    rankFilesForContext,
    generateSystemOverviewContent,
    originalCwd,
    rmTempDirTolerant,
    withTempProject,
    writeFile,
    withCapturedConsole,
    withMutedConsole,
    minimalRegistry,
    minimalTask,
    humanConfirmation,
    assertCompactJsonText,
    withMcpServer,
    callMcpTool,
} from "./test-utils.js";

test("runtime output presentation supports compact, smart protocol, and audit modes", () => {
    const compact = formatCompactOutput({
        state: "REVIEW",
        goal: "Code health review (read-only)",
        scope: ["bin", "src", "test"],
        checks: ["architecture", "CLI behavior", "testing gaps"],
        tests: "Not run",
        need: "Confirm / Adjust / Cancel",
    });
    assert.match(compact, /^State: REVIEW/);
    assert.match(compact, /Goal:\nCode health review/);
    assert.doesNotMatch(compact, /confirmation-protocol|## State|allow_file_edits|Definition of Done/);

    const smart = formatSmartProtocolOutput({
        files: ["src/task.js", "test/cli.test.js"],
        reason: "Source file modifications required.",
        commands: ["npm test"],
        need: "Confirm / Adjust / Cancel",
    });
    assert.match(smart, /^Need confirmation/);
    assert.match(smart, /Files:\n\n\* src\/task\.js/);
    assert.match(smart, /Commands:\n\n\* npm test/);
    assert.doesNotMatch(smart, /## State|allow_commands/);

    const audit = formatAuditProtocolOutput({
        state: "TASK_DRAFT",
        mode: "REVIEW",
        gating: { allowFileEdits: false, allowCommands: false },
        next: "TASK_CONFIRM",
        output: "Full protocol detail.",
        confirm: "Confirm / Adjust / Cancel",
    });
    assert.match(audit, /protocol: confirmation-protocol\/v1/);
    assert.match(audit, /allow_file_edits: false/);
    assert.match(audit, /## Confirm/);
});

test("runtime output presentation localizes only human-facing labels", () => {
    assert.equal(detectHumanLanguage("请帮我检查这个项目"), "zh");
    assert.equal(detectHumanLanguage("Please review this project"), "en");
    assert.equal(detectHumanLanguage(""), "en");

    const compact = formatCompactOutput({
        state: "REVIEW",
        goal: "代码健康巡检（只读）",
        scope: ["bin", "src", "test"],
        checks: ["architecture", "CLI behavior", "governance consistency"],
        tests: "Not run",
        need: "Confirm / Adjust / Cancel",
        userText: "请帮我检查这个项目",
    });
    assert.match(compact, /^State: REVIEW/);
    assert.match(compact, /目标 Goal:\n代码健康巡检/);
    assert.match(compact, /范围 Scope:\n\n\* bin/);
    assert.match(compact, /测试 Tests:\nNot run/);
    assert.match(compact, /下一步 Need:\nConfirm \/ Adjust \/ Cancel/);
    assert.doesNotMatch(compact, /状态|审查|确认 \/ 调整|allow_file_edits/);

    const smart = formatSmartProtocolOutput({
        files: ["src/task.js"],
        commands: ["npm test"],
        reason: "Source modifications required.",
        need: "Confirm / Adjust / Cancel",
        humanLanguage: "zh",
    });
    assert.match(smart, /^需要确认 Need confirmation/);
    assert.match(smart, /文件 Files:\n\n\* src\/task\.js/);
    assert.match(smart, /命令 Commands:\n\n\* npm test/);
    assert.match(smart, /原因 Reason:\nSource modifications required/);

    const audit = formatAuditProtocolOutput({
        state: "TASK_DRAFT",
        mode: "REVIEW",
        gating: { allowFileEdits: false, allowCommands: false },
        next: "TASK_CONFIRM",
        output: "审计说明可以跟随用户语言。",
        confirm: "Confirm / Adjust / Cancel",
    });
    assert.match(audit, /## State/);
    assert.match(audit, /protocol: confirmation-protocol\/v1/);
    assert.match(audit, /state: TASK_DRAFT/);
    assert.match(audit, /allow_file_edits: false/);
    assert.doesNotMatch(audit, /协议|允许编辑文件|状态:/);
});

test("runtime compact reports prefer example over before-after comparison", () => {
    const report = formatCompactReport({
        done: ["Compact output enabled"],
        changed: ["src/runtime/output-presentation.js - report formatter"],
        example: [
            "State: REVIEW",
            "",
            "Goal:",
            "Code health review (read-only)",
            "",
            "Tests:",
            "Not run",
            "",
            "Need:",
            "Confirm / Adjust / Cancel",
        ].join("\n"),
        tests: ["npm test passed: 34/34", "npm pack --dry-run passed"],
        risk: "Low",
        remaining: "None",
    });

    assert.match(report, /^Done:/);
    assert.match(report, /Example:\n\nState: REVIEW/);
    assert.match(report, /Tests:\n\n\* npm test passed/);
    assert.doesNotMatch(report, /Before\/After|Before:|After:/);

    const zhReport = formatCompactReport({
        done: ["默认报告使用 Example"],
        example: "State: REVIEW",
        tests: ["npm test passed"],
        risk: "Low",
        remaining: "None",
        humanLanguage: "zh",
    });
    assert.match(zhReport, /^完成 Done:/);
    assert.match(zhReport, /示例 Example:\n\nState: REVIEW/);
    assert.doesNotMatch(zhReport, /Before\/After|前后对比/);
});

test("gate status is compact by default and audit-only for protocol metadata", async () => {
    await withTempProject(async () => {
        const compact = await withCapturedConsole(() => runCliMain(["gate", "status"]));
        const compactText = compact.output.join("\n");
        assert.match(compactText, /^State: GATE/);
        assert.match(compactText, /Need:\nConfirm task/);
        assert.doesNotMatch(compactText, /## State|confirmation-protocol|allow_file_edits/);

        const audit = await withCapturedConsole(() => runCliMain(["gate", "status", "--audit"]));
        const auditText = audit.output.join("\n");
        assert.match(auditText, /## State/);
        assert.match(auditText, /protocol: confirmation-protocol\/v1/);
        assert.match(auditText, /allow_file_edits: false/);
    });
});

test("runtime/v1 validator accepts active runtime context/task envelopes", async () => {
    await withTempProject(async () => {
        await withMutedConsole(() => runInit());
        writeFile("package.json", JSON.stringify({ name: "runtime-validator-envelope", version: "0.0.0", type: "module" }, null, 4) + "\n");
        writeFile("src/index.js", "export const value = 1;\n");
        writeFile("task/task.md", minimalRegistry());
        writeFile("task/T-001-core-runtime.md", minimalTask());

        await withMutedConsole(() => runScan());

        const runtimeContext = JSON.parse(fs.readFileSync(path.resolve(".aidw/runtime/context.json"), "utf-8"));
        const runtimeTask = JSON.parse(fs.readFileSync(path.resolve(".aidw/runtime/task.json"), "utf-8"));

        const contextValidation = validateRuntimeContract(runtimeContext);
        const taskValidation = validateRuntimeContract(runtimeTask);

        assert.equal(contextValidation.valid, true, contextValidation.errors.join("; "));
        assert.equal(taskValidation.valid, true, taskValidation.errors.join("; "));
    });
});

test("runtime/v1 validator rejects invalid or missing envelope fields", () => {
    const missingEnvelope = {
        schemaVersion: "runtime/v1",
        generatedAt: new Date().toISOString(),
        source: { generatedBy: "test", inputs: [] },
    };

    const badPayloadShape = {
        schemaVersion: "runtime/v1",
        generatedAt: new Date().toISOString(),
        source: { generatedBy: "test", inputs: [] },
        kind: "context",
        payload: [],
    };

    const missingFieldResult = validateRuntimeContract(missingEnvelope);
    const badPayloadResult = validateRuntimeContract(badPayloadShape);

    assert.equal(missingFieldResult.valid, false);
    assert.ok(missingFieldResult.errors.some((item) => item.includes("kind: missing")));
    assert.ok(missingFieldResult.errors.some((item) => item.includes("payload: missing")));

    assert.equal(badPayloadResult.valid, false);
    assert.ok(badPayloadResult.errors.some((item) => item.includes("payload: must be an object")));
});

test("runtime/v1 validator does not accept legacy contract shape", () => {
    const legacyContract = {
        schemaVersion: "runtime/v1",
        runtimeVersion: "1",
        repoRoot: ".",
        workset: { mode: "compact", files: [], summary: "old", text: "old" },
        prompt: "old",
        risks: [],
        nextActions: [],
        executionState: null,
    };

    const result = validateRuntimeContract(legacyContract);

    assert.equal(result.valid, false);
    assert.ok(result.errors.some((item) => item.includes("runtimeVersion: legacy runtime-contract field")));
    assert.ok(result.errors.some((item) => item.includes("repoRoot: legacy runtime-contract field")));
    assert.ok(result.errors.some((item) => item.includes("workset: legacy runtime-contract field")));
    assert.ok(result.errors.some((item) => item.includes("kind: missing")));
    assert.ok(result.errors.some((item) => item.includes("payload: missing")));
});

test("CLI context/task defaults are JSON-first, bounded, and avoid full .aidw markdown injection", async () => {
    await withTempProject(async () => {
        await withMutedConsole(() => runInit());
        writeFile("package.json", JSON.stringify({ name: "context-diet", version: "0.0.0", type: "module" }, null, 4) + "\n");
        writeFile("src/main.js", "export function main() { return 1; }\n");
        writeFile("task/task.md", minimalRegistry());
        writeFile("task/T-001-core-runtime.md", minimalTask());
        await withMutedConsole(() => runScan());

        const commands = [
            ["context", "brief"],
            ["context", "next-task"],
            ["context", "workset", "T-001"],
            ["task", "prompt", "T-001"],
            ["task", "checklist", "T-001"],
            ["task", "pr", "T-001"],
        ];

        for (const args of commands) {
            process.exitCode = 0;
            const { output } = await withCapturedConsole(() => runCliMain(args));
            assert.equal(process.exitCode, 0, args.join(" "));
            const text = output.join("\n").trim();
            assert.ok(text.startsWith("{"), args.join(" "));
            assert.ok(!text.startsWith("#"), args.join(" "));
            assert.doesNotMatch(text, /\n##\s/);
            assert.doesNotMatch(text, /\.aidw\/AI_project\.md|\.aidw\/workflow\.md|\.aidw\/rules-canonical\.md/);
            let parsed;
            try {
                parsed = JSON.parse(text);
            } catch {
                assert.fail(`Expected JSON output: ${args.join(" ")}`);
            }
            assertCompactJsonText(text, args.join(" "));
            assert.equal(parsed.schemaVersion, "runtime/v1", args.join(" "));
            assert.equal(parsed.interface, "cli", args.join(" "));

            if (args[0] === "context" && args[1] === "workset") {
                assert.ok(Array.isArray(parsed.workset.files));
                assert.ok(parsed.workset.files.length <= 10);
                assert.ok(Array.isArray(parsed.workset.entrypoints));
                assert.ok(parsed.workset.entrypoints.length <= 12);
                assert.ok(Array.isArray(parsed.workset.riskAreas));
                assert.ok(parsed.workset.riskAreas.length <= 10);
            }

            if (args[0] === "task" && args[1] === "prompt") {
                assert.ok(Array.isArray(parsed.task.scope));
                assert.ok(parsed.task.scope.length <= 16);
                assert.ok(Array.isArray(parsed.task.requirements));
                assert.ok(parsed.task.requirements.length <= 16);
                assert.ok(Array.isArray(parsed.task.acceptanceCriteria));
                assert.ok(parsed.task.acceptanceCriteria.length <= 16);
                assert.equal(parsed.task.testCommand?.includes("```"), false);
            }

            assert.ok(estimateTokenUnits(text) <= CONTEXT_BUDGET.maxApproxTokenUnits, args.join(" "));
        }
    });
});

test("runtime budget helper truncates oversized payloads deterministically", () => {
    const payload = {
        schemaVersion: "runtime/v1",
        z: "z".repeat(5000),
        a: Array.from({ length: 100 }, (_, index) => `item-${index}`),
        nested: {
            c: Array.from({ length: 100 }, (_, index) => index),
            b: "b".repeat(4000),
        },
    };

    const budgeted = budgetJsonPayload(payload, {
        maxArrayItems: 5,
        maxStringLength: 64,
        maxNestedDepth: 4,
        maxPayloadBytes: 700,
    });
    const budgetedText = serializeCompactJson(budgeted);
    const budgetedRepeat = budgetJsonPayload(payload, {
        maxArrayItems: 5,
        maxStringLength: 64,
        maxNestedDepth: 4,
        maxPayloadBytes: 700,
    });

    assert.ok(Buffer.byteLength(budgetedText, "utf8") <= 700);
    assert.deepEqual(Object.keys(budgeted), ["a", "nested", "schemaVersion", "z"]);
    assert.ok(Array.isArray(budgeted.a));
    assert.ok(budgeted.a.length <= 5);
    assert.ok(Array.isArray(budgeted.nested.c));
    assert.ok(budgeted.nested.c.length <= 5);
    assert.ok(budgeted.z.length <= 64);
    assert.equal(serializeCompactJson(budgetedRepeat), budgetedText);
});

test("runtime budget enforces approximate token units and drops optional sections first", () => {
    const payload = {
        schemaVersion: "runtime/v1",
        interface: "mcp",
        context: {
            summary: "summary".repeat(120),
            risks: Array.from({ length: 40 }, (_, index) => `risk-${index}`),
            files: Array.from({ length: 80 }, (_, index) => ({
                path: `src/feature/${String(index).padStart(3, "0")}.js`,
                description: "detail".repeat(30),
            })),
        },
        optional: {
            debug: "debug".repeat(200),
            notes: Array.from({ length: 40 }, (_, index) => `note-${index}`),
        },
    };

    const budgeted = budgetJsonPayload(payload, {
        maxPayloadBytes: 2400,
        maxApproxTokenUnits: 260,
        maxStringLength: 100,
        maxArrayItems: 10,
        maxObjectKeysPerSection: 8,
        optionalPaths: ["optional"],
    });
    const text = serializeCompactJson(budgeted).trim();

    assert.ok(Buffer.byteLength(text, "utf8") <= 2400);
    assert.ok(estimateTokenUnits(text) <= 260);
    assert.deepEqual(Object.keys(budgeted).sort(), ["context", "interface", "optional", "schemaVersion"]);
    assert.equal(Array.isArray(budgeted.optional), false);
    assert.equal(budgeted.optional, null);
});

test("oversize reduction preserves required runtime envelope and section keys", () => {
    const payload = {
        schemaVersion: "runtime/v1",
        interface: "mcp",
        kind: "task-prompt",
        task: {
            id: "T-001",
            title: "Very long title ".repeat(100),
            status: "todo",
            priority: "high",
            facts: {
                goal: "Goal ".repeat(200),
                scope: Array.from({ length: 100 }, (_, index) => `scope-${index}`),
            },
        },
        context: {
            entrypoints: Array.from({ length: 100 }, (_, index) => `entry-${index}`),
            riskAreas: Array.from({ length: 100 }, (_, index) => `risk-${index}`),
        },
    };

    const budgeted = budgetJsonPayload(payload, {
        maxPayloadBytes: 220,
        maxApproxTokenUnits: 80,
        maxStringLength: 40,
        maxArrayItems: 3,
        maxNestedDepth: 8,
    });

    assert.equal(budgeted.schemaVersion, "runtime/v1");
    assert.equal(typeof budgeted.interface, "string");
    assert.equal(typeof budgeted.kind, "string");
    assert.ok(Object.hasOwn(budgeted, "task"));
    assert.ok(Object.hasOwn(budgeted, "context"));
    assert.ok(Object.hasOwn(budgeted.task, "id"));
    assert.ok(Object.hasOwn(budgeted.task, "title"));
    assert.ok(Object.hasOwn(budgeted.task, "status"));
    assert.ok(Object.hasOwn(budgeted.task, "priority"));
});

test("extreme oversize payload returns minimal valid schema shape", () => {
    const payload = {
        schemaVersion: "runtime/v1",
        interface: "cli",
        kind: "context-workset",
        task: {
            id: "T-001",
            title: "x".repeat(10_000),
            status: "todo",
            priority: "high",
        },
        workset: {
            files: Array.from({ length: 1_000 }, (_, index) => ({
                path: `src/file-${index}.js`,
                description: "y".repeat(200),
            })),
        },
    };

    const budgeted = budgetJsonPayload(payload, {
        maxPayloadBytes: 64,
        maxApproxTokenUnits: 20,
        maxStringLength: 16,
        maxArrayItems: 1,
        maxNestedDepth: 8,
    });

    assert.equal(budgeted.schemaVersion, "runtime/v1");
    assert.equal(Object.hasOwn(budgeted, "interface"), true);
    assert.equal(Object.hasOwn(budgeted, "kind"), true);
    assert.equal(Object.hasOwn(budgeted, "task"), true);
    assert.equal(Object.hasOwn(budgeted, "workset"), true);
    assert.equal(Object.hasOwn(budgeted, "_truncation"), true);
    assert.equal(budgeted._truncation?.reduced, true);
    assert.equal(budgeted._truncation?.reason, "budget_limit");
});

test("context loop history stays bounded and deterministic", async () => {
    await withTempProject(async () => {
        await withMutedConsole(() => runInit());

        for (let index = 0; index < 80; index += 1) {
            appendLoopEvent({ type: "test", taskId: "T-001", command: `npm test -- ${index}`, exitCode: index % 3 === 0 ? 1 : 0 });
        }

        const events = listRecentLoopEvents({ limit: 999, maxBytes: 999999, taskId: "T-001" });
        assert.ok(events.length <= CONTEXT_BUDGET.maxLoopEvents);
        const timestamps = events.map((event) => String(event.at ?? ""));
        const sorted = [...timestamps].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
        assert.deepEqual(timestamps, sorted);
    });
});

test("legacy markdown builders are not exported and active JSON-first exports are intact", () => {
    // context.js: dead builders removed, active exports intact
    assert.equal(typeof contextModule.buildWorksetContext, "function", "buildWorksetContext must remain (used by virtual-task)");
    assert.equal(typeof contextModule.runContext, "function", "runContext must remain");
    assert.equal(contextModule.buildNextTask, undefined, "buildNextTask was dead code and must not be exported");

    // task.js: dead builders removed, active exports intact
    assert.equal(typeof taskModule.buildTaskPrompt, "function", "buildTaskPrompt must remain (used by virtual-task)");
    assert.equal(typeof taskModule.runTask, "function", "runTask must remain");
    assert.equal(taskModule.buildTaskPrDescription, undefined, "buildTaskPrDescription was dead code and must not be exported");
    assert.equal(taskModule.buildTaskChecklist, undefined, "buildTaskChecklist was dead code and must not be exported");
});

test("context-compression does not export computeRelevanceScore or filterRelevantFiles (dead duplicates removed)", () => {
    assert.equal(compressionModule.computeRelevanceScore, undefined,
        "computeRelevanceScore was a dead duplicate with incompatible signature and must not be exported from context-compression");
    assert.equal(compressionModule.filterRelevantFiles, undefined,
        "filterRelevantFiles was a dead duplicate with incompatible argument order and must not be exported from context-compression");
    // Active exports must remain
    assert.equal(typeof compressionModule.computeContextHash, "function");
    assert.equal(typeof compressionModule.scoreContextCacheability, "function");
    assert.equal(typeof compressionModule.detectSemanticDuplication, "function");
    assert.equal(typeof compressionModule.normalizeRuleText, "function");
    assert.equal(typeof compressionModule.buildEscalationDecision, "function");
    assert.equal(typeof compressionModule.buildContextCompressionMetrics, "function");
});

test("computeRelevanceScore from context-relevance is deterministic (same inputs produce same output)", () => {
    const context = { allFilePaths: ["src/a.js", "src/b.js"], recentFiles: [] };
    const r1 = computeRelevanceScore("src/a.js", "src/b.js", context);
    const r2 = computeRelevanceScore("src/a.js", "src/b.js", context);
    assert.equal(typeof r1.score, "number");
    assert.equal(r1.score, r2.score, "score must be deterministic");
    assert.deepEqual(r1.reasons, r2.reasons, "reasons must be deterministic");
    assert.equal(r1.distance, r2.distance, "distance must be deterministic");
});

test("rankFilesForContext produces stable order for equal-score files", () => {
    const context = { allFilePaths: [], recentFiles: [] };
    const files = ["src/z.js", "src/a.js", "src/m.js"];
    const run1 = rankFilesForContext("src/source.js", [...files], context).map((r) => r.file);
    const run2 = rankFilesForContext("src/source.js", [...files.slice().reverse()], context).map((r) => r.file);
    assert.deepEqual(run1, run2, "equal-score files must be sorted by path as stable tie-breaker");
});

test("inert flags removed: runContext does not parse --manifest, --verbose, --raw-loop, --summary-json, --no-cache", async () => {
    // These flags were parsed but never passed to any active JSON-first output path.
    // Passing them now must produce the same output as passing none.
    // We confirm by checking that context help no longer advertises them.
    const { result: resultPlain } = await withCapturedConsole(() => contextModule.runContext(["help"]));
    assert.equal(resultPlain.output, null); // help returns null output by spec

    // Help text must NOT advertise the removed dead flags
    const consoleLogs = [];
    const origLog = console.log;
    console.log = (...args) => consoleLogs.push(args.join(" "));
    try {
        await contextModule.runContext(["help"]);
    } finally {
        console.log = origLog;
    }
    const helpText = consoleLogs.join("\n");
    assert.ok(!helpText.includes("--manifest"), "--manifest must not appear in context help (dead flag)");
    assert.ok(!helpText.includes("--verbose"), "--verbose must not appear in context help (dead flag)");
    assert.ok(!helpText.includes("--summary-json"), "--summary-json must not appear in context help (dead flag)");
    assert.ok(!helpText.includes("--no-cache"), "--no-cache must not appear in context help (dead flag)");
    // Active flags must remain in help
    assert.ok(helpText.includes("--compact"), "--compact must remain in context help (active)");
    assert.ok(helpText.includes("--full"), "--full must remain in context help (active)");
});

test("inert flags removed: runTask does not advertise --compact, --full-detail, --full-workset in help", async () => {
    const consoleLogs = [];
    const origLog = console.log;
    console.log = (...args) => consoleLogs.push(args.join(" "));
    try {
        await taskModule.runTask(["help"]);
    } finally {
        console.log = origLog;
    }
    const helpText = consoleLogs.join("\n");
    assert.ok(!helpText.includes("--compact"), "--compact must not appear in task help (dead flag)");
    assert.ok(!helpText.includes("--full-detail"), "--full-detail must not appear in task help (dead flag)");
    assert.ok(!helpText.includes("--full-workset"), "--full-workset must not appear in task help (dead flag)");
    assert.ok(!helpText.includes("--manifest"), "--manifest must not appear in task help (dead flag)");
    assert.ok(!helpText.includes("--verbose"), "--verbose must not appear in task help (dead flag)");
    // Active flag must remain
    assert.ok(helpText.includes("--deep"), "--deep must remain in task help (active)");
});
