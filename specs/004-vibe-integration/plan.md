# Implementation Plan: Vibe CLI integration

**Feature**: `specs/004-vibe-integration/spec.md` · **Branch**: `issue/102-vibe-integration`

## Approach

Vibe 3.x ships a documented hook surface exactly parallel to the CLIs Herdr
already integrates: `[[hooks]]` entries in `<vibe-home>/hooks.toml`, each
spawned with a JSON payload on stdin discriminated by `hook_event_name`. The
integration therefore reuses two established Herdr shapes rather than inventing
one:

1. **Marker-block TOML registration** — the Kimi integration's
   `build_kimi_config_with_hooks` / `remove_kimi_config_block` pattern, because
   Vibe keeps hooks in a TOML file Herdr does not own.
2. **Action-argument hook scripts** — the Kimi/Grok asset shape
   (`herdr-agent-state.sh <action>`), because one script can serve every event
   while each `[[hooks]]` entry names its own action.

Herdr owns `<vibe-home>/herdr/` outright (script + Windows script) and owns only
its marker block inside `hooks.toml`.

## Components

| Component | File | Change |
|---|---|---|
| Endpoint enum | `src/api/schema/integrations.rs` | Append `IntegrationTarget::Vibe` and its `ALL` entry (append-closed enum: new variant only, no reorder). |
| Vibe home | `src/integration/env.rs` | `vibe_dir()` — `VIBE_HOME` else `~/.vibe`. |
| Constants | `src/integration/mod.rs` | Hook names, assets, `VIBE_INTEGRATION_VERSION`, marker block, hook-event table. |
| Hook asset | `src/integration/assets/vibe/herdr-agent-state.{sh,ps1}` | New. Reads the payload, maps its action to `pane.report_agent[_session]`. |
| TOML registration | `src/integration/config_edit.rs` | `build_vibe_hooks_config` / `remove_vibe_hooks_block` / `vibe_hook_table`. |
| Install/uninstall | `src/integration/targets.rs` | `install_vibe` / `uninstall_vibe` / `vibe_hooks_entries`. |
| Result types | `src/integration/types.rs` | `VibeInstallPaths`, `VibeUninstallResult`. |
| Dispatch | `src/integration/actions.rs` | Install and uninstall arms with messages. |
| Registry | `src/integration/registry.rs` | Label, command names, supported list, specs entry (`18`), `vibe_hooks_registration_is_valid`. |
| CLI | `src/cli/integration.rs` | Parse `vibe`, usage and help lines. |
| Agent identity | `src/detect/mod.rs` | `Agent::Vibe` (process identification), label, executable, `full_lifecycle_hook_authority`, lookup aliases. No screen manifest. |
| Session replacement | `src/terminal/state.rs` | Allow a superseding Vibe `session_start` report to replace the stored session. |
| Resume planner | `src/agent_resume.rs` | Official source + `vibe --resume <id>`. |
| Sound overrides | `src/config/sound.rs` | `ui.sound.agents.vibe`. |
| Docs | `docs/next/website/src/content/docs/{,ja/,zh-cn/}` | Integrations section, command lists, versions, state list, agent table and `agent start` kinds, config-reference key. |

## Hook map

| Vibe hook | `match` | Action | Herdr method |
|---|---|---|---|
| `session_start` | (all sources) | `session` | `pane.report_agent_session` |
| `pre_agent` | `main` | `working` | `pane.report_agent` |
| `post_agent` | `main` | `idle` | `pane.report_agent` |
| `notification` | `re:approval_requested\|question_asked` | `blocked` | `pane.report_agent` |
| `notification` | `re:turn_completed\|turn_failed` | `idle` | `pane.report_agent` |
| `session_end` | (all reasons) | `idle` | `pane.report_agent` |

`pre_agent`/`post_agent` are scoped to `main` because Vibe also fires
`post_agent` for subagents; an unscoped entry would mark the pane idle while the
main agent still works.

## Risks

- **Frozen enum.** `IntegrationTarget` is reachable from published codecs.
  Appending a variant matches how `Grok` and `AntigravityCli` were added; no
  existing variant is renamed, reordered or reinterpreted, and the wire digest
  fixtures must stay untouched.
- **User config.** `hooks.toml` is user-owned. Every write goes through
  `config_file::write_config` (atomic, hard-link and symlink guarded) after
  `check_config_targets`.
- **Subagent churn.** Vibe fires `post_tool` per tool call; those events are
  deliberately not registered, keeping the hook cheap on a per-tool-call path.

## Verification

- `cargo nextest run --locked -E 'test(vibe)'` for the Rust unit tests
  (`ZIG=$HOME/.local/share/herdr/zig-0.16.0/zig`).
- `tests/cli/hooks.rs` drives the real shell asset against a recording
  `UnixListener`, asserting the JSON-RPC request (Linux CI; the suite is gated
  off macOS).
- `just check` before committing.
