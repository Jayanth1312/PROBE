# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this project is

`probe` (product name: **probe**) is an AI-powered API testing tool. It goes beyond manual request/response testing to automatically generate context-aware edge cases, detect semantic bugs and business logic flaws, and integrate into CI/CD pipelines. The vision is an AI-native testing platform that understands what an API is *supposed* to do — not just whether it returns 200.

Current state: CLI tool built with TypeScript, compiled to `dist/`, published as the `probe` binary. Future phases add a web dashboard, SaaS platform, and enterprise features.

## Product Roadmap

### Phase 1 (0–6 months): CLI + CI
- OpenAPI-to-test pipeline (parse spec → auto-generate test suite)
- AI edge case engine (LLM infers domain from endpoint names/schema)
- GitHub Actions integration (`uses: probe/run@v1`)
- Explanation layer (plain-English bug descriptions)
- CLI local dev mode: `probe scan --spec openapi.yaml --base-url http://localhost:3000`

### Phase 2 (6–18 months): Platform
- Web dashboard for test results and history
- Stateful scenario engine (multi-step test chains)
- Traffic-augmented testing (learn from real production traffic)
- Team collaboration features

### Phase 3 (18–36 months): SaaS + Enterprise
- Production monitoring mode
- Compliance reporting
- Enterprise SSO, audit logs, role-based access

## Phase 1 MVP Features

1. **OpenAPI-to-test pipeline** — parse spec, generate test suite automatically
2. **Context-aware edge case engine** — LLM infers domain (fintech, e-commerce, auth, etc.) from endpoint names and schema; generates domain-specific edge cases
3. **Anomaly detection** — rule-based + LLM hybrid; flags unexpected response shapes, status codes, missing fields
4. **GitHub Actions integration** — `uses: probe/run@v1` step for CI pipelines
5. **Explanation layer** — plain-English descriptions of detected bugs
6. **CLI scan mode** — `probe scan --spec openapi.yaml --base-url http://localhost:3000`

## AI Integration Strategy

- **Rule-based**: schema parsing, status code validation, required field checks (fast, deterministic)
- **LLM (Claude)**: domain inference, edge case generation, anomaly explanation
- **Hybrid**: run rules first; invoke LLM selectively on flagged anomalies to reduce cost/latency
- **Domain taxonomy**: fintech, e-commerce, auth, inventory, messaging — each has known bug patterns
- **Models**: Claude Haiku for high-volume generation; Claude Sonnet for analysis and explanation

## Key Differentiators

- **Runtime behavioral graph** — learns from actual API traffic to detect behavioral drift
- **Bug taxonomy database** — categorized, domain-specific bug patterns (not just schema validation)
- **Stateful scenario engine** — multi-step test chains (create → read → update → delete)
- **CI feedback loop / memory** — prioritizes historically high-yield tests across runs

## Planned Tech Stack Evolution

Current stack → target stack:

| Layer | Current | Target (Phase 1–2) |
|---|---|---|
| Runtime | Node.js | Bun (faster startup, native TypeScript) |
| HTTP client | axios | undici / Bun fetch (parallel requests) |
| OpenAPI | none | `@apidevtools/swagger-parser` |
| AI | none | Anthropic Claude (haiku + sonnet) |
| Backend (Phase 2) | — | Hono + Bun |
| Storage (Phase 2) | JSON files | Postgres + pgvector, Redis (Upstash) |

## Commands

```bash
# Development (run without building)
npm run dev -- <args>          # e.g. npm run dev -- send https://httpbin.org/get

# Build
npm run build                  # tsc → dist/

# Run built binary
npm start -- <args>            # node dist/index.js <args>

# Lint
npm run lint
```

No test suite exists yet.

## Architecture

### Entry point & CLI registration
`src/index.ts` creates the root `commander` `Command`, then delegates to `register*` functions in `src/commands/`. Each command file exports a single `register*Command(program)` function that attaches subcommands.

### Request lifecycle (for `probe send` and `probe run`)
1. **Variable resolution** (`src/core/variables.ts`) — `resolveRequest()` interpolates `{{VAR}}` placeholders into a request. Priority: dynamic/builtin vars > env vars > collection vars > `process.env`. Built-ins: `$timestamp`, `$guid`, `$randomInt`, `$randomEmail`, etc.
2. **Execution** (`src/core/executor.ts`) — `executeRequest()` sends the request via axios. Always uses `validateStatus: () => true` (never throws on HTTP errors). Returns an `ExecutionResult`.
3. **Assertions** (`src/core/assertions.ts`) — `runAllAssertions()` evaluates declarative `TestAssertion[]` against the response. `runTestScript()` runs a Postman-compatible `pm.*` script via `new Function(...)`.
4. **Reporting** (`src/core/reporter.ts`) — prints results to terminal with chalk.

### Persistence
All data lives in `~/.probe/` (JSON files). `src/storage/index.ts` owns all reads/writes — no database. Subdirectories: `collections/`, `environments/`, `history/`, `reports/`, plus `config.json`.

### Key types (`src/types/index.ts`)
- `ApiRequest` / `ApiResponse` / `ExecutionResult` — the core HTTP lifecycle types
- `Collection` — contains `CollectionItem[]` (each wraps an `ApiRequest` + `TestAssertion[]`) and collection-level `variables`
- `Environment` — list of `EnvVariable` with `enabled` flag and `text`/`secret` type
- `RunReport` — saved result of a `probe run` execution; used for CI exit codes and `--output`

### Adding a new command
1. Create `src/commands/<name>.ts` exporting `register<Name>Command(program: Command)`
2. Import and call it in `src/index.ts`
