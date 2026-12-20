# Bug Fix: Vibe blocked notification can freeze the whole Herdr TUI

- Slug: vibe-blocked-freeze
- Fixed: 2026-12-20
- Assessment: ./assessment.md
- Status: partial - the freeze is not yet root-caused; this change makes the
  next occurrence capture its own stack.

## Summary

The freeze could not be attributed from the available evidence. There is no
crash report, no panic or hang line in the logs, and the incident process had
already exited. A disposable-session replay of the real Vibe hook payloads was
accepted by the API without freezing the nested TUI, so the bug cannot be
reproduced on demand.

The remaining evidence points at the TUI client, not the server: the same
server process served the restarted client, and the session recovered without a
server restart. A client-loop hang leaves no trace by design, which is why this
incident produced nothing to diagnose.

This change adds that missing trace: a watchdog that pings the client event
loop through its own event channel and samples the process into the config
directory when a ping stays unconsumed. The next freeze will leave a
`herdr-stall-<timestamp>.txt` stack naming the exact await or loop to fix.

## Changes

| File | Change | Notes |
| --- | --- | --- |
| `src/client/stall.rs` | New stall watchdog: `LoopLiveness` (consumed-ping counter), `StallWatch` (pure ping/timeout decision), and `spawn_watchdog` (thread). | An idle loop consumes the ping immediately, so only a stuck loop trips the timeout; one report per stall avoids sample spam. A ping the queue dropped is retried on the next tick instead of latching the watchdog off. |
| `src/platform/macos.rs` | `capture_stall_sample`: samples the process with `sample` into the config directory. | OS-specific behavior stays in the platform layer; `src/platform/mod.rs` provides the non-macOS default. |
| `src/client/events.rs` | Added `ClientLoopEvent::WatchdogPing(u64)`. | Liveness ping carried on the loop's existing event channel. |
| `src/client/mod.rs` | Spawns the watchdog in `run_client_loop` and consumes `WatchdogPing` by recording it in `LoopLiveness`. | The watchdog exits when the loop drops its receiver. |
| `.specify/bugs/vibe-blocked-freeze/assessment.md` | Investigation record: evidence, ruled-out causes, open hypotheses. | Written before the change. |

## Diff Highlights

The loop proves liveness by consuming the ping:

```rust
match event {
    ClientLoopEvent::WatchdogPing(ping) => {
        loop_liveness.consumed(ping);
        continue;
    }
    ...
```

and the watchdog reports once when that ping stays unconsumed:

```rust
} else if !self.reported && now.saturating_duration_since(sent_at) >= STALL_TIMEOUT {
    self.reported = true;
    stalled = true;
}
```

## Follow-up

When a stall sample exists, fix the await/deadline it names and add a
regression test for that specific path.
