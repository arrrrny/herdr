# Bug Assessment: sidebar auto-scrolls to the bottom when clicking a machine

- **Slug**: machine-click-sidebar-autoscroll
- **Created**: 2026-12-30T00:00:00Z
- **Source**: pasted text (user report)
- **Verdict**: valid
- **Severity**: medium

## Report (verbatim or summarized)

With 32 machines in the sidebar's " machines" list, a machine positioned in the
middle of the scroll (e.g. machine 16) is clicked, and the list auto-scrolls so
that machine ends up at the bottom. The user loses their place. The expectation
is that clicking a machine never auto-scrolls the sidebar.

## Symptom

Clicking a machine row in the expanded sidebar activates that machine and, as a
side effect, the sidebar jumps its scroll position (to the bottom when the newly
active machine's focused workspace is the last row), moving the clicked entry
out of the user's place.

## Reproduction

1. Open the sidebar with several machines so a machine (e.g. the 16th) is
   positioned in the middle of the scroll.
2. Click that machine row to activate it.
3. Observe the sidebar scroll jump so the active machine's focused workspace is
   revealed — landing at the bottom when that workspace is the last row.

Unknowns: exact terminal size / number of workspaces per machine
(`[NEEDS CLARIFICATION]` not required — the mechanism is deterministic from the
code and pinned by a regression test).

## Suspected Code Paths

- `src/client/shell/endpoint_navigation.rs:45` `handle_endpoint_machine_click` —
  clicking a machine row pushes `ClientShellAction::ActivateEndpoint`.
- `src/client/shell/state.rs:1309` `apply_active_snapshot` — when switching the
  active endpoint, `focused_workspace_id` changes, which sets
  `reveal_focused_workspace = true` (state.rs:1435-1442).
- `src/client/shell/endpoint_sidebar.rs:351-386` `render_expanded` — when
  `reveal_focused_workspace` is set, scrolls the list to reveal the focused
  workspace via `list_scroll_start_to_reveal` (scroll.rs:56), which lands at the
  bottom when the focused workspace is the last row.

## Root Cause Hypothesis

Activating a machine by clicking it changes the active endpoint and its focused
workspace. The sidebar treats that focus change like a navigation reveal and
scrolls to show the focused workspace. When that workspace is the last row, the
scroll jumps to the bottom. The reveal is meant for keyboard/programmatic
navigation; a mouse click on a machine should preserve the current scroll so the
user keeps their place. Confidence: high (mechanism traced in code; pinned by a
regression test that fails before the fix).

## Proposed Remediation

Suppress the focused-workspace reveal when the active endpoint changed due to a
mouse click on a machine row, while keeping the reveal for keyboard/programmatic
navigation. Concretely:

- Track that the active endpoint was activated by a sidebar mouse click
  (`mouse_sidebar_activation`).
- In `apply_active_snapshot`, skip setting `reveal_focused_workspace` when the
  active endpoint is that click-activated endpoint (consume the flag).
- Set the flag in `handle_endpoint_machine_click` when it pushes an
  `ActivateEndpoint` for a machine (not on collapse toggles).

**Files likely to change**:
- `src/client/shell/state.rs` (flag field + skip in `apply_active_snapshot`)
- `src/client/shell/endpoint_navigation.rs` (set flag on machine activation click)
- `src/client/shell/tests/endpoints.rs` (regression test)

**Tests to add or update**:
- Regression test: park the sidebar, click a machine whose focused workspace is
  the last row, activate it, and assert the sidebar scroll is preserved (not
  moved to the bottom).

## Risks & Considerations

- Must not suppress the reveal for keyboard/machine navigation via keybinds
  (only mouse clicks on machine rows). The flag is scoped to the click path.
- Must not break the collapsed sidebar (it already does not reveal on focus
  change; only the expanded path reveals on `reveal_focused_workspace`).
- Minimal change; no protocol/API impact.

## Open Questions

- None blocking.