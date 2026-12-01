# Chore Implementation: Tolerate Slow Codespace Bridges in the Machine Attach

- **Slug**: codespace-bridge-timeouts
- **Status**: applied
- **Branch**: chore/codespace-bridge-timeouts

## What changed

`src/remote/attach.rs` — widen the noninteractive ssh transport timeouts so a slow
GitHub Codespace bridge (`gh codespace ssh` ProxyCommand, 4–6s cold connect, higher
under load) no longer trips the attach into a reconnect loop:

1. `apply_noninteractive_ssh_options`:
   - `ConnectTimeout` 10 → **30**
   - `ConnectionAttempts` 1 → **3**
   - `ServerAliveCountMax` 4 → **10** (tolerate ~150s of a bridge stall)
   - (`ServerAliveInterval` stays 15, `BatchMode=yes`, etc. unchanged)
2. Managed `Host *` fallback config block: `ServerAliveCountMax` 4 → **10**.
3. `NONINTERACTIVE_SSH_COMMAND_TIMEOUT`: 15s → **30s**.
4. Updated the unit test that pinned `ServerAliveCountMax 4` → `10`.

## Why this is the right layer

herdr uses its OWN managed ssh config for machine attach/probe (it does not inherit
`~/.ssh/config`'s ControlMaster/keepalives), so the fix belongs in herdr, not in the
user's ssh config. Fast hosts are unaffected — these are upper bounds, not new delays.

## Build / release path

Local release builds need Zig 0.16.0 (the vendored libghostty-vt requires it; the host
has 0.15.2). Rather than build locally, this merges to master and CI
(`.github/workflows/fork-native-release.yml`) publishes the `nightly` release
(x86_64-apple-darwin + linux64). Operators pick it up with `herdr-update` (which pulls
`arrrrny/herdr` `nightly`) or `herdr update`.

## Verification

```
cargo test --bin herdr managed_ssh_config_includes_user_config_then_fallback  # keepalive config
```

(The full `cargo build --release` is exercised by CI; locally it needs
`ZIG=/path/to/zig-0.16.0`.)

## Deviations from Assessment

None. The operator also asked to ensure the codespace ("workplace") runs the latest
custom binary — after merge, run `herdr-update` on gh-codespace (and the local host) to
pull the new nightly.