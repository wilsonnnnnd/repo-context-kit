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

test("MCP exposes only core runtime/index/context/task/gate tools", async () => {
    await withTempProject(async (tempDir) => {
        await withMutedConsole(() => runInit());
        writeFile("package.json", JSON.stringify({ name: "mcp-slim", version: "0.0.0", type: "module" }, null, 4) + "\n");
        writeFile("src/widget.js", "export function widget() { return true; }\n");
        writeFile("task/task.md", minimalRegistry());
        writeFile("task/T-001-core-runtime.md", minimalTask());
        await withMutedConsole(() => runScan());

        await withMcpServer({ args: ["--root", tempDir] }, async ({ request }) => {
            await request("initialize", {});
            const list = await request("tools/list", {});
            const names = list.result.tools.map((item) => item.name).sort();

            assert.deepEqual(
                names,
                [
                    "rck.repo.summary",
                    "rck.context.brief",
                    "rck.context.nextTask",
                    "rck.context.workset",
                    "rck.file.search",
                    "rck.file.summary",
                    "rck.gate.status",
                    "rck.metrics",
                    "rck.runtime.validate",
                    "rck.scan.check",
                    "rck.symbol.lookup",
                    "rck.task.checklist",
                    "rck.task.pr",
                    "rck.task.prompt",
                ].sort(),
            );
            assert.equal(list.result.tools.every((item) => item.capabilityTier === "read-only"), true);

            const brief = await request("tools/call", { name: "rck.context.brief", arguments: {} });
            assert.equal(Boolean(brief.error), false);
            assert.doesNotMatch(brief.result.content[0].text, /mcp-slim/);
            assert.match(brief.result.content[0].text, /"schemaVersion":"runtime\/v1"/);

            const search = await request("tools/call", { name: "rck.file.search", arguments: { query: "widget" } });
            assert.match(search.result.content[0].text, /src\/widget\.js/);

            const removed = await request("tools/call", { name: "rck.auto.start", arguments: {} });
            assert.equal(removed.error.code, -32603);
            assert.match(removed.error.message, /Unknown tool: rck\.auto\.start/);
        });
    });
});

test("MCP write/test tiers keep the confirmation-gated core only", async () => {
    await withTempProject(async (tempDir) => {
        await withMutedConsole(() => runInit());
        writeFile("package.json", JSON.stringify({ name: "mcp-gates", version: "0.0.0", type: "module" }, null, 4) + "\n");
        writeFile("task/task.md", minimalRegistry());
        writeFile("task/T-001-core-runtime.md", minimalTask());
        await withMutedConsole(() => runScan());

        await withMcpServer({ args: ["--root", tempDir, "--enable-write", "--enable-tests"] }, async ({ request }) => {
            await request("initialize", {});
            const list = await request("tools/list", {});
            const names = list.result.tools.map((item) => item.name);
            const tiers = new Map(list.result.tools.map((item) => [item.name, item.capabilityTier]));

            assert.ok(names.includes("rck.init"));
            assert.ok(names.includes("rck.scan"));
            assert.ok(names.includes("rck.gate.confirmTask"));
            assert.ok(names.includes("rck.gate.confirmTests"));
            assert.ok(names.includes("rck.gate.runTest"));
            assert.ok(!names.includes("rck.task.new"));
            assert.ok(!names.includes("rck.hygiene.apply"));
            assert.equal(tiers.get("rck.scan"), MCP_CAPABILITY_TIERS.WORKFLOW_WRITE);
            assert.equal(tiers.get("rck.gate.runTest"), MCP_CAPABILITY_TIERS.TEST_EXEC);
        });
    });
});

test("MCP gate confirmation tools require explicit human confirmation evidence", async () => {
    await withTempProject(async (tempDir) => {
        await withMutedConsole(() => runInit());
        writeFile("package.json", JSON.stringify({ name: "mcp-human-confirmation", version: "0.0.0", type: "module" }, null, 4) + "\n");
        writeFile("task/task.md", minimalRegistry());
        writeFile("task/T-001-core-runtime.md", minimalTask());
        await withMutedConsole(() => runScan());

        await withMcpServer({ args: ["--root", tempDir, "--enable-write", "--enable-tests"] }, async ({ request }) => {
            await request("initialize", {});

            const missing = await request("tools/call", {
                name: "rck.gate.confirmTask",
                arguments: { taskId: "T-001" },
            });
            assert.equal(missing.error.data.code, "MISSING_HUMAN_CONFIRMATION");

            const insufficient = await request("tools/call", {
                name: "rck.gate.confirmTask",
                arguments: {
                    taskId: "T-001",
                    humanConfirmation: {
                        confirmed: false,
                        source: "test-human-confirmation",
                        summary: "Human did not confirm.",
                        action: "confirm-task",
                    },
                },
            });
            assert.equal(insufficient.error.data.code, "HUMAN_CONFIRMATION_NOT_CONFIRMED");

            const mismatch = await request("tools/call", {
                name: "rck.gate.confirmTests",
                arguments: {
                    taskId: "T-001",
                    humanConfirmation: humanConfirmation("confirm-task"),
                },
            });
            assert.equal(mismatch.error.data.code, "HUMAN_CONFIRMATION_ACTION_MISMATCH");

            const confirmedTask = await callMcpTool(request, "rck.gate.confirmTask", {
                taskId: "T-001",
                humanConfirmation: humanConfirmation("confirm-task"),
            });
            assert.equal(confirmedTask.parsed.gate.taskConfirmed, true);
            assert.equal(typeof confirmedTask.parsed.gate.token, "string");

            const missingTestsEvidence = await request("tools/call", {
                name: "rck.gate.confirmTests",
                arguments: { taskId: "T-001" },
            });
            assert.equal(missingTestsEvidence.error.data.code, "MISSING_HUMAN_CONFIRMATION");

            const confirmedTests = await callMcpTool(request, "rck.gate.confirmTests", {
                taskId: "T-001",
                humanConfirmation: humanConfirmation("confirm-tests"),
            });
            assert.equal(confirmedTests.parsed.gate.testsConfirmed, true);
        });
    });
});

test("MCP runTest validates gates and runs tests inside the configured root", async () => {
    await withTempProject(async (tempDir) => {
        await withMutedConsole(() => runInit());
        writeFile(
            "package.json",
            JSON.stringify(
                {
                    name: "mcp-run-test-root",
                    version: "0.0.0",
                    type: "module",
                    scripts: {
                        test: "node -e \"require('node:fs').writeFileSync('test-cwd.txt', process.cwd())\"",
                    },
                },
                null,
                4,
            ) + "\n",
        );
        writeFile("task/task.md", minimalRegistry());
        writeFile("task/T-001-core-runtime.md", minimalTask());
        await withMutedConsole(() => runScan());

        const otherDir = fs.mkdtempSync(path.join(os.tmpdir(), "repo-context-kit-other-"));
        try {
            process.chdir(otherDir);
            await withMcpServer({ args: ["--root", tempDir, "--enable-write", "--enable-tests"] }, async ({ request }) => {
                await request("initialize", {});
                const confirmedTask = await callMcpTool(request, "rck.gate.confirmTask", {
                    taskId: "T-001",
                    humanConfirmation: humanConfirmation("confirm-task"),
                });
                await callMcpTool(request, "rck.gate.confirmTests", {
                    taskId: "T-001",
                    humanConfirmation: humanConfirmation("confirm-tests"),
                });
                const run = await callMcpTool(request, "rck.gate.runTest", {
                    taskId: "T-001",
                    token: confirmedTask.parsed.gate.token,
                    runtimeMode: "SAFE",
                    evidence: { reason: "Regression test for MCP rootDir handling." },
                });
                assert.equal(run.parsed.test.ok, true);
                assert.equal(run.parsed.test.exitCode, 0);
            });
        } finally {
            process.chdir(tempDir);
            rmTempDirTolerant(otherDir);
        }

        const testCwd = fs.readFileSync(path.resolve(tempDir, "test-cwd.txt"), "utf-8");
        assert.equal(testCwd, tempDir);
        assert.equal(fs.existsSync(path.resolve(otherDir, "test-cwd.txt")), false);
    });
});

test("MCP read tools return bounded runtime/v1 JSON without CLI shell transport", async () => {
    await withTempProject(async (tempDir) => {
        await withMutedConsole(() => runInit());
        writeFile("package.json", JSON.stringify({ name: "mcp-json-contract", version: "0.0.0", type: "module" }, null, 4) + "\n");
        writeFile("src/index.js", "export const x = 1;\n");
        writeFile("task/task.md", minimalRegistry());
        writeFile("task/T-001-core-runtime.md", minimalTask());
        await withMutedConsole(() => runScan());

        let runCliCallCount = 0;
        await withMcpServer(
            {
                args: ["--root", tempDir],
                runCli: async () => {
                    runCliCallCount += 1;
                    return { code: 0, stdout: "", stderr: "" };
                },
            },
            async ({ request }) => {
                await request("initialize", {});

                const repoSummary = await callMcpTool(request, "rck.repo.summary");
                assert.equal(repoSummary.parsed.schemaVersion, "runtime/v1");
                assert.equal(repoSummary.parsed.interface, "mcp");
                assert.equal(repoSummary.parsed.repository.name, "mcp-json-contract");
                assert.equal(repoSummary.parsed.runtime.taskFile, ".aidw/runtime/task.json");
                const repoSummaryRepeat = await callMcpTool(request, "rck.repo.summary");
                assert.equal(repoSummaryRepeat.text, repoSummary.text);

                const contextBrief = await callMcpTool(request, "rck.context.brief");
                assert.equal(contextBrief.parsed.schemaVersion, "runtime/v1");
                assert.ok(Array.isArray(contextBrief.parsed.context.techStack));
                assert.ok(Array.isArray(contextBrief.parsed.context.riskAreas));
                assert.ok(contextBrief.parsed.context.techStack.length <= 12);
                assert.ok(contextBrief.parsed.context.riskAreas.length <= 12);
                assert.ok(Array.isArray(contextBrief.parsed.verification.requiredChecks));
                assert.ok(contextBrief.parsed.verification.requiredChecks.length <= 8);
                const contextBriefRepeat = await callMcpTool(request, "rck.context.brief");
                assert.equal(contextBriefRepeat.text, contextBrief.text);

                const nextTask = await callMcpTool(request, "rck.context.nextTask");
                assert.equal(nextTask.parsed.schemaVersion, "runtime/v1");
                assert.equal(nextTask.parsed.nextTask.id, "T-001");
                assert.equal(typeof nextTask.parsed.taskCounts.todo, "number");
                assert.equal(typeof nextTask.parsed.taskCounts.in_progress, "number");

                const worksetCompact = await callMcpTool(request, "rck.context.workset", { taskId: "T-001" });
                assert.equal(worksetCompact.parsed.schemaVersion, "runtime/v1");
                assert.equal(worksetCompact.parsed.task.id, "T-001");
                assert.equal(worksetCompact.parsed.workset.detail, "compact");
                assert.equal(worksetCompact.parsed.workset.deep, false);
                assert.ok(Array.isArray(worksetCompact.parsed.workset.files));
                assert.ok(worksetCompact.parsed.workset.files.length <= 10);
                assert.ok(worksetCompact.parsed.workset.entrypoints.length <= 12);
                assert.ok(worksetCompact.parsed.workset.riskAreas.length <= 10);

                const worksetFullDeep = await callMcpTool(request, "rck.context.workset", {
                    taskId: "T-001",
                    detail: "full",
                    deep: true,
                });
                assert.equal(worksetFullDeep.parsed.workset.detail, "full");
                assert.equal(worksetFullDeep.parsed.workset.deep, true);
                assert.ok(worksetFullDeep.parsed.workset.files.length <= 28);
                assert.ok(worksetFullDeep.parsed.workset.entrypoints.length <= 20);
                assert.ok(worksetFullDeep.parsed.workset.riskAreas.length <= 16);

                const taskPrompt = await callMcpTool(request, "rck.task.prompt", { taskId: "T-001" });
                assert.equal(taskPrompt.parsed.schemaVersion, "runtime/v1");
                assert.equal(taskPrompt.parsed.kind, "task-prompt");
                assert.equal(taskPrompt.parsed.task.id, "T-001");
                assert.ok(Array.isArray(taskPrompt.parsed.task.scope));
                assert.ok(taskPrompt.parsed.task.scope.length <= 16);
                assert.ok(Array.isArray(taskPrompt.parsed.task.requirements));
                assert.ok(taskPrompt.parsed.task.requirements.length <= 16);
                assert.ok(Array.isArray(taskPrompt.parsed.task.acceptanceCriteria));
                assert.ok(taskPrompt.parsed.task.acceptanceCriteria.length <= 16);
                assert.ok(Array.isArray(taskPrompt.parsed.context.entrypoints));
                assert.ok(taskPrompt.parsed.context.entrypoints.length <= 12);
                assert.ok(taskPrompt.parsed.context.riskAreas.length <= 10);
                assert.equal(taskPrompt.parsed.task.testCommand?.includes("```"), false);
                assert.equal(JSON.stringify(taskPrompt.parsed).includes("## Goal"), false);
                assert.equal(JSON.stringify(taskPrompt.parsed).includes("## Scope"), false);

                const taskChecklist = await callMcpTool(request, "rck.task.checklist", { taskId: "T-001" });
                assert.equal(taskChecklist.parsed.schemaVersion, "runtime/v1");
                assert.equal(taskChecklist.parsed.kind, "task-checklist");
                assert.equal(taskChecklist.parsed.task.id, "T-001");
                assert.ok(Array.isArray(taskChecklist.parsed.checklist.acceptanceCriteria));
                assert.ok(taskChecklist.parsed.checklist.acceptanceCriteria.length <= 16);
                assert.ok(Array.isArray(taskChecklist.parsed.checklist.definitionOfDone));
                assert.ok(taskChecklist.parsed.checklist.definitionOfDone.length <= 16);
                assert.ok(Array.isArray(taskChecklist.parsed.checklist.requiredChecks));
                assert.ok(taskChecklist.parsed.checklist.requiredChecks.length <= 8);

                const taskPr = await callMcpTool(request, "rck.task.pr", { taskId: "T-001" });
                assert.equal(taskPr.parsed.schemaVersion, "runtime/v1");
                assert.equal(taskPr.parsed.kind, "task-pr-framing");
                assert.match(taskPr.parsed.pr.title, /^T-001\s/);
                assert.ok(Array.isArray(taskPr.parsed.pr.scope));
                assert.ok(taskPr.parsed.pr.scope.length <= 16);
                assert.ok(Array.isArray(taskPr.parsed.pr.verification.requiredChecks));
                assert.ok(taskPr.parsed.pr.verification.requiredChecks.length <= 8);
                assert.ok(Array.isArray(taskPr.parsed.pr.verification.warnings));
                assert.ok(taskPr.parsed.pr.verification.warnings.length <= 8);

                const gateStatus = await callMcpTool(request, "rck.gate.status");
                assert.equal(gateStatus.parsed.schemaVersion, "runtime/v1");
                assert.equal(gateStatus.parsed.interface, "mcp");
                assert.equal(typeof gateStatus.parsed.gate, "object");
                assert.notEqual(gateStatus.parsed.gate, null);

                const scanCheck = await callMcpTool(request, "rck.scan.check");
                assert.equal(scanCheck.parsed.schemaVersion, "runtime/v1");
                assert.equal(scanCheck.parsed.interface, "mcp");
                assert.equal(typeof scanCheck.parsed.scanCheck, "object");
                assert.equal(scanCheck.parsed.scanCheck.changed, false);
                assert.equal(scanCheck.parsed.scanCheck.skipped, false);
            },
        );

        assert.equal(runCliCallCount, 0, "read tools must not shell out to CLI");
    });
});

test("MCP capability policy requires explicit opt-in by tier", () => {
    assert.equal(buildMcpCapabilityPolicy().allows("workflow-write"), false);
    assert.equal(buildMcpCapabilityPolicy({ enableWrite: true }).allows("workflow-write"), true);
    assert.equal(buildMcpCapabilityPolicy({ enableWrite: true }).allows("test-exec"), false);
    assert.equal(buildMcpCapabilityPolicy({ enableWrite: true, enableTests: true }).allows("test-exec"), true);
});
