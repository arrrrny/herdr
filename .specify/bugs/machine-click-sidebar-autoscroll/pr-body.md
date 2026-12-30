## Problem

Clicking a machine in the sidebar's " machines" list auto-scrolled the list to
the bottom when that machine's focused workspace was the last row, losing the
user's place (repro: 32 machines, machine 16 mid-scroll, click -> jumps to bottom).

## Fix

Suppress the focused-workspace reveal when the active endpoint was activated by
a mouse click on a machine row, so the clicked entry stays where the user put
it. Keyboard/programmatic navigation still reveals newly focused workspaces.

## Changes

- `src/client/shell/state.rs` — add `mouse_sidebar_activation` (set on click-activation, init `None`)
- `src/client/shell/endpoint_navigation.rs` — set the flag when a machine is activated by click
- `src/client/shell/endpoint_sidebar.rs` — skip the focus reveal for the click-activated endpoint (expanded; collapsed clears it)
- `src/client/shell/render.rs` / `composition.rs` — plumb the flag through `ShellRenderState`
- `src/client/shell/tests/endpoints.rs` — regression test (red before, green after)

## Validation

- `clicking_a_machine_does_not_autoscroll_the_sidebar` — red before fix (scrolled to 15), green after (stays 0)
- `expanded_machine_sidebar_reveals_newly_focused_workspace` — ok (reveal preserved for non-click changes)
- `cargo test --bin herdr client::shell` — 399 passed, 0 failed
- `cargo build` / `cargo fmt --check` — clean

Skill sync: n/a — no exported skill/entrypoint surface changed.