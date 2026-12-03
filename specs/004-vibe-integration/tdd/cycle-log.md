---
feature: 004-vibe-integration
profile: .specify/memory/tdd-profile.md
engine: manual (no zfa on this machine)
baseline_commit: aa112cca
---

# Cycle Log: Vibe CLI integration

## Baseline

```bash
ZIG=$HOME/.local/share/herdr/zig-0.16.0/zig cargo nextest run --locked
```

Green on `aa112cca`. The known `tests/live_handoff.rs` PTY flake recorded in
`.specify/memory/tdd-profile.md` is environmental and unrelated.

## Cycle 1 — the hook reports session identity and lifecycle state

**Red**: `src/integration/assets/vibe/herdr-agent-state.sh` did not exist.
`tests/cli/hooks.rs::vibe_hook_reports_session_start_identity` drives the real
asset against a recording `UnixListener`; the suite is gated off macOS, so the
red was also reproduced locally on this host with a socket harness that mirrors
the Rust harness:

```
$ python3 /tmp/vibe-hook-harness.py session '{"hook_event_name":"session_start",...}'
RED: asset missing at src/integration/assets/vibe/herdr-agent-state.sh
```

**Green**: after authoring the asset, the same harness returned

```
{"method": "pane.report_agent_session",
 "params": {"agent": "vibe", "agent_session_id": "vibe-session",
            "session_start_source": "resume", "source": "herdr:vibe", ...}}
```

and `working`, `blocked`, `idle` each returned `pane.report_agent` with the
matching `state`. Mismatched events, unknown actions, a payload with no session
id, an empty payload, and a run without Herdr's environment all returned `NONE`
with exit 0.

## Cycle 2 — the same file says nothing it cannot justify

**Red**: the first asset version reported `idle` for an empty payload, because
the event backstop only rejected a *present but wrong* `hook_event_name`. The
Rust test asserts `run_vibe_hook("idle", "")` is `None`.

**Green**: the backstop now requires the event to be present:

```rust
if event is None or event not in expected_events[action]:
    raise SystemExit(0)
```

Re-ran the harness: empty payload → `NONE`; `session_start` and `post_agent`
still report.

## Cycle 3 — install, registration and status

**Red**: `cargo check --locked --all-targets` failed with
`cannot find function install_vibe`, `VIBE_HOOK_ENTRIES`,
`build_vibe_hooks_config` and the rest of the surface, for the tests already
appended to `src/integration/tests.rs`.

**Green**: `cargo nextest run --locked -E 'test(vibe)'` → 11 tests passed.

End-to-end through the built binary against a throwaway `VIBE_HOME` holding a
user hook:

```
installed vibe integration hook to /tmp/vibe-e2e/.vibe/herdr/herdr-agent-state.sh
registered vibe hooks at /tmp/vibe-e2e/.vibe/hooks.toml
vibe: current (v1)
```

and the rewritten `hooks.toml` kept the user's `[[hooks]] name = "my-lint"`
entry byte-identical above the marker block. Uninstall restored that file to
exactly the user's bytes, removed the script, and removed the now-empty
`herdr/` directory. Installing with no Vibe home exited 1 with
`vibe config directory not found at ...` and created nothing.

**Compatibility**: Vibe 3.2.0's own loader parses the result with zero errors:

```
$ python -c 'load_hooks_file(Path("/tmp/vibe-e2e/.vibe/hooks.toml"))'
errors: None
hook count: 7
 - my-lint post_agent None echo lint 3.0
 - herdr-session-start session_start None  session 10.0
 - herdr-pre-agent pre_agent 'main'  working 10.0
 - herdr-post-agent post_agent 'main'  idle 10.0
 - herdr-turn-blocked notification 're:approval_requested|question_asked'  blocked 10.0
 - herdr-turn-idle notification 're:turn_completed|turn_failed'  idle 10.0
 - herdr-session-end session_end None  idle 10.0
```

## Cycle 4 — a reported session can actually be resumed

**Red**, and the most valuable red of the feature: a reviewer-grade reading of
`agent_resume.rs` and `detect/mod.rs` showed the integration would collect a
session id and then do nothing with it. Adding the planner assertion first
failed:

```
panicked at src/agent_resume.rs:653: planner_allows_supported_agents
called `Option::unwrap()` on a `None` value
```

**Green**: `("herdr:vibe", "vibe")` added to `is_official_agent_source` and a
`vibe --resume <id>` arm to `plan()`.

A first attempt also asserted `is_reserved_native_state_source("herdr:vibe",
"vibe")` — and the existing invariant test
`native_state_reservation_excludes_full_lifecycle_sources` rejected it. That
test encodes the real rule: a *reserved* source is session-identity-only and
gives up state authority (claude, codex, devin, grok), while a full-lifecycle
source owns state (pi, omp, kimi, opencode, kilo, mastracode, ziki). Vibe
reports working/blocked/idle, so it belongs to the second group. The assertion
was corrected to `!is_reserved...` and `("herdr:vibe", "vibe")` was added to
`full_lifecycle_hook_authority` with its own pinning test.

`cargo nextest run --locked -E 'test(/agent_resume|vibe|native_state_reservation/)'`
→ 37 tests passed.

## Cycle 5 — the frozen endpoint contract

**Red**: `server::client_commands::tests::advertised_client_shell_method_shapes_stay_at_the_v1_contract`
failed with `integration.install` computing `c67f1486...` against the fixture's
`913055b8...`. Adding a variant to the generation-1 `IntegrationTarget` enum
changes that method's param-shape digest, because the enum is materialized into
the request schema.

This was raised as a maintainer decision (append to the frozen enum and re-freeze
one digest, or ship Vibe as an experimental CLI-only target like `letta`). The
maintainer chose the append. The fixture now holds the new digest and the
pinning test records why, so the re-freeze is auditable rather than silent:

```rust
// `integration.install` was re-frozen once, when the append-only
// `IntegrationTarget` enum gained `vibe` (herdr#102). No existing
// variant changed or was reordered, and an old client never sends the
// new value, so the generation-1 codec stays compatible; nothing else
// in the fixture moved.
```

The regenerated `docs/next/api/herdr-api.schema.json` diff confirms the append is
purely additive: two enum arrays gain `"vibe"`, and no other line changes.

**Green**: `cargo nextest run --locked -E 'test(/advertised_client_shell|integration|vibe/)'`
→ 226 tests passed.

## Verification on this host

`cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`,
`just maintenance-test`, `just ui-hot-path-architecture-test`,
`just integration-assets-test` and `just docs-contract-test` all pass.

Full suite (`cargo nextest run --locked --no-fail-fast`): **4167 of 4169 passed**.
The two failures are environmental and reproduce on pristine `origin/master` in a
clean worktree on this host:

- `platform::macos::launchd_spawn::tests::plist_escapes_values_and_never_restarts`
  fails deterministically on `origin/master` at baseline commit `aa112cca`.
- `platform::remote_bridge_tests::legacy_bridge_has_no_idle_deadline` fails only
  under the full parallel run on this loaded host and passes 3/3 in isolation;
  `src/platform/remote_bridge*` is untouched by this feature.

Two other tests (`app::api::tests::agent_explain_evaluates_with_server_manifest_cache`
and `server_reload_agent_manifests_reports_runtime_override`) fail on this host
because `~/.local/state/herdr/agent-detection/remote/` holds downloaded manifests
that shadow the bundled rules. They pass with `XDG_STATE_HOME` pointed at an empty
directory, which is how the full-suite figures above were produced. Neither is
related to this feature.

`just windows-lint` could not run: it needs the Windows SDK at
`~/.local/share/herdr/windows-cross/`, which requires downloading Microsoft's SDK
and accepting its license. The `cfg(windows)` hook asset mirrors the existing
Kimi/Grok PowerShell assets and has not been executed on Windows.

## Cycle 6 — the pool review (session replacement and identity)

**Red**: `vibe_session_start_ref_replaces_the_stored_session`, written first
against `set_agent_session_ref_for_session_start`, failed with
`startup report should be accepted` — the report was rejected outright, not
merely ignored for replacement.

That exposed the real defect behind the review finding: a full-lifecycle
session report is only persisted when `process_present` holds, i.e. when the
pane's running agent is *identified*. `parse_agent_label("vibe")` was `None`
because there was no `Agent::Vibe`, so every Vibe session report was parked as
a pending replacement and the integration could never produce a resumable
session. Fixing only the replacement arm would have left a feature that
reports and never resumes.

**Green**: `Agent::Vibe` added as process identification only (label,
executable, lookup aliases, `full_lifecycle_hook_authority`; deliberately *not*
in `SCREEN_MANIFEST_AGENTS`, since Vibe's state comes from hooks), plus the
replacement arm for `startup | resume | clear | fork`. The test now anchors the
pane through `anchor_full_lifecycle_session(.., Agent::Vibe, ..)` and passes for
all four sources.

## Cycle 7 — status scoped to the Herdr block

**Red**: `vibe_status_ignores_edits_outside_the_herdr_block` failed against the
whole-file comparison: a user hook appended after the Herdr block made a
healthy integration read as needing repair.

**Green**: `vibe_hooks_block_section` extracts the marker block, and status
compares only that. Re-running the same test against the previous whole-file
comparison reproduces the red, and against the new comparison it passes;
editing a Herdr-owned entry still reads `outdated`.

## Final verification on the reviewed head (`59f0cc6a`)

- `cargo fmt --check`, `cargo clippy --all-targets --locked -- -D warnings`: clean.
- `cargo nextest run --locked --no-fail-fast`: 4170 of 4171 passed; the single
  failure is the pre-existing `platform::macos::launchd_spawn` test that also
  fails on pristine `origin/master` here.
- `just maintenance-test` (210 tests), `just ui-hot-path-architecture-test`,
  `just integration-assets-test`, `just docs-contract-test`: pass.
