# Chore Implement: codespace host-key verification on non-interactive attach

## Status

applied

## Branch

chore/codespace-host-key-verification

## Changes

- `src/remote/attach.rs` — `apply_noninteractive_ssh_options` now takes a
  `managed_config: bool` and no longer emits `StrictHostKeyChecking` on the CLI
  when a managed config is in play; the no-managed-config path keeps
  `-o StrictHostKeyChecking=accept-new` as the only default. A comment explains
  that a CLI `-o` overrides the user's Included config and records the residual
  changed-key limit.
- `src/remote/attach.rs` — `write_managed_ssh_config` emits
  `StrictHostKeyChecking accept-new` in the `Host *` block, read after the
  user's config is Included so a deliberate user setting wins (first-value-wins).
- `src/remote/attach.rs` — unit test renamed to
  `noninteractive_ssh_command_cannot_prompt_and_accepts_new_hosts`; it asserts
  the CLI does not duplicate the host-key directive when a managed config is in
  play (and defaults to `accept-new` when it is not), plus a negative assertion
  that `StrictHostKeyChecking=yes` is absent. The managed-config test asserts the
  new `Host *` default line. Timeouts stay ConnectTimeout=30 /
  ConnectionAttempts=3 / ServerAliveCountMax=10 from PR #100.
- `.specify/chores/codespace-host-key-verification/assessment.md` — corrected
  the recreated-codespace claim and documented the residual changed-key limit.
- `src/remote/attach.rs` — `authentication_command_with_config` (the
  interactive recovery path) no longer forces `StrictHostKeyChecking=yes` on
  the CLI; it rides the managed config's `accept-new` default so the user's
  setting wins and a recreated codespace no longer fails at exit 255 there
  either. Its test now asserts the absence of any CLI host-key directive and
  the config-owned default.
- `tests/machine_api.rs` — the machine API round-trip test asserted the removed
  `StrictHostKeyChecking=yes` CLI flag; it now asserts the CLI carries no
  host-key directive (the harness runs with `manage_ssh_config` enabled).
  This was the failing Linux check on the pre-fix head.
- `.specify/chores/codespace-host-key-verification/assessment.md` — trailing
  newline added.
- `src/remote.rs` + `tests/machine_setup.rs` — the saved-machine host-key hint
  said "saved machines use strict host-key checking", which is no longer true
  with `accept-new`; it now names both remedies (add an unknown key, remove a
  stale entry for a recreated host) and the test pins the new wording.

## Verification

- `cargo test --bin herdr noninteractive_ssh_command_cannot_prompt_and_accepts_new_hosts`
  and the managed-config test cover the change; deferred to the merge gate on
  this host (no rust toolchain available).
- Manual reproduction with herdr's managed ssh config against gh-codespace:
  - `StrictHostKeyChecking=yes` → exit 255, "Host key verification failed".
  - `StrictHostKeyChecking=accept-new` → exit 0, `Linux / x86_64`.

## Deviations from Assessment

None.
