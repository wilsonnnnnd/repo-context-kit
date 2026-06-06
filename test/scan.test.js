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

test("scan help uses help routing without running scan", async () => {
    await withTempProject(async () => {
        process.exitCode = 0;
        const { output } = await withCapturedConsole(() => runCliMain(["scan", "help"]));
        const text = output.join("\n");

        assert.equal(process.exitCode, 0);
        assert.match(text, /rck scan --auto[\s\S]*Managed refresh mode/);
        assert.doesNotMatch(text, /ERROR Project not initialized/);
    });
    process.exitCode = 0;
});

test("scan on uninitialized project gives action-first fix steps", async () => {
    await withTempProject(async () => {
        process.exitCode = 0;
        const { output } = await withCapturedConsole(() => runCliMain(["scan"]));
        const text = output.join("\n");

        assert.equal(process.exitCode, 1);
        assert.match(text, /ERROR Project not initialized/);
        assert.match(text, /Missing:/);
        assert.match(text, /Fix:/);
        assert.match(text, /Run: rck init/);
        process.exitCode = 0;
    });
});

test("scan default result points users to verification and doctor", async () => {
    await withTempProject(async () => {
        await withMutedConsole(() => runInit());
        writeFile("package.json", JSON.stringify({ name: "scan-next", version: "0.0.0", type: "module" }, null, 4) + "\n");
        writeFile("src/main.js", "export function main() { return 1; }\n");

        const { output } = await withCapturedConsole(() => runScan());
        const text = output.join("\n");
        assert.match(text, /Next:/);
        assert.match(text, /Run: rck scan --check/);
        assert.match(text, /Prepare AI context: rck context next-task/);
        assert.match(text, /Diagnose setup: rck doctor/);
    });
});

test("scan writes runtime/v1 JSON and core context/task commands remain usable", async () => {
    await withTempProject(async () => {
        await withMutedConsole(() => runInit());
        writeFile("package.json", JSON.stringify({ name: "slim-core", version: "0.0.0", type: "module" }, null, 4) + "\n");
        writeFile("src/index.js", "export const answer = 42;\n");
        writeFile("task/task.md", minimalRegistry());
        writeFile("task/T-001-core-runtime.md", minimalTask());

        await withMutedConsole(() => runScan());

        for (const runtimeFile of ["task.json", "context.json", "execution.json", "verification.json"]) {
            const payload = JSON.parse(fs.readFileSync(path.resolve(".aidw/runtime", runtimeFile), "utf-8"));
            assert.equal(payload.schemaVersion, "runtime/v1");
            assert.equal(typeof payload.generatedAt, "string");
            assert.ok(typeof payload.source === "string" || (payload.source && typeof payload.source === "object"));
        }

        for (const args of [
            ["context", "brief"],
            ["context", "next-task"],
            ["context", "workset", "T-001"],
            ["task", "prompt", "T-001"],
            ["task", "checklist", "T-001"],
            ["task", "pr", "T-001"],
            ["metrics"],
        ]) {
            process.exitCode = 0;
            const { output } = await withCapturedConsole(() => runCliMain(args));
            assert.equal(process.exitCode, 0, args.join(" "));
            const text = output.join("\n").trim();
            assert.ok(text.length > 0, args.join(" "));
            assertCompactJsonText(`${text}\n`, args.join(" "));
        }
    });
});

test("scan does not classify web app services as backend runtime risk", async () => {
    await withTempProject(async () => {
        await withMutedConsole(() => runInit());
        writeFile(
            "package.json",
            JSON.stringify(
                {
                    name: "frontend-services",
                    version: "0.0.0",
                    type: "module",
                    dependencies: {
                        next: "^16.0.0",
                        react: "^18.0.0",
                        "react-dom": "^18.0.0",
                    },
                    devDependencies: {
                        typescript: "^5.0.0",
                    },
                },
                null,
                4,
            ) + "\n",
        );
        writeFile("app/page.tsx", "export default function Page() { return null; }\n");
        writeFile("app/layout.tsx", "export default function Layout({ children }) { return children; }\n");
        writeFile("services/publicHoliday.ts", "export function isHoliday() { return false; }\n");

        await withMutedConsole(() => runScan());

        const context = fs.readFileSync(path.resolve(".aidw/AI_project.md"), "utf-8");
        assert.match(context, /## Project Type\s+- web-app/);
        assert.match(context, /- services\/ -> business logic and service-layer modules/);
        assert.doesNotMatch(context, /API routing changes can break request handling and integrations/);
        assert.doesNotMatch(context, /service and business-logic changes can alter behavior across multiple endpoints/);
        assert.doesNotMatch(context, /shared config and environment changes can affect multiple runtime paths/);
    });
});

test("scan --plan is no longer a public CLI mode", async () => {
    await withTempProject(async () => {
        await withMutedConsole(() => runInit());
        process.exitCode = 0;
        const { output } = await withCapturedConsole(() => runCliMain(["scan", "--plan"]));
        assert.equal(process.exitCode, 1);
        assert.match(output.join("\n"), /Unknown scan option: --plan/);
        process.exitCode = 0;
    });
});

test("scan --check CLI runs through PDGL status without throwing", async () => {
    await withTempProject(async () => {
        await withMutedConsole(() => runInit());
        writeFile("package.json", JSON.stringify({ name: "scan-check-cli", version: "0.0.0", type: "module" }, null, 4) + "\n");
        writeFile("src/main.js", "export function main() { return true; }\n");
        await withMutedConsole(() => runScan());

        process.exitCode = 0;
        const { output } = await withCapturedConsole(() => runCliMain(["scan", "--check"]));
        assert.equal(process.exitCode, 0);
        assert.match(output.join("\n"), /OK Project context is up to date/);
    });
});

test("system overview marks optional loop files as runtime status", () => {
    const overview = generateSystemOverviewContent();
    assert.match(overview, /`\.aidw\/confirmation-gate\.json` - status: runtime/);
    assert.match(overview, /`\.aidw\/context-loop\.jsonl` - status: runtime/);
    assert.match(overview, /`\.aidw\/context-cache\.md` - status: runtime/);
});

test("computeContextFreshness does not throw and returns a valid score shape (no indexes exist)", async () => {
    // Regression: scaffoldPlanPath was undefined, causing ReferenceError on any call.
    await withTempProject(async () => {
        await withMutedConsole(() => runInit());
        // No scan run — indexes do not exist. freshness should handle that gracefully.
        let result;
        assert.doesNotThrow(() => {
            result = computeContextFreshness();
        });
        assert.equal(typeof result.score, "number");
        assert.ok(result.score >= 0 && result.score <= 100);
        assert.ok(typeof result.scanStale === "boolean");
        assert.ok(Array.isArray(result.signals));
        assert.ok(Array.isArray(result.suggestedActions));
        // Without indexes, scanStale must be true
        assert.equal(result.scanStale, true);
        // scaffold_plan_outdated signal must never be triggered (path is null, feature not wired)
        const scaffoldSignal = result.signals.find((s) => s.id === "scaffold_plan_outdated");
        assert.equal(scaffoldSignal, undefined, "scaffold_plan_outdated must not be triggered when path is null");
    });
});

test("computeContextFreshness returns fresh state after scan and stale state after index removal", async () => {
    await withTempProject(async () => {
        await withMutedConsole(() => runInit());
        writeFile("package.json", JSON.stringify({ name: "freshness-test", version: "0.0.0", type: "module" }, null, 4) + "\n");
        writeFile("src/main.js", "export function main() { return 1; }\n");
        writeFile("task/task.md", minimalRegistry());
        writeFile("task/T-001-core-runtime.md", minimalTask());
        await withMutedConsole(() => runScan());

        // After scan: freshness check must not throw
        let fresh;
        assert.doesNotThrow(() => {
            fresh = computeContextFreshness();
        });
        assert.equal(typeof fresh.score, "number");
        assert.ok(fresh.score >= 0 && fresh.score <= 100);
        // scaffold_plan_outdated must never appear as triggered
        const scaffoldSignal = fresh.signals.find((s) => s.id === "scaffold_plan_outdated");
        assert.equal(scaffoldSignal, undefined, "scaffold_plan_outdated must not be triggered after scan");

        // Remove the summary index to force stale state
        const summaryPath = path.join(process.cwd(), ".aidw/index/summary.json");
        if (fs.existsSync(summaryPath)) {
            fs.unlinkSync(summaryPath);
        }
        let stale;
        assert.doesNotThrow(() => {
            stale = computeContextFreshness();
        });
        assert.equal(stale.scanStale, true, "scanStale must be true when summary.json is missing");
    });
});
