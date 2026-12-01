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

## Verification

- `cargo test --bin herdr noninteractive_ssh_command_cannot_prompt_and_accepts_new_hosts`
  and the managed-config test cover the change; deferred to the merge gate on
  this host (no rust toolchain available).
- Manual reproduction with herdr's managed ssh config against gh-codespace:
  - `StrictHostKeyChecking=yes` → exit 255, "Host key verification failed".
  - `StrictHostKeyChecking=accept-new` → exit 0, `Linux / x86_64`.

## Deviations from Assessment

None.
