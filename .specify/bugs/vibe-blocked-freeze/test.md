# Bug Test: Vibe blocked notification can freeze the whole Herdr TUI

- Slug: vibe-blocked-freeze
- Tested: 2026-12-20
- Result: partial - the freeze is not reproducible on demand; the new capture
  decision logic is unit-verified.

## Verification

- `cargo nextest run --locked --bin herdr -E 'test(stall::tests)'` -
  **2 passed** (3957 skipped):
  - `idle_loop_consuming_every_ping_is_never_reported`
  - `unconsumed_ping_reports_one_stall_and_recovers_after_consumption`
- `cargo fmt --check` - clean.

## Reproduction attempts

- Disposable named session, real Vibe hook payloads replayed through the real
  installed hook script (`~/.vibe/herdr/herdr-agent-state.sh`) for
  `session_start`, `pre_agent`, `approval_requested`, `pre_llm`, `pre_tool`,
  `post_tool`: every request was accepted by the API
  (`{"result":{"type":"ok"}}`), and a `sample` of the nested client showed it
  parked in `kevent` doing normal render work. No freeze.
- No herdr crash report, panic, or hang line exists for the original incident,
  and its process had already exited.

## Not run

- Full test suite (out of scope for this task).
- Clippy (long build on this machine; the change is a new module plus a match
  arm, formatted and compiled by the targeted run).

## PR

Opened against `arrrrny/herdr` (see the fix branch `fix/vibe-blocked-freeze`).
