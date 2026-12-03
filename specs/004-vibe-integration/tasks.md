# Tasks: Vibe CLI integration

`TDD` marks a behavior in `tdd/test-list.md`; behavior tasks are driven by the
red-green loop, the rest here.

## Phase 1 — Foundation (non-behavior)

- [x] T001 Add `IntegrationTarget::Vibe` to the endpoint enum and `ALL` (append only) — `src/api/schema/integrations.rs`
- [x] T002 Add `vibe_dir()` honoring `VIBE_HOME` — `src/integration/env.rs` (TDD U1)
- [x] T003 Add Vibe constants, hook names and assets — `src/integration/mod.rs`
- [x] T004 Add `VibeInstallPaths` / `VibeUninstallResult` — `src/integration/types.rs`
- [x] T005 Author the POSIX hook asset — `src/integration/assets/vibe/herdr-agent-state.sh` (TDD A1–A4)
- [x] T006 Author the Windows hook asset — `src/integration/assets/vibe/herdr-agent-state.ps1`

## Phase 2 — Registration (TDD)

- [x] T007 `build_vibe_hooks_config` / `remove_vibe_hooks_block` / `vibe_hook_table` — `src/integration/config_edit.rs` (TDD U2–U4)
- [x] T008 `install_vibe` / `uninstall_vibe` / entry list — `src/integration/targets.rs` (TDD A5–A8)
- [x] T009 Registry label, commands, specs, supported list, registration validity — `src/integration/registry.rs` (TDD U5–U6, A9–A10)

## Phase 3 — Surface (non-behavior)

- [x] T010 Install/uninstall dispatch messages — `src/integration/actions.rs`
- [x] T011 CLI parse, usage and help — `src/cli/integration.rs`
- [x] T012 Integrations docs (en, ja, zh-cn) — `docs/next/website/src/content/docs/`

## Phase 4 — Verification

- [x] T013 `cargo nextest` for the vibe unit tests with `ZIG` exported
- [x] T014 `just check`
- [ ] T015 Open the PR against `arrrrny/herdr` referencing `#102`
