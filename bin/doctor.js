#!/usr/bin/env node
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { getContextStatus } from "../src/scan/context.js";
import { computeScanCheckState } from "../src/scan/index.js";
import { exists } from "../src/scan/fs-utils.js";
import {
    CONTEXT_DIR,
    CONTEXT_PROJECT_MD_PATH,
    CONTEXT_SYSTEM_OVERVIEW_PATH,
    HUMAN_PROJECT_BRIEF_PATH,
    RUNTIME_CONTEXT_PATH,
    RUNTIME_EXECUTION_PATH,
    RUNTIME_TASK_PATH,
    RUNTIME_VERIFICATION_PATH,
} from "../src/scan/constants.js";
import { getRepoRoot } from "../src/runtime/root-context.js";
import { readPdglV1Status } from "../src/runtime/rdl/pdgl.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const packagePath = path.resolve(__dirname, "../package.json");

function readPackageJson(filePath) {
    try {
        return JSON.parse(fs.readFileSync(filePath, "utf-8"));
    } catch {
        return null;
    }
}

function resolveRealPath(filePath) {
    try {
        return fs.realpathSync.native(filePath);
    } catch {
        return path.resolve(filePath);
    }
}

function getCliPackage() {
    return readPackageJson(packagePath) ?? {};
}

function getProjectPackage(repoRoot = getRepoRoot()) {
    return readPackageJson(path.resolve(repoRoot, "package.json"));
}

function getInstalledPackage(repoRoot = getRepoRoot()) {
    const installedPath = path.resolve(repoRoot, "node_modules/repo-context-kit/package.json");
    const pkg = readPackageJson(installedPath);
    return {
        packagePath: installedPath,
        package: pkg,
    };
}

function getDeclaredVersion(projectPackage) {
    const dependencies = projectPackage?.dependencies ?? {};
    const devDependencies = projectPackage?.devDependencies ?? {};
    return dependencies["repo-context-kit"] ?? devDependencies["repo-context-kit"] ?? null;
}

function printUsage() {
    console.log(`Usage:
  rck doctor
  rck install-status
  rck version --paths
`);
}

function getInvokedPath() {
    return process.argv[1] ? resolveRealPath(process.argv[1]) : "(unknown)";
}

function getPackagePath() {
    return resolveRealPath(packagePath);
}

export function printVersionPaths() {
    const cliPackage = getCliPackage();
    console.log(`Version: ${cliPackage.version ?? "unknown"}`);
    console.log("");
    console.log("Paths:");
    console.log(`* CLI: ${getInvokedPath()}`);
    console.log(`* Package: ${getPackagePath()}`);
}

export async function runInstallStatus(args = []) {
    if (args.includes("--help") || args.includes("help")) {
        printUsage();
        return { ok: true };
    }

    const repoRoot = getRepoRoot();
    const cliPackage = getCliPackage();
    const projectPackage = getProjectPackage(repoRoot);
    const installed = getInstalledPackage(repoRoot);
    const isSourceCheckout = projectPackage?.name === "repo-context-kit";
    const declaredVersion = getDeclaredVersion(projectPackage);
    const installedVersion = isSourceCheckout ? cliPackage.version : installed.package?.version ?? null;

    console.log("Install Status");
    console.log(`* CLI version: ${cliPackage.version ?? "unknown"}`);
    console.log(`* Project dependency: ${declaredVersion ?? "not declared"}`);
    console.log(`* Installed package: ${isSourceCheckout ? "source checkout" : installedVersion ?? "not installed"}`);
    console.log("");
    console.log("Paths:");
    console.log(`* Project: ${repoRoot}`);
    console.log(`* CLI: ${getInvokedPath()}`);
    console.log(`* Package: ${getPackagePath()}`);
    console.log(`* Local install: ${installed.package ? resolveRealPath(installed.packagePath) : installed.packagePath}`);

    const mismatch = !isSourceCheckout && (
        Boolean(declaredVersion && installedVersion && !String(declaredVersion).includes(installedVersion)) ||
        Boolean(installedVersion && cliPackage.version && installedVersion !== cliPackage.version)
    );

    console.log("");
    console.log("Next:");
    if (mismatch) {
        console.log("* Reinstall repo-context-kit in this project.");
        console.log("* Run: rck version --paths");
    } else if (!projectPackage) {
        console.log("* Add package.json if this repo should track repo-context-kit as a dependency.");
    } else {
        console.log("* Run: rck doctor");
    }

    return { ok: !mismatch, mismatch };
}

function getMissingContextFiles() {
    return [
        CONTEXT_PROJECT_MD_PATH,
        CONTEXT_SYSTEM_OVERVIEW_PATH,
        RUNTIME_TASK_PATH,
        RUNTIME_CONTEXT_PATH,
        RUNTIME_EXECUTION_PATH,
        RUNTIME_VERIFICATION_PATH,
    ].filter((filePath) => !exists(filePath));
}

export async function runDoctor(args = []) {
    if (args.includes("--help") || args.includes("help")) {
        printUsage();
        return { ok: true };
    }

    const repoRoot = getRepoRoot();
    const cliPackage = getCliPackage();
    const status = getContextStatus();
    const pdgl = readPdglV1Status({ repoRoot });
    const missingContext = getMissingContextFiles();
    let scanUpdate = null;
    if (status.ok) {
        scanUpdate = computeScanCheckState().update;
    }

    const issues = [];
    if (!exists(HUMAN_PROJECT_BRIEF_PATH)) {
        issues.push(`${HUMAN_PROJECT_BRIEF_PATH} is missing`);
    }
    if (!status.ok) {
        issues.push(status.reason === "not-initialized" ? `${CONTEXT_DIR}/ is missing` : "project context is incomplete");
    }
    if (missingContext.length > 0 && status.ok) {
        issues.push("runtime context files are missing");
    }
    if (scanUpdate?.changed) {
        issues.push("generated context is out of date");
    }
    if (pdgl.present !== true) {
        issues.push("PDGL:v1 is missing");
    } else if (pdgl.missingChecks.length > 0) {
        issues.push("PDGL:v1 needs stronger project detail");
    }

    console.log("Doctor");
    console.log(`State: ${issues.length === 0 ? "OK" : "Needs attention"}`);
    console.log("");
    console.log("Checks:");
    console.log(`* Version: ${cliPackage.version ?? "unknown"}`);
    console.log(`* Project: ${repoRoot}`);
    console.log(`* Initialized: ${status.ok ? "yes" : "no"}`);
    console.log(`* ${HUMAN_PROJECT_BRIEF_PATH}: ${exists(HUMAN_PROJECT_BRIEF_PATH) ? "present" : "missing"}`);
    console.log(`* Generated context: ${status.ok && !scanUpdate?.changed ? "up to date" : status.ok ? "outdated" : status.reason}`);
    console.log(`* PDGL:v1: ${pdgl.present === true ? `${pdgl.score}/100` : "missing"}`);

    if (issues.length > 0) {
        console.log("");
        console.log("Issues:");
        for (const issue of issues.slice(0, 8)) {
            console.log(`* ${issue}`);
        }
    }

    if (missingContext.length > 0 && status.ok) {
        console.log("");
        console.log("Missing:");
        for (const filePath of missingContext.slice(0, 8)) {
            console.log(`* ${filePath}`);
        }
    }

    if (pdgl.present === true && pdgl.suggestedImprovements.length > 0) {
        console.log("");
        console.log("PDGL:");
        for (const item of pdgl.suggestedImprovements.slice(0, 3)) {
            console.log(`* ${item}`);
        }
    }

    console.log("");
    console.log("Next:");
    if (!status.ok) {
        console.log("* Run: rck init");
        console.log("* Fill PROJECT.md");
        console.log("* Run: rck scan");
    } else if (scanUpdate?.changed) {
        console.log("* Run: rck scan");
        console.log("* Run: rck scan --check");
    } else if (pdgl.present !== true || pdgl.missingChecks.length > 0) {
        console.log("* Fill PDGL:v1 in PROJECT.md");
        console.log("* Run: rck scan");
    } else {
        console.log("* Run: rck scan --check && rck check --strict");
    }

    return { ok: issues.length === 0, issues };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    runDoctor(process.argv.slice(2)).catch((error) => {
        console.error("Unexpected error:", error);
        process.exitCode = 1;
    });
}
