# Chore Implement: codespace host-key verification on non-interactive attach

## Status

applied

## Branch

chore/codespace-host-key-verification

## Changes

- `src/remote/attach.rs` — `apply_noninteractive_ssh_options`:
  `StrictHostKeyChecking=yes` → `StrictHostKeyChecking=accept-new`, with a comment
  explaining that a CLI `-o` overrides the user's Included config and that a recreated
  codespace fails strict checking with exit 255.
- `src/remote/attach.rs` — unit test
  `noninteractive_ssh_command_cannot_prompt_or_accept_unknown_hosts` now asserts
  `StrictHostKeyChecking=accept-new` (timeouts stay ConnectTimeout=30 /
  ConnectionAttempts=3 / ServerAliveCountMax=10 from PR #100).

## Verification

- `cargo test --bin herdr noninteractive_ssh_command_cannot_prompt_or_accept_unknown_hosts`
  → 1 passed; 0 failed.
- Manual reproduction with herdr's managed ssh config against gh-codespace:
  - `StrictHostKeyChecking=yes` → exit 255, "Host key verification failed".
  - `StrictHostKeyChecking=accept-new` → exit 0, `Linux / x86_64`.

## Deviations from Assessment

None.