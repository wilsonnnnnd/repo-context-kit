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

test("README and package manifest reflect the hard slim surface", () => {
    const readme = fs.readFileSync(path.resolve(originalCwd, "README.md"), "utf-8");
    assert.match(readme, /Compact deterministic repository runtime for AI coding agents/);
    assert.match(readme, /Default workflow:/);
    assert.match(readme, /rck init[\s\S]*rck scan[\s\S]*rck check[\s\S]*rck task prompt <taskId>/);
    assert.match(readme, /rck scan --check[\s\S]*rck check --strict/);
    assert.match(readme, /Preflight for local or CI usage:/);
    assert.match(readme, /`scan --auto` is a managed refresh mode for gated\/MCP flows/);
    assert.match(readme, /`doctor` explains setup, freshness, and PDGL readiness/);
    assert.match(readme, /rck doctor/);
    assert.match(readme, /rck install-status/);
    assert.match(readme, /rck version --paths/);
    assert.match(readme, /rck context brief/);
    assert.match(readme, /rck gate reset/);
    assert.match(readme, /rck gate run-test <taskId> --token <token> --json/);
    assert.match(readme, /rck check \[--explain\]/);
    assert.match(readme, /rck-mcp --root <repo>/);
    assert.doesNotMatch(readme, /alias: `repo-context-kit`/);
    assert.doesNotMatch(readme, /alias: `repo-context-kit-mcp`/);
    assert.doesNotMatch(readme, /repo-context-kit context brief/);
    assert.doesNotMatch(readme, /repo-context-kit-mcp --root <repo>/);
    assert.doesNotMatch(readme, /bootstrap|hygiene|Local UI|task new|github auth|runtime snapshot/);

    const pkg = JSON.parse(fs.readFileSync(path.resolve(originalCwd, "package.json"), "utf-8"));
    assert.equal(pkg.bin.rck, "bin/cli.js");
    assert.equal(pkg.bin["rck-mcp"], "bin/mcp.js");
    assert.equal(pkg.bin["repo-context-kit"], undefined);
    assert.equal(pkg.bin["repo-context-kit-mcp"], undefined);
    assert.ok(!pkg.files.includes("site"));
});

test("template governance docs define compact-first output tiers", () => {
    const protocol = fs.readFileSync(path.resolve(originalCwd, "template/.aidw/confirmation-protocol.md"), "utf-8");
    const agents = fs.readFileSync(path.resolve(originalCwd, "template/AGENTS.md"), "utf-8");
    const rules = fs.readFileSync(path.resolve(originalCwd, "template/.aidw/rules-canonical.md"), "utf-8");
    const taskEntry = fs.readFileSync(path.resolve(originalCwd, "template/.aidw/task-entry.md"), "utf-8");

    assert.match(protocol, /Compact Mode \(Default\)/);
    assert.match(protocol, /Smart Protocol Mode \(Hard Boundary\)/);
    assert.match(protocol, /Full Audit Mode \(Explicit\)/);
    assert.match(protocol, /Do not render `## State`/);
    assert.match(protocol, /Full Audit Mode renders/);
    assert.match(agents, /Use compact output by default/);
    assert.match(agents, /Use Smart Protocol output/);
    assert.match(rules, /Smart Protocol Output \(Hard Boundary\)/);
    assert.match(taskEntry, /draft a compact task summary/);
});
