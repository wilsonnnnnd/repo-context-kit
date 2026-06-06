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

test("default help exposes only the slim agent runtime surface", async () => {
    const { output } = await withCapturedConsole(() => runCliMain(["--help"]));
    const text = output.join("\n");

    assert.match(text, /\binit\b/);
    assert.match(text, /scan \[--check\]/);
    assert.match(text, /check \[--strict\]/);
    assert.match(text, /\bdoctor\b/);
    assert.match(text, /install-status/);
    assert.match(text, /context next-task/);
    assert.match(text, /task prompt <taskId>/);
    assert.match(text, /Default workflow:/);
    assert.match(text, /rck init[\s\S]*rck scan[\s\S]*rck check[\s\S]*rck task prompt <taskId>/);
    assert.match(text, /human implementation[\s\S]*rck task checklist <taskId>[\s\S]*rck task pr <taskId>/);
    assert.match(text, /rck scan --check[\s\S]*rck check --strict/);
    assert.match(text, /Preflight:/);
    assert.match(text, /Local\/CI: rck scan --check && rck check --strict/);
    assert.match(text, /scan --check verifies generated context freshness/);
    assert.match(text, /check --strict evaluates governance signals without writing files/);
    assert.match(text, /version --paths/);
    assert.match(text, /gate status\|confirm\|run-test/);
    assert.match(text, /rck <command>/);
    assert.match(text, /rck-mcp/);
    assert.doesNotMatch(text, /repo-context-kit-mcp/);
    assert.doesNotMatch(text, /\b(auto|bootstrap|hygiene|ui)\b|github auth|runtime snapshot|task new|context for\b|context next\b(?!-task)/);
});

test("subcommand help is delegated consistently", async () => {
    const expected = [
        { args: ["init", "--help"], match: /rck init \[--dry-run\] \[--force\] \[--update-agent-files\]/ },
        { args: ["scan", "--help"], match: /rck scan --auto[\s\S]*Managed refresh mode/ },
        { args: ["context", "--help"], match: /rck context workset <taskId>/ },
        { args: ["task", "--help"], match: /rck task prompt <taskId>/ },
        { args: ["gate", "--help"], match: /rck gate reset[\s\S]*rck gate run-test <taskId> --token <token>/ },
        { args: ["check", "--help"], match: /rck check \[--explain\] \[--strict \| --warn-only\]/ },
        { args: ["doctor", "--help"], match: /rck doctor[\s\S]*rck install-status[\s\S]*rck version --paths/ },
        { args: ["install-status", "--help"], match: /rck doctor[\s\S]*rck install-status[\s\S]*rck version --paths/ },
        { args: ["metrics", "--help"], match: /rck metrics/ },
    ];

    for (const item of expected) {
        process.exitCode = 0;
        const { output } = await withCapturedConsole(() => runCliMain(item.args));
        assert.equal(process.exitCode, 0, item.args.join(" "));
        const text = output.join("\n");
        assert.match(text, item.match, item.args.join(" "));
        assert.doesNotMatch(text, /Agent runtime:/, item.args.join(" "));
    }
});

test("init help uses help routing without running init", async () => {
    await withTempProject(async () => {
        process.exitCode = 0;
        const { output } = await withCapturedConsole(() => runCliMain(["init", "help"]));
        const text = output.join("\n");

        assert.equal(process.exitCode, 0);
        assert.match(text, /rck init \[--dry-run\] \[--force\] \[--update-agent-files\]/);
        assert.equal(fs.existsSync(path.resolve(".aidw")), false);
    });
    process.exitCode = 0;
});

test("init output gives action-first onboarding steps", async () => {
    await withTempProject(async () => {
        const { output } = await withCapturedConsole(() => runInit());
        const text = output.join("\n");

        assert.match(text, /Next:/);
        assert.match(text, /Fill PROJECT\.md/);
        assert.match(text, /Run: rck scan/);
        assert.match(text, /Run: rck doctor/);
    });
});

test("doctor explains setup state and version paths", async () => {
    await withTempProject(async () => {
        process.exitCode = 0;
        const notInitialized = await withCapturedConsole(() => runCliMain(["doctor"]));
        assert.match(notInitialized.output.join("\n"), /Doctor/);
        assert.match(notInitialized.output.join("\n"), /State: Needs attention/);
        assert.match(notInitialized.output.join("\n"), /Run: rck init/);

        await withMutedConsole(() => runInit());
        const initialized = await withCapturedConsole(() => runCliMain(["doctor"]));
        const initializedText = initialized.output.join("\n");
        assert.match(initializedText, /Initialized: yes/);
        assert.match(initializedText, /PDGL:v1:/);

        const paths = await withCapturedConsole(() => runCliMain(["version", "--paths"]));
        const pathsText = paths.output.join("\n");
        assert.match(pathsText, /Version: \d+\.\d+\.\d+/);
        assert.match(pathsText, /Paths:/);
        assert.match(pathsText, /Package:/);
    });
});

test("install-status reports dependency and resolved package paths", async () => {
    await withTempProject(async () => {
        writeFile(
            "package.json",
            JSON.stringify({ devDependencies: { "repo-context-kit": "1.8.5" } }, null, 4) + "\n",
        );

        const { output } = await withCapturedConsole(() => runCliMain(["install-status"]));
        const text = output.join("\n");
        assert.match(text, /Install Status/);
        assert.match(text, /Project dependency: 1\.8\.5/);
        assert.match(text, /Installed package: not installed/);
        assert.match(text, /Local install:/);
    });
});

test("unknown command falls back to canonical help", async () => {
    process.exitCode = 0;
    const { output } = await withCapturedConsole(() => runCliMain(["unknown"]));
    const text = output.join("\n");

    assert.equal(process.exitCode, 1);
    assert.match(text, /Unknown command: unknown/);
    assert.match(text, /Agent runtime:/);
    assert.match(text, /gate status\|confirm\|run-test/);
    assert.match(text, /rck scan --check && rck check --strict/);
    process.exitCode = 0;
});

test("legacy command shims point users to the short commands", async () => {
    process.exitCode = 0;
    const cli = await withCapturedConsole(() => runLegacyCliMain());
    assert.equal(process.exitCode, 1);
    assert.match(cli.output.join("\n"), /repo-context-kit has moved to rck/);
    assert.match(cli.output.join("\n"), /Use: rck <command> \[options\]/);

    process.exitCode = 0;
    const mcp = await withCapturedConsole(() => runLegacyMcpMain());
    assert.equal(process.exitCode, 1);
    assert.match(mcp.output.join("\n"), /repo-context-kit-mcp has moved to rck-mcp/);
    assert.match(mcp.output.join("\n"), /Use: rck-mcp/);
    process.exitCode = 0;
});

test("removed public commands fail clearly as unknown", async () => {
    for (const args of [
        ["auto"],
        ["ui"],
        ["status"],
        ["bootstrap", "doctor"],
        ["hygiene", "scan"],
        ["github", "auth", "status"],
        ["runtime", "snapshot", "list"],
        ["execute", "status"],
        ["loop", "report"],
        ["learn", "ingest"],
        ["budget", "show"],
        ["decision", "explain"],
    ]) {
        process.exitCode = 0;
        const { output } = await withCapturedConsole(() => runCliMain(args));
        assert.equal(process.exitCode, 1, args.join(" "));
        assert.match(output.join("\n"), /Unknown command:/);
    }
    process.exitCode = 0;
});

test("removed aliases and task helpers fail as unknown", async () => {
    await withTempProject(async () => {
        await withMutedConsole(() => runInit());

        for (const args of [
            ["context", "next"],
            ["context", "for", "T-001"],
            ["context", "doctor"],
            ["context", "trace", "T-001"],
            ["context", "budget"],
            ["task", "new", "Example"],
            ["task", "from-doc", "docs/spec.md"],
            ["task", "generate"],
            ["task", "cleanup", "T-001"],
            ["task", "run"],
        ]) {
            process.exitCode = 0;
            const { output } = await withCapturedConsole(() => runCliMain(args));
            assert.equal(process.exitCode, 1, args.join(" "));
            assert.match(output.join("\n"), /Unknown/);
        }
        process.exitCode = 0;
    });
});

test("init force updates managed context but preserves agent files by default", async () => {
    await withTempProject(async () => {
        await withMutedConsole(() => runInit());

        writeFile("AGENTS.md", "custom agents\n");
        writeFile(".github/copilot-instructions.md", "custom copilot\n");
        writeFile(".aidw/workflow.md", "custom workflow\n");

        const { output } = await withCapturedConsole(() => runInit({ force: true }));
        const text = output.join("\n");
        assert.match(text, /Updated: \d+/);
        assert.match(text, /Skipped: \d+/);
        assert.match(text, /\.\.\. \d+ more/);

        assert.equal(fs.readFileSync(path.resolve("AGENTS.md"), "utf-8"), "custom agents\n");
        assert.equal(fs.readFileSync(path.resolve(".github/copilot-instructions.md"), "utf-8"), "custom copilot\n");
        assert.notEqual(fs.readFileSync(path.resolve(".aidw/workflow.md"), "utf-8"), "custom workflow\n");
    });
});

test("init force update-agent-files explicitly refreshes agent adapter files", async () => {
    await withTempProject(async () => {
        await withMutedConsole(() => runInit());

        writeFile("AGENTS.md", "custom agents\n");
        writeFile("skill.md", "custom skill\n");
        writeFile(".claude/skills/repo-context-kit/SKILL.md", "custom claude\n");
        writeFile(".github/copilot-instructions.md", "custom copilot\n");
        writeFile(".github/agents/repo-context-kit.agent.md", "custom github agent\n");
        writeFile(".trae/rules/project_rules.md", "custom trae\n");

        const { output } = await withCapturedConsole(() => runCliMain(["init", "--force", "--update-agent-files", "--dry-run"]));
        const text = output.join("\n");
        assert.match(text, /Would update: \d+/);
        assert.match(text, /AGENTS\.md/);
        assert.match(text, /\.github\/copilot-instructions\.md/);
        assert.match(text, /\.\.\. \d+ more/);

        await withMutedConsole(() => runCliMain(["init", "--force", "--update-agent-files"]));

        for (const filePath of [
            "AGENTS.md",
            "skill.md",
            ".claude/skills/repo-context-kit/SKILL.md",
            ".github/copilot-instructions.md",
            ".github/agents/repo-context-kit.agent.md",
            ".trae/rules/project_rules.md",
        ]) {
            const expected = fs.readFileSync(path.resolve(originalCwd, "template", filePath), "utf-8");
            assert.equal(fs.readFileSync(path.resolve(filePath), "utf-8"), expected, filePath);
        }
    });
});
