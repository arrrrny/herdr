# TDD Verification: Vibe CLI integration

**Verdict**: `PASS_WITH_GAPS`
**Audited**: 2026-11-23 · baseline `aa112cca` · branch `issue/102-vibe-integration`

## Test-first evidence

Every behavior in `tdd/test-list.md` was written before its implementation and
observed red first (`tdd/cycle-log.md`, cycles 1–5). The reds were real failures,
not compile-only: the missing-asset red ran the real hook path and reported
`RED: asset missing`, the planner red reported
`called Option::unwrap() on a None value` at the vibe assertion, and the endpoint
red reported a concrete digest mismatch.

One red produced a design correction rather than an implementation: asserting
`is_reserved_native_state_source("herdr:vibe", "vibe")` was rejected by the
existing invariant test, which showed Vibe belongs in
`full_lifecycle_hook_authority` instead. The assertion was corrected, and the
production code now pins the right group.

## Acceptance-criteria coverage

| Criterion | Evidence |
|---|---|
| SC-001 install/status | `install_vibe_writes_hook_and_hooks_toml`; CLI run printed `vibe: current (v1)` |
| SC-002 idempotent, user hooks intact | `install_vibe_preserves_user_hooks_and_is_idempotent`; CLI run kept `my-lint` byte-identical |
| SC-003 uninstall only Herdr content | `uninstall_vibe_removes_only_herdr_content`; CLI run restored the file exactly |
| SC-004 missing home refused | `install_vibe_errors_when_config_dir_missing`; CLI exited 1 and created nothing |
| SC-005 session identity reported | `vibe_hook_reports_session_start_identity` (socket harness, local + CI) |
| SC-006 states + mismatch ignored | `vibe_hook_reports_lifecycle_states`, `vibe_hook_ignores_a_mismatched_event` |
| SC-007 silent outside Herdr | `vibe_hook_stays_silent_outside_herdr` |
| SC-008 CLI accepts vibe | `integration help`, parser, and `spec_matches_all_integration_targets` |
| SC-009 needs-repair detection | `vibe_status_reports_needs_repair_without_the_hooks_block`, `vibe_status_ignores_edits_outside_the_herdr_block` |
| SC-010 identity + session replacement | `vibe_is_identified_by_process_name_only`, `vibe_session_start_ref_replaces_the_stored_session` |

Beyond the spec, `planner_allows_supported_agents` pins `vibe --resume <id>` and
`vibe_is_full_lifecycle_hook_authority` pins state authority — without both, the
integration would collect a session id it could never use.

## Test strength

Mutation tooling is absent on this machine (`.specify/memory/tdd-profile.md`), so
four mutants were applied deliberately, observed, and reverted:

| Mutant | Observed result |
|---|---|
| event guard replaced with `if False:` in the hook asset | a `blocked` action on a `pre_agent` payload reported `state: blocked` instead of staying silent |
| state report sends `agent_session_id = "wrong-session"` | reported `agent_session_id: wrong-session`, so the lifecycle assertion fails |
| `remove_vibe_hooks_block` returns the content unchanged | 5 of 12 vibe tests failed, including `uninstall_vibe_removes_only_herdr_content` and `install_vibe_preserves_user_hooks_and_is_idempotent` |
| `plan()` loses the `("herdr:vibe", "vibe")` arm | `planner_allows_supported_agents` failed with `called Option::unwrap() on a None value` |

Each mutant was reverted and the suite returned green (`13 tests run: 13 passed`
for the vibe + planner set). One first attempt at mutant 2 deleted the assignment
line and produced a Python `IndentationError` rather than a behavior change; it
was replaced with the value mutant above so the evidence is a real behavioral
failure, not a syntax error.

## Gaps

1. **The Windows hook asset was not executed.** No PowerShell on this host and
   `just windows-lint` needs the Windows SDK (download + license acceptance).
   The `cfg(windows)` asset mirrors the Kimi/Grok scripts; CI's Windows job is
   the first real execution.
2. **No live agent smoke test.** AGENTS.md's live-manifest loop applies to
   `src/detect/manifests/`, which this feature does not touch. The hooks were
   validated against Vibe 3.2.0's own loader (`load_hooks_file` → `errors: None`)
   and against a real Unix socket, and identification is pinned by unit tests,
   but a full interactive Vibe session inside a Herdr pane was not driven
   end to end (that would have required installing the integration into the
   user's real `~/.vibe/hooks.toml`).
3. **Two environmental suite failures** remain on this host, both reproduced on
   pristine `origin/master`; see `tdd/cycle-log.md` (§ Verification).

## Not done here

- Screen detection (`src/detect/manifests/vibe.toml`), the `detect::Agent::Vibe`
  variant, and per-agent sound overrides — all depend on captured screen
  evidence and are out of scope per `spec.md`.
