# Chore Assessment: Tolerate Slow Codespace Bridges in the Machine Attach

- **Slug**: codespace-bridge-timeouts
- **Created**: 2026-12-01
- **Source**: pasted text (operator report: gh-codespace shows "reconnection" / "SSH authentication failed")
- **Verdict**: in scope
- **Size**: small

## Report (verbatim or summarized)

> gh-codespace keeps showing "reconnection" in the herdr UI; `herdr machine reconnect`
> fails with "SSH authentication failed". The codespace VM rebooted and the attach
> flaps. Rebooting the local host is not the fix. herdr is our own source, so change
> the timeouts.

## Summary

herdr connects to a saved machine with its OWN managed ssh config (it does not use
`~/.ssh/config`'s ControlMaster/keepalives). For noninteractive probes/attach it layers
`ConnectTimeout=10`, `ConnectionAttempts=1`, `ServerAliveInterval=15`,
`ServerAliveCountMax=4`, with a 15s command budget
(`NONINTERACTIVE_SSH_COMMAND_TIMEOUT`). A GitHub Codespace reached through the
`gh codespace ssh` ProxyCommand has a multi-second cold connect (measured 4–6s, higher
under load) that exceeds that window, so the attach drops and surfaces as
"authentication failed" / an endless reconnect loop. It worked all night only because
the bridge was warm; after the codespace VM rebooted the cold path dominated.

## Constitution Check

No project constitution exists in `.specify/constitution.md`. The change only widens
ssh transport timeouts; it does not alter behavior on fast hosts.

## Affected Paths

- `src/remote/attach.rs`:
  - `apply_noninteractive_ssh_options`: `ConnectTimeout` 10→30, `ConnectionAttempts`
    1→3, `ServerAliveCountMax` 4→10.
  - the managed `Host *` fallback block: `ServerAliveCountMax` 4→10.
  - `NONINTERACTIVE_SSH_COMMAND_TIMEOUT`: 15s→30s.
  - the unit test asserting the keepalive count.

## Proposed Approach

1. Widen the four timeouts above so a slow codespace/git bridge no longer trips the
   attach.
2. Update the test that pins `ServerAliveCountMax 4`.
3. Build is done by CI (`fork-native-release.yml` publishes the `nightly` release on
   merge to master); operators pick it up with `herdr-update` / `herdr update`.

## Verification to run

```
cargo test --bin herdr remote::attach  # the keepalive-config test
cargo build --release            # (CI builds the release; local build needs Zig 0.16)
```
