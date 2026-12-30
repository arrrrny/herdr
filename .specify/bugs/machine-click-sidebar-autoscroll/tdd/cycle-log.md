# TDD Cycle Log: machine-click-sidebar-autoscroll

## Red
- Added `clicking_a_machine_does_not_autoscroll_the_sidebar` (endpoints.rs).
- Before any fix code: `cargo test clicking_a_machine_does_not_autoscroll_the_sidebar`
  -> FAILED: `left: 15, right: 0` (sidebar scrolled to the bottom after clicking
  the machine and focusing its last workspace).

## Green
- Fix: set `mouse_sidebar_activation` when a machine is activated by a sidebar
  mouse click; suppress the focused-workspace reveal for that endpoint in the
  expanded sidebar render (keyboard navigation has no flag and still reveals).
- After the fix: same test -> ok (scroll stays 0).
- `expanded_machine_sidebar_reveals_newly_focused_workspace` -> ok (reveal
  preserved for non-click focus changes).
- Full `client::shell` suite -> 399 passed, 0 failed.

## Notes
- The reveal is suppressed at render time, so it covers every path that sets
  `reveal_focused_workspace` (activation, snapshot updates), not just one.