# Bug Fix: clicking a machine must not auto-scroll the sidebar

- **Slug**: machine-click-sidebar-autoscroll
- **Fixed**: 2026-12-30
- **Assessment**: ./assessment.md
- **Status**: applied
- **TDD artifacts**: ./tdd/cycle-log.md (red -> green); spec.md

## Summary

Activating a machine by clicking its row in the expanded sidebar changed the
active endpoint and its focused workspace, which the sidebar treated as a
navigation reveal and scrolled to show the focused workspace — jumping to the
bottom when that workspace was the last row. The fix suppresses that
focused-workspace reveal when the active endpoint was activated by a mouse click
on a machine row, so the clicked machine stays in place. Keyboard/programmatic
navigation still reveals.

## Changes

| File | Change | Notes |
|------|--------|-------|
| `src/client/shell/state.rs` | add `pub(super) mouse_sidebar_activation: Option<ClientEndpointId>` field; init `None` in constructor | tracks click-activated endpoint |
| `src/client/shell/endpoint_navigation.rs` | set `mouse_sidebar_activation` when `handle_endpoint_machine_click` pushes `ActivateEndpoint` for a machine | mouse-only; keyboard path unaffected |
| `src/client/shell/endpoint_sidebar.rs` | in `render_expanded`, skip the focus reveal when `active_endpoint_id == mouse_sidebar_activation` and clear the flag; clear it in `render_collapsed` too | render-time, path-independent suppression |
| `src/client/shell/render.rs` | add `mouse_sidebar_activation: &mut Option<ClientEndpointId>` to `ShellRenderState` | expose the flag to the render view |
| `src/client/shell/composition.rs` | pass the flag ref in both `ShellRenderState` constructions | plumbing |
| `src/client/shell/tests/endpoints.rs` | add `clicking_a_machine_does_not_autoscroll_the_sidebar` regression test | red before fix (scrolled to 15), green after (stays 0) |

## Diff Highlights

The sidebar no longer auto-scrolls to a click-activated machine's focused
workspace; keyboard navigation still reveals newly focused workspaces.

## Tests Added or Updated

- `src/client/shell/tests/endpoints.rs::clicking_a_machine_does_not_autoscroll_the_sidebar`
  — parks the sidebar, activates a machine whose focused workspace is the last
  row, and asserts the scroll is preserved (failed before the fix: scrolled to
  15).

## Local Verification

- `cargo test --bin herdr clicking_a_machine_does_not_autoscroll_the_sidebar` -> ok (green; was red before the fix).
- `cargo test --bin herdr expanded_machine_sidebar_reveals_newly_focused_workspace` -> ok (reveal preserved).
- `cargo test --bin herdr client::shell` -> 399 passed, 0 failed (no regressions).
- `cargo build` and `cargo fmt --check` -> clean (see verification run).

## Deviations from Assessment

None.

## Follow-ups

- None required. Monitor that keyboard reveal still works in the real UI.