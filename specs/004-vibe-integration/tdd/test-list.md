---
feature: 004-vibe-integration
loop: outside-in
profile: .specify/memory/tdd-profile.md
spec_criteria: 9
planned_at: aa112cca
suite_baseline: green
---

# Test List: Vibe CLI integration

## Outer loop: acceptance behaviors

| id  | behavior | traces | kind | state | test |
| --- | -------- | ------ | ---- | ----- | ---- |
| A1 | A `session_start` payload reports `pane.report_agent_session` with Vibe's session id and source | SC-005 | example | DONE | `tests/cli/hooks.rs::vibe_hook_reports_session_start_identity` |
| A2 | `working`, `blocked` and `idle` payloads report the matching `pane.report_agent` state | SC-006 | example | DONE | `tests/cli/hooks.rs::vibe_hook_reports_lifecycle_states` |
| A3 | A payload for an event other than the action's reports nothing | SC-006 | example | DONE | `tests/cli/hooks.rs::vibe_hook_ignores_a_mismatched_event` |
| A4 | A hook with no Herdr environment reports nothing and exits zero | SC-007 | example | DONE | `tests/cli/hooks.rs::vibe_hook_stays_silent_outside_herdr` |
| A5 | Install writes the hook script and a Herdr block into `hooks.toml` and reports `current` | SC-001 | example | DONE | `src/integration/tests.rs::install_vibe_writes_hook_and_hooks_toml` |
| A6 | Installing over a user `hooks.toml` twice preserves the user hook and yields one Herdr block | SC-002 | example | DONE | `src/integration/tests.rs::install_vibe_preserves_user_hooks_and_is_idempotent` |
| A7 | Uninstall removes the Herdr block and script, leaving the user hook | SC-003 | example | DONE | `src/integration/tests.rs::uninstall_vibe_removes_only_herdr_content` |
| A8 | Install with no Vibe home fails naming the directory and writes nothing | SC-004 | example | DONE | `src/integration/tests.rs::install_vibe_errors_when_config_dir_missing` |
| A9 | Status reports need-repair when the Herdr block was removed by hand | SC-009 | example | DONE | `src/integration/tests.rs::vibe_status_reports_needs_repair_without_the_hooks_block` |
| A10 | Status reports outdated when the installed script carries an older marker | SC-001 | example | DONE | `src/integration/tests.rs::vibe_status_reports_outdated_scripts` |
| A11 | The CLI parser accepts `vibe` for install and uninstall | SC-008 | example | DONE | `tests/cli/contracts.rs` help surface + `src/cli/integration.rs` armour via A5 |
| A12 | The tracked docs list Vibe in install, uninstall, versions and state-reporting prose | SC-001 | example | DONE | `scripts/test_docs_translation_parity.py` + review |
| A13 | A reported vibe session plans `vibe --resume <id>`, and vibe hook reports own the lifecycle state | SC-005 | example | DONE | `src/agent_resume.rs::planner_allows_supported_agents`, `src/detect/mod.rs::vibe_is_full_lifecycle_hook_authority` |

| A14 | A Vibe pane is identified by process name, and a superseding `session_start` replaces the stored session for every documented source | SC-010 | example | DONE | `src/terminal/state.rs::vibe_session_start_ref_replaces_the_stored_session`, `src/detect/mod.rs::vibe_is_identified_by_process_name_only` |
| A15 | A user hook added after the Herdr block keeps status `current`; an edited Herdr-owned entry reads `outdated` | SC-009 | edge | DONE | `src/integration/tests.rs::vibe_status_ignores_edits_outside_the_herdr_block` |

## Inner loop: unit behaviors

### `src/integration/env.rs`

| id  | behavior | traces | kind | state | test |
| --- | -------- | ------ | ---- | ----- | ---- |
| U1 | `vibe_dir` returns `$VIBE_HOME` when set, `~/.vibe` otherwise | FR-009 | edge | DONE | `tests.rs::vibe_dir_honors_vibe_home` |

### `src/integration/config_edit.rs`

| id  | behavior | traces | kind | state | test |
| --- | -------- | ------ | ---- | ----- | ---- |
| U2 | Building the block appends exactly one marker-delimited block of `[[hooks]]` tables | FR-003 | example | DONE | `tests.rs::build_vibe_hooks_config_registers_every_event_once` |
| U3 | Removing the block restores the surrounding content byte-identically | FR-003 | example | DONE | `tests.rs::remove_vibe_hooks_block_restores_the_original_content` |
| U4 | Every entry carries a unique `name` and main-agent scoping on the turn hooks | FR-004 | example | DONE | `tests.rs::vibe_hook_entries_name_and_scope` |

### `src/integration/registry.rs`

| id  | behavior | traces | kind | state | test |
| --- | -------- | ------ | ---- | ----- | ---- |
| U5 | The label is `vibe`, the command name is `vibe`, and `ALL` holds 18 targets | FR-001 | example | DONE | `tests.rs::vibe_registry_entry` |
| U6 | A current script with a missing block reads as needs-repair | FR-008 | edge | DONE | `tests.rs::vibe_registration_validity` |

## Verification

- single: `cargo nextest run --locked -E 'test(vibe)'`
- file: `cargo nextest run --locked --test cli`
- suite: `just check`
