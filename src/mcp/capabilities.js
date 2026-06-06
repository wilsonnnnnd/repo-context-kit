export const MCP_CAPABILITY_TIERS = Object.freeze({
    READ_ONLY: "read-only",
    WORKFLOW_WRITE: "workflow-write",
    TEST_EXEC: "test-exec",
    EXTERNAL_SIDE_EFFECT: "external-side-effect",
});

const MCP_CAPABILITY_TIER_VALUES = new Set(Object.values(MCP_CAPABILITY_TIERS));

export function normalizeCapabilityTier(value) {
    const tier = String(value ?? "").trim();
    return MCP_CAPABILITY_TIER_VALUES.has(tier) ? tier : MCP_CAPABILITY_TIERS.READ_ONLY;
}

export function buildMcpCapabilityPolicy({ enableWrite, enableTests, enableExternalSideEffects } = {}) {
    const allowed = new Set([MCP_CAPABILITY_TIERS.READ_ONLY]);
    if (enableWrite) {
        allowed.add(MCP_CAPABILITY_TIERS.WORKFLOW_WRITE);
    }
    if (enableWrite && enableTests) {
        allowed.add(MCP_CAPABILITY_TIERS.TEST_EXEC);
    }
    if (enableWrite && enableExternalSideEffects) {
        allowed.add(MCP_CAPABILITY_TIERS.EXTERNAL_SIDE_EFFECT);
    }
    return {
        allowedTiers: [...allowed],
        allows(tier) {
            return allowed.has(normalizeCapabilityTier(tier));
        },
    };
}

export function assertCapabilityAllowed(toolDef, allowedCapabilityTiers) {
    const tier = normalizeCapabilityTier(toolDef?.capabilityTier);
    if (allowedCapabilityTiers.has(tier)) {
        return;
    }
    const error = new Error(`MCP capability tier is not enabled for this server: ${tier}`);
    error.code = "MCP_CAPABILITY_NOT_ENABLED";
    throw error;
}
