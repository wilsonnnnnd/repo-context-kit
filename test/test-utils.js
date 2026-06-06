import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { main as runCliMain } from "../bin/cli.js";
import { main as runLegacyCliMain } from "../bin/legacy-cli.js";
import { main as runLegacyMcpMain } from "../bin/legacy-mcp.js";
import { runInit } from "../bin/init.js";
import { runScan } from "../bin/scan.js";
import * as contextModule from "../bin/context.js";
import * as taskModule from "../bin/task.js";
import { computeContextFreshness } from "../src/scan/index.js";
import { createMcpServer } from "../src/mcp/server.js";
import { MCP_CAPABILITY_TIERS, buildMcpCapabilityPolicy } from "../src/mcp/tools.js";
import { appendLoopEvent, listRecentLoopEvents } from "../src/loop/store.js";
import { validateRuntimeContract } from "../src/runtime/runtime-schema.js";
import { CONTEXT_BUDGET, budgetJsonPayload, estimateTokenUnits } from "../src/runtime/context-budget.js";
import { serializeCompactJson } from "../src/runtime/serialize.js";
import { detectHumanLanguage, formatAuditProtocolOutput, formatCompactOutput, formatCompactReport, formatSmartProtocolOutput } from "../src/runtime/output-presentation.js";
import * as compressionModule from "../src/runtime/context-compression.js";
import { computeRelevanceScore, rankFilesForContext } from "../src/runtime/context-relevance.js";
import { generateSystemOverviewContent } from "../src/scan/system-overview.js";

export const originalCwd = process.cwd();

export function rmTempDirTolerant(tempDir) {
    try {
        fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 25 });
    } catch (error) {
        if (process.platform !== "win32" || !["ENOENT", "EPERM", "EBUSY", "ENOTEMPTY"].includes(error?.code)) {
            throw error;
        }
    }
}

export async function withTempProject(callback) {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "repo-context-kit-"));
    try {
        process.chdir(tempDir);
        return await callback(tempDir);
    } finally {
        process.chdir(originalCwd);
        rmTempDirTolerant(tempDir);
    }
}

export function writeFile(relativePath, content = "") {
    const fullPath = path.resolve(process.cwd(), relativePath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, "utf-8");
}

export async function withCapturedConsole(callback) {
    const log = console.log;
    const error = console.error;
    const output = [];
    try {
        console.log = (...args) => output.push(args.join(" "));
        console.error = (...args) => output.push(args.join(" "));
        const result = await callback();
        return { output, result };
    } finally {
        console.log = log;
        console.error = error;
    }
}

export async function withMutedConsole(callback) {
    const { result } = await withCapturedConsole(callback);
    return result;
}

export function minimalRegistry() {
    return `# Task Registry

## Tasks

| ID | Title | Status | Priority | Owner | Dependencies | File |
|----|------|--------|----------|-------|--------------|------|
| T-001 | Core Runtime | todo | high | ai | - | [T-001](./T-001-core-runtime.md) |
`;
}

export function minimalTask() {
    return `# T-001 Core Runtime

## Goal

Keep the runtime surface compact.

## Scope

- bin/cli.js
- src/mcp/tools.js

## Acceptance Criteria

- Removed commands fail as unknown.
- Runtime JSON remains available.

## Test Command

\`\`\`bash
npm test
\`\`\`
`;
}

export function humanConfirmation(action, summary = "Human confirmed this MCP gate action.") {
    return {
        confirmed: true,
        source: "test-human-confirmation",
        summary,
        action,
    };
}

export function assertCompactJsonText(text, message) {
    const trimmed = String(text ?? "").trim();
    const parsed = JSON.parse(trimmed);
    assert.equal(trimmed, JSON.stringify(parsed), message);
    assert.ok(Buffer.byteLength(trimmed, "utf8") <= CONTEXT_BUDGET.maxPayloadBytes, message);
    assert.ok(estimateTokenUnits(trimmed) <= CONTEXT_BUDGET.maxApproxTokenUnits, message);
}

export async function withMcpServer(options, callback) {
    const args = options.args || [];
    const getFlag = (name) => args.includes(name);
    const getArgValue = (name) => {
        const index = args.indexOf(name);
        const value = index >= 0 ? args[index + 1] : null;
        return value && !value.startsWith("--") ? value : null;
    };
    const server = createMcpServer({
        rootDir: getArgValue("--root") || process.cwd(),
        enableWrite: getFlag("--enable-write"),
        enableTests: getFlag("--enable-tests"),
        enableExternalSideEffects: getFlag("--enable-external-side-effects"),
        runCli:
            options.runCli ||
            (async ({ rootDir, args: cliArgs }) => {
                const previousCwd = process.cwd();
                const previousExitCode = process.exitCode;
                try {
                    process.chdir(rootDir);
                    process.exitCode = 0;
                    const { output } = await withCapturedConsole(() => runCliMain(cliArgs));
                    return {
                        code: process.exitCode || 0,
                        stdout: output.length ? `${output.join("\n")}\n` : "",
                        stderr: "",
                    };
                } finally {
                    process.chdir(previousCwd);
                    process.exitCode = previousExitCode;
                }
            }),
        version: JSON.parse(fs.readFileSync(path.resolve(originalCwd, "package.json"), "utf-8")).version,
    });
    let nextId = 1;

    async function request(method, params) {
        return await server.handle({ jsonrpc: "2.0", id: nextId++, method, params });
    }

    return await callback({ request });
}

export async function callMcpTool(request, name, args = {}) {
    const response = await request("tools/call", { name, arguments: args });
    assert.equal(Boolean(response.error), false, `tool call failed: ${name}`);
    const text = response?.result?.content?.[0]?.text;
    assert.equal(typeof text, "string", `missing text payload: ${name}`);
    const trimmed = text.trimStart();
    assert.ok(trimmed.startsWith("{"), `tool output must be JSON object text: ${name}`);
    assert.ok(!trimmed.startsWith("#"), `tool output must not be markdown document text: ${name}`);
    assert.ok(Buffer.byteLength(text, "utf8") <= CONTEXT_BUDGET.maxPayloadBytes, `tool output exceeds byte budget: ${name}`);
    let parsed;
    try {
        parsed = JSON.parse(text);
    } catch {
        assert.fail(`tool output is not JSON: ${name}`);
    }
    assertCompactJsonText(text, name);
    assert.equal(typeof parsed, "object", `parsed payload must be object: ${name}`);
    assert.notEqual(parsed, null, `parsed payload must not be null: ${name}`);
    return { parsed, text };
}


export {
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
};
