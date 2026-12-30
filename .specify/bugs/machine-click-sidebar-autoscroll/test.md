# Bug Test: machine-click-sidebar-autoscroll

- **Slug**: machine-click-sidebar-autoscroll
- **Verified**: 2026-12-30
- **Verdict**: verified

## Reproduction (re-run after fix)

`clicking_a_machine_does_not_autoscroll_the_sidebar`: park the sidebar, click a
machine whose focused workspace is the last row, activate it, and assert the
scroll is preserved.
- Before fix: FAILED (`left: 15, right: 0` — scrolled to the bottom).
- After fix: ok (scroll stays 0).

## Regression suite

- `clicking_a_machine_does_not_autoscroll_the_sidebar` — ok (the fix).
- `expanded_machine_sidebar_reveals_newly_focused_workspace` — ok (keyboard
  reveal still works; the suppression is click-only).
- `client::shell` suite — 399 passed, 0 failed, 2 ignored (no regressions).
- Full `cargo test --bin herdr` and `cargo build` / `cargo fmt --check` — see
  the verification run.

## Manual checks

- Not run in a live GUI in this environment; validated via the unit reproduction
  and the full client-shell suite.