# repo-context-kit

Compact deterministic repository runtime for AI coding agents.

[npm package](https://www.npmjs.com/package/repo-context-kit) · [GitHub](https://github.com/wilsonnnnnd/repo-context-kit)

repo-context-kit is MCP-native first: MCP transport + runtime/v1 JSON state + minimal CLI fallback.

Primary interfaces:

1. MCP (`rck-mcp`)
2. runtime/v1 JSON (`.aidw/runtime/*.json`)
3. minimal CLI (`rck`)

It provides bounded repository context, runtime task state, verification framing, and confirmation-gated execution for AI coding agents.

## Install

Requires Node.js 18 or later. Install in your project to keep the tool version reproducible:

```bash
npm install --save-dev repo-context-kit
npx rck init
npx rck scan
npx rck context brief
```

Run local CLI commands through `npx rck`. For a global installation, use `npm install --global repo-context-kit`; the examples below use the directly available `rck` and `rck-mcp` commands.

Package versions and installation details: [repo-context-kit on npm](https://www.npmjs.com/package/repo-context-kit).

## MCP

```bash
rck-mcp --root <repo>
```

The MCP server is read-only by default. Write, test, and external-side-effect tiers require explicit opt-in and still honor the confirmation gate.

## Runtime

JSON is the source of truth:

- `.aidw/runtime/task.json`
- `.aidw/runtime/context.json`
- `.aidw/runtime/execution.json`
- `.aidw/runtime/verification.json`

Markdown is a readable view only.

## Usage

Default workflow:

```bash
rck init
rck scan
rck doctor
rck check
rck task prompt <taskId>
# human implementation
rck task checklist <taskId>
rck task pr <taskId>
rck scan --check
rck check --strict
```

Preflight for local or CI usage:

```bash
rck scan --check
rck check --strict
```

- `scan --check` verifies generated context and runtime JSON freshness.
- `check --strict` evaluates governance signals without writing files.
- `scan --auto` is a managed refresh mode for gated/MCP flows. It is not the default human workflow.
- `doctor` explains setup, freshness, and PDGL readiness when something feels off.

Command reference:

```bash
rck init
rck init --dry-run
rck init --force
rck init --force --update-agent-files
rck scan [--check]
rck scan --auto
rck doctor
rck install-status
rck version --paths
rck context brief
rck context next-task
rck context workset <taskId>
rck task prompt <taskId>
rck task checklist <taskId>
rck task pr <taskId>
rck gate status
rck gate reset
rck gate confirm task <taskId>
rck gate confirm task <taskId> --ttl-minutes <n> --json
rck gate confirm tests <taskId>
rck gate confirm tests <taskId> --json
rck gate run-test <taskId> --token <token>
rck gate run-test <taskId> --token <token> --json
rck check [--explain]
rck check [--strict | --warn-only]
rck metrics
```

Use `rck <command> --help` for command-specific options.

## Working with shared knowledge and task runners

Use this package for bounded **repository** context and verification framing. Keep cross-project decisions in the owning knowledge system (for example Obsidian); keep scheduling, chat dispatch and delivery notifications in the task runner. Do not duplicate their ledgers here.

Start with `rck context brief`, inspect the relevant task/workset, and expand only when needed. On resume, inspect existing outputs and verification before repeating work. Existing explicit authorization can be reused for unchanged scope; runtime gate tokens, capability opt-ins and host permissions still apply.

The repository index and freshness walk exclude `.local`, `playwright-report` and `test-results` directories, alongside existing build/dependency exclusions. This prevents private task runtime files and browser reports from inflating context or invalidating scans. It does not delete those files or implement a general secrets filter.

After upgrading, run `rck scan` to refresh generated context, then `rck scan --check` and `rck check --strict`. Existing agent files are not silently overwritten; review template changes before explicitly using `rck init --force --update-agent-files`.

## Task context quality

`rck context workset <taskId>` and `rck.context.workset` rank the indexed files using the task title and facts, with explicit file paths preferred. They return bounded candidates, not a guarantee of complete dependency coverage; no task match returns an empty file list. CLI task worksets include the saved task facts so resuming agents can inspect the goal and acceptance criteria. Required checks describe what to run, not evidence that tests passed.

Context hashes include nested values and preserve array order. The internal brief-cache helper uses content fingerprints (including package metadata, canonical rules and runtime state), scopes paths to the selected repository, and invalidates older cache headers. This does not automatically refresh generated scan artifacts: run `rck scan --check` and explicitly refresh stale context.

## License

Original material covered by this repository is licensed under [MIT + NO CLAUDE (MITNC-1.0)](LICENSE). Third-party materials retain their own terms. See [LICENSING.md](LICENSING.md) for scope and earlier-release information.

## Node.js development environment

Use Node.js 24 LTS for local development and CI; `.nvmrc` selects the major version. The published CLI retains its existing consumer runtime compatibility; this change standardizes the contributor environment.
