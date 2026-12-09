import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildFileIndex } from "../src/scan/indexers/project-index.js";
import { withRepoRoot } from "../src/runtime/root-context.js";
import { detectFileListDiff, getLatestProjectMtimeMs } from "../src/scan/freshness.js";

test("runtime noise is excluded but source additions still invalidate freshness", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "rck-noise-"));
    try {
        fs.mkdirSync(path.join(root, ".aidw/index"), { recursive: true });
        fs.writeFileSync(path.join(root, "source.js"), "export const value = 1;");
        fs.writeFileSync(path.join(root, ".aidw/index/files.json"), JSON.stringify([{ path: "source.js" }]));
        withRepoRoot(root, () => {
            const baseline = getLatestProjectMtimeMs();
            for (const dir of [".local", "playwright-report", "test-results", "nested/.local"]) {
                fs.mkdirSync(path.join(root, dir), { recursive: true });
                const file = path.join(root, dir, "runtime.json");
                fs.writeFileSync(file, "{}");
                fs.utimesSync(file, new Date(), new Date(Date.now() + 60000));
            }
            assert.equal(getLatestProjectMtimeMs(), baseline);
            assert.equal(detectFileListDiff().changed, false);
            assert.deepEqual(buildFileIndex().map(entry => entry.path), ["source.js"]);
            fs.writeFileSync(path.join(root, "new-source.js"), "export {};");
            assert.deepEqual(detectFileListDiff().added, ["new-source.js"]);
        });
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
