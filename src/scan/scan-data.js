import { detectEntryPoints } from "./detectors/entry-points.js";
import { buildOverview } from "./detectors/overview.js";
import { detectProjectType } from "./detectors/project-type.js";
import {
    detectReusableSystem,
    detectSharedUi,
    detectUtilityDirs,
} from "./detectors/reusable-system.js";
import { detectRiskAreas } from "./detectors/risk-areas.js";
import { detectUISystem } from "./detectors/ui-system.js";
import {
    getClosestStructurePath,
    detectStructure,
    getStructureDescription,
} from "./detectors/structure.js";
import { exists, isDirectory } from "./fs-utils.js";
import {
    detectPackageMetadata,
    detectTechStack,
    getPackageJson,
} from "./package-utils.js";

function extractReferencedDirectories(lines) {
    const referencedDirs = new Set();
    const pathMatches = lines.flatMap(
        (line) => line.match(/(?:\.[A-Za-z0-9_-]+|[A-Za-z0-9_-]+)(?:\/[A-Za-z0-9_.-]+)+\/?/g) || [],
    );

    for (const match of pathMatches) {
        const normalized = match.replace(/`/g, "").replace(/\/+$/, "");
        const mappedStructurePath = getClosestStructurePath(normalized);

        if (mappedStructurePath && exists(mappedStructurePath)) {
            referencedDirs.add(mappedStructurePath);
            continue;
        }

        if (isDirectory(normalized)) {
            referencedDirs.add(normalized);
            continue;
        }

        const lastSlashIndex = normalized.lastIndexOf("/");
        if (lastSlashIndex === -1) {
            continue;
        }

        const parentDir = normalized.slice(0, lastSlashIndex);
        const mappedParentPath = getClosestStructurePath(parentDir);

        if (mappedParentPath && exists(mappedParentPath)) {
            referencedDirs.add(mappedParentPath);
            continue;
        }

        if (parentDir && isDirectory(parentDir)) {
            referencedDirs.add(parentDir);
        }
    }

    return [...referencedDirs];
}

function mergeStructureWithReferences(structure, reusableSystem, risks) {
    const structureByLabel = new Map(structure.map((item) => [item.label, item]));
    const referencedDirs = extractReferencedDirectories([
        ...reusableSystem.sections.flatMap((section) => section.items),
        ...risks,
    ]);

    for (const dir of referencedDirs) {
        const label = `${dir}/`;

        if (structureByLabel.has(label)) {
            continue;
        }

        structureByLabel.set(label, {
            label,
            description:
                getStructureDescription(dir) ||
                "referenced project directory with shared implementation significance",
        });
    }

    return [...structureByLabel.values()];
}

export function buildProjectScanData() {
    const projectType = detectProjectType();
    const techStack = detectTechStack(projectType);
    const packageMetadata = detectPackageMetadata();
    const packageJson = getPackageJson();
    const uiSystem = detectUISystem(packageJson);
    const sharedUi = detectSharedUi();
    const utilityDirs = detectUtilityDirs();
    const reusableSystem = detectReusableSystem(
        projectType,
        sharedUi,
        utilityDirs,
    );
    const structure = detectStructure(projectType);
    const risks = detectRiskAreas(projectType, structure, sharedUi);
    const mergedStructure = mergeStructureWithReferences(
        structure,
        reusableSystem,
        risks,
    );
    const entryPoints = detectEntryPoints(projectType);
    const overview = buildOverview(projectType, techStack);

    return {
        projectType,
        techStack,
        packageMetadata,
        uiSystem,
        reusableSystem,
        risks,
        mergedStructure,
        entryPoints,
        overview,
    };
}
