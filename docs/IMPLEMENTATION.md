# MVP implementation record

> Исторический документ исходного MVP. Актуальная структура из четырёх пакетов, Zod/Commander и инструменты описаны в docs/REFACTOR.md и README.md.
> Date: 2026-12-01. Branch: feat/mvp. Final implementation commit: 02d4c00.

Native implementation and independent final review. All review findings reproduced and fixed; no deferred findings. Full pnpm check passes (33 unit/integration tests, 2 Chromium tests, external package installation). See STATUS.md for current limitations.

## Decisions made during implementation

- Ruling: work in fresh repository on feat/mvp without another worktree — only approved docs exist; no existing product work to isolate — cost if wrong: checkout shared, so inspect changes before every commit.

- Pre-flight 1→9: package exports target dist; build packages before source integration tests. Ruling: build packages in dependency order with TypeScript, tests import source where testing units and facade dist for subprocess integration — prevents development-only export behavior — cost: rebuild needed after changes.

- Ruling: immutable resolved config excludes plugin instances — freezing plugin state would break legitimate closures — cost: plugins remain trusted mutable code as designed.

- Ruling: output.dir must be a root subdirectory — Rsbuild cleans build output and must not delete project/parent files — cost: external output paths unsupported in MVP.

- Ruling: CORS defaults to {origin:[]} rather than false — MF plugin interprets false as unspecified and installs wildcard — cost: cross-origin hosts must opt in explicitly.

- Ruling: initial tasks share source/dist interfaces, so verified foundation grouped in one implementation commit — avoids unusable intermediate package exports — cost: coarser history.

- Ruling: bin shebang passes --no-env-file to Bun — automatic Bun .env injection defeats Rsbuild custom mode precedence — cost: direct JS invocations must pass the flag, documented; installed pnpm bin verified.

- Ruling: native hooks initialized and validated before build/server — direct config checks alone miss deferred overrides — cost: preview initializes native configs without compilation.

- Ruling: CI configured for Ubuntu/macOS but local support evidence is macOS arm64 only — no remote/push authorization required for local workflow creation — cost: first CI may expose platform issues.

- Final: Ruling: options immutability and conflict diagnostics regraded important — public plugin contract promises immutable options and actionable conflicts — fixed together with CLI option boundary; RED→GREEN tests. No deferred minor.

- Final: Ruling: stale plan/spec status must be corrected as required task-9 documentation, not deferred polish — user explicitly requested reliable context for future sessions — cost if wrong: future agents may repeat completed work.

- Ruling: backend-native validators are registered via contribution context protectPlugin, not a second universal extension framework — preserves backend/federation separation while checking after deferred hooks — cost: protocol extension for backend-aware contributors.

- Ruling: retain 1440-minute release-age with exact-version exceptions for pinned initial graph — selected latest backend versions are under 24 hours old; a global zero would disable checks for future updates — cost: bootstrap versions installed before maturity window, no other versions excluded.
