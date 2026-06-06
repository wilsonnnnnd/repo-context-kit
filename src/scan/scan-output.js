function printChanges(updatedFiles) {
    console.log("Changes:");

    if (updatedFiles.length === 0) {
        console.log("* No changes");
        return;
    }

    for (const filePath of updatedFiles) {
        console.log(`* Updated ${filePath}`);
    }
}

export function printWarnings(warnings = []) {
    if (warnings.length === 0) {
        return;
    }

    console.log("");
    console.log("Warnings:");
    for (const warning of warnings) {
        console.log(`* ${warning}`);
    }
}

export function printDefaultScanResult(result) {
    console.log("Repository Map Updated");
    console.log("OK Project scan completed");
    console.log("");
    console.log("repo-context-kit refreshed the project map AI tools use before planning work.");
    console.log("");
    printChanges(result.updatedFiles);
    console.log("");
    console.log("Summary:");
    console.log(`* Project type: ${result.project.type}`);
    console.log(
        `* Entry points: ${
            result.project.entryPoints.length > 0
                ? result.project.entryPoints.join(", ")
                : "None detected"
        }`,
    );
    console.log("");
    console.log("Next:");
    if (result.updatedFiles.length > 0) {
        console.log("* Run: rck scan --check");
    } else {
        console.log("* Context is already fresh");
    }
    if (result.project.entryPoints.length === 0) {
        console.log("* Add an entry point or package.json so scan can map the project more precisely");
    }
    if (result.warnings.length > 0) {
        console.log("* Fix task registry warnings, then run: rck scan");
    } else {
        console.log("* Prepare AI context: rck context next-task");
    }
    console.log("* Diagnose setup: rck doctor");
    printWarnings(result.warnings);
}

export function printAutoScanResult(result) {
    console.log("Repository Map Updated");
    console.log("OK Project scan completed");
    console.log("");
    console.log("Mode: auto");
    console.log("");
    printChanges(result.updatedFiles);
    console.log("");
    console.log("Next:");
    console.log("* Continue with the current task or ask for focused context.");
    printWarnings(result.warnings);
}

export function printScanPlan({ willUpdate = [], reasons = [] }) {
    console.log("Repository Map Needs Refresh");
    console.log("Scan Plan");
    console.log("");
    console.log("No files were written.");
    console.log("");
    console.log("Will update:");
    if (willUpdate.length === 0) {
        console.log("- (none)");
    } else {
        for (const filePath of willUpdate) {
            console.log(`- ${filePath}`);
        }
    }
    console.log("");
    console.log("Reasons:");
    if (reasons.length === 0) {
        console.log("- (none)");
    } else {
        for (const reason of reasons) {
            console.log(`- ${reason}`);
        }
    }
    console.log("");
    console.log("Next:");
    console.log("- Run: rck scan");
}
