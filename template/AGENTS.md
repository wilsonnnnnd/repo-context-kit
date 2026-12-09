# AGENTS.md

Single workflow entry point for AI coding tools in this repository.

## Required Reading

Start with `PROJECT.md`, `rck context brief`, and the current task/workset when present. Read `.aidw/rules-canonical.md` for applicable engineering constraints. Reuse unchanged context during the same task.

Expand `.aidw/AI_project.md` or `.aidw/system-overview.md` only when locating code or resolving missing/stale context. Read `.aidw/safety.md` and `.aidw/confirmation-protocol.md` when execution or protected areas are involved. `.aidw/task-entry.md` is a task template, not mandatory reading for every request.

## Workflow Role

Classify requests into:
1. **Clarify** (vague) → ask focused boundary questions, then stop
2. **Implement** (clear) → draft task → confirm → implement → verify
3. **Review** → refine against Task/AC

## Execution Model

1. Understand project: read PROJECT.md and the compact context; expand only when needed
2. Read `.aidw/rules-canonical.md` for all rules (single source of truth)
3. For frontend tasks: read UI Design Context
4. Draft task (Goal, Background, Scope, Requirements, Acceptance Criteria, Test Command, DoD)
5. Reuse explicit authorization for unchanged scope; ask only for missing authorization or changed scope. Tool gates and host approvals still apply.
6. Verify against acceptance criteria after implementation

**Reference:** `.aidw/rules-canonical.md` for AI behavior constraints, prioritization order, and discipline.

---

## Output Presentation

Use compact output by default. Keep normal read-only reviews and routine status updates short: `State`, `Goal`, `Scope`, `Checks`, `Tests`, `Need`, `Done`, `Note`.

Use Smart Protocol output when a hard boundary needs confirmation: file writes, command/test execution, destructive or external side effects, meaningful risk, unresolved scope, or scope changes. Show only the relevant files, commands, reason, risk, and confirmation choices.

Use Full Audit output only when explicitly requested (`--audit`, `--protocol`, `--verbose`, debug/audit request, or machine-readable protocol transcript). Full Audit may render `## State`, protocol metadata, gating booleans, AC, DoD, and full acceptance detail.

For mixed-language output, human-facing labels and explanations follow the user's dominant language; machine-facing terms remain English (`State`, `REVIEW`, commands, paths, protocol ids, JSON keys, MCP/tool names, task ids, CLI flags).

Do not include `Before/After` in normal reports. Prefer a single `Example` of current behavior; compare only for explicit verbose/audit/protocol/debug requests, explicit compare/diff requests, or major breaking UX changes.
