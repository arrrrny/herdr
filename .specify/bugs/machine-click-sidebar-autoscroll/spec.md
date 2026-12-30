# Bug Spec: clicking a machine must not auto-scroll the sidebar

- **Slug**: machine-click-sidebar-autoscroll
- **Source**: `.specify/bugs/machine-click-sidebar-autoscroll/assessment.md`
- **Feature directory**: `.specify/bugs/machine-click-sidebar-autoscroll`

## Acceptance criteria

1. Activating a machine by clicking its row in the expanded sidebar must not
   change the sidebar's scroll position. The clicked machine stays where the
   user put it.
2. The focused-workspace reveal must still happen for keyboard/programmatic
   navigation (e.g. `expanded_machine_sidebar_reveals_newly_focused_workspace`
   continues to pass).
3. Collapsed sidebar and machine-collapse-toggle behavior are unchanged.

## Failing-test scenario (reproduction)

- Local endpoint with 2 workspaces; remote endpoint with 14 workspaces (unique
  branches so each is a row), focused on the first while parked.
- Sidebar parked at scroll 0; the remote machine row is visible and its last
  workspace (ws_114) is the final row.
- Click the remote machine row to activate it, then deliver its snapshot focused
  on ws_114 (the last row).
- Before the fix the sidebar scrolls to 15 (bottom); after the fix it stays 0.

## Out of scope

- Changing keyboard navigation reveal behavior (intentionally preserved).
- The collapsed sidebar (it does not reveal on focus change; unchanged).