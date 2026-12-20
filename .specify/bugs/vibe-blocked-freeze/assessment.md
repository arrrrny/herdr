# Bug Assessment: Vibe blocked notification can freeze the whole Herdr TUI

- **Slug**: vibe-blocked-freeze
- **Created**: 2026-12-20
- **Source**: pasted text (user report, no issue URL)
- **Verdict**: likely valid, needs reproduction
- **Severity**: high - the whole TUI becomes unresponsive and only a restart recovers it

## Report (summarized)

The custom Vibe CLI integration occasionally freezes all of Herdr. It happens
after a Vibe agent becomes blocked (for example, asking a question), right when
Herdr shows the "vibe needs attention" notification. No crash is observed; the
UI simply stops responding until Herdr is restarted.

## Evidence gathered

- No herdr crash report on the machine (`~/Library/Logs/DiagnosticReports`),
  and no panic/hang line in the client or server logs.
- `~/.config/herdr/herdr-server.log` kept serving requests after the incident
  window, and the restarted client reconnected to the same server process -
  the server survived; the frozen component was the TUI client.
- `~/.config/herdr/herdr-client.log` for the frozen client (pid 48301) ends with
  ordinary raw-input warnings; the last entries are not an error.
- The power log shows nothing for the frozen pid.

## What was ruled out

- The Vibe hook script cannot block Herdr: it is a separate process that sends
  one JSON request over the API socket with a 0.5 s socket timeout.
- Server-to-client writes are non-blocking: the control queue is byte-bounded
  and disconnects the client on overflow instead of blocking
  (`src/server/client_transport.rs`).
- Sound playback runs on its own thread (`src/sound.rs`), and the configured
  toast delivery is `herdr`, so no synchronous desktop-notification command is
  on this path.
- A libghostty-vt parse hang would keep the server frozen across a client
  restart; the session recovered after the restart, so the hang is client-local.
- A replay of the real blocked/working hook payloads through the real hook
  script against a disposable named session was accepted by the API
  (`{"result":{"type":"ok"}}`) and did not freeze the nested TUI (sampled
  healthy: parked in `kevent`, normal render work).

## Open hypotheses

1. The client event loop parks on an await that never resolves after a
   notification/attention event (no stack was captured).
2. The client spins on a deadline that is never cleared, starving input.
3. A host-terminal write blocks because the outer terminal stopped consuming.

None can be confirmed without a stack from the frozen process, and the
incident process had already exited when the report arrived.

## Remediation

Preferred: make the next occurrence self-capturing. Add a client-loop stall
watchdog - a liveness ping through the loop's own event channel, so an idle
loop is distinguished from a stuck one - that runs `sample <pid>` into the
config directory when a ping goes unconsumed past a timeout. The captured
stack then names the exact await/loop to fix.

Follow-up once a sample exists: fix the identified stall point (hypothesis 1-3),
with a regression test for the specific await/deadline.
