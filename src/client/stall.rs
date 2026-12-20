//! Main-loop stall capture.
//!
//! A hang in the client event loop leaves no crash report and no log line, so
//! a frozen TUI looks exactly like an idle one from the outside. The watchdog
//! sends a liveness ping through the loop's own event channel: an idle loop
//! consumes it immediately, while a stalled loop leaves it queued. When a ping
//! stays unconsumed past the timeout, the process is sampled into the config
//! directory so the next freeze carries the stack that names the stall.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use super::events::ClientLoopEvent;

/// How often the watchdog pings the loop.
pub(crate) const PING_INTERVAL: Duration = Duration::from_secs(5);
/// How long a ping may stay unconsumed before the loop counts as stalled.
pub(crate) const STALL_TIMEOUT: Duration = Duration::from_secs(15);

/// Last ping the loop consumed, shared between the loop and the watchdog.
#[derive(Debug, Default)]
pub(crate) struct LoopLiveness {
    consumed: AtomicU64,
}

impl LoopLiveness {
    pub(crate) fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }

    /// Records that the loop processed `ping`.
    pub(crate) fn consumed(&self, ping: u64) {
        self.consumed.store(ping, Ordering::Release);
    }

    pub(crate) fn last_consumed(&self) -> u64 {
        self.consumed.load(Ordering::Acquire)
    }
}

/// The pure decision half of the watchdog: when to ping, and when to report.
#[derive(Debug, Default)]
pub(crate) struct StallWatch {
    next_ping: u64,
    awaiting: Option<(u64, Instant)>,
    reported: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct StallObservation {
    /// Ping to enqueue now, if any.
    pub(crate) ping: Option<u64>,
    /// True exactly once per stalled ping.
    pub(crate) stalled: bool,
}

impl StallWatch {
    pub(crate) fn new() -> Self {
        Self {
            next_ping: 1,
            awaiting: None,
            reported: false,
        }
    }

    /// Folds in the loop's consumed ping and decides the next action.
    ///
    /// A ping that the loop consumed clears the wait; one that stays
    /// unconsumed past [`STALL_TIMEOUT`] reports a single stall until the loop
    /// recovers, so a permanent hang does not spam samples.
    pub(crate) fn observe(&mut self, consumed: u64, now: Instant) -> StallObservation {
        let mut stalled = false;
        if let Some((ping, sent_at)) = self.awaiting {
            if consumed >= ping {
                self.awaiting = None;
                self.reported = false;
            } else if !self.reported && now.saturating_duration_since(sent_at) >= STALL_TIMEOUT {
                self.reported = true;
                stalled = true;
            }
        }
        let ping = self.awaiting.is_none().then(|| {
            let ping = self.next_ping;
            self.next_ping = self.next_ping.saturating_add(1);
            self.awaiting = Some((ping, now));
            ping
        });
        StallObservation { ping, stalled }
    }
}

/// Starts the watchdog thread. It exits once the client loop drops the event
/// receiver (normal shutdown or detach).
pub(crate) fn spawn_watchdog(
    liveness: Arc<LoopLiveness>,
    sender: tokio::sync::mpsc::Sender<ClientLoopEvent>,
) {
    let spawned = std::thread::Builder::new()
        .name("client-stall-watchdog".into())
        .spawn(move || {
            let mut watch = StallWatch::new();
            loop {
                std::thread::sleep(PING_INTERVAL);
                if sender.is_closed() {
                    return;
                }
                let observation = watch.observe(liveness.last_consumed(), Instant::now());
                if let Some(ping) = observation.ping {
                    // A full queue already means the loop is behind; the
                    // unconsumed ping still drives the stall timeout.
                    let _ = sender.try_send(ClientLoopEvent::WatchdogPing(ping));
                }
                if observation.stalled {
                    let capture = capture_stall_sample();
                    tracing::error!(
                        capture = capture.as_deref().unwrap_or("none"),
                        "client event loop stalled; captured a process sample"
                    );
                }
            }
        });
    if let Err(err) = spawned {
        tracing::warn!(err = %err, "failed to spawn client stall watchdog");
    }
}

/// Samples this process into the config directory (macOS only).
#[cfg(target_os = "macos")]
fn capture_stall_sample() -> Option<String> {
    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0);
    let path = crate::config::config_dir().join(format!("herdr-stall-{timestamp}.txt"));
    // Capture the output: `sample` prints a summary, and the client's stdout
    // is the TUI itself.
    let output = std::process::Command::new("/usr/bin/sample")
        .arg(std::process::id().to_string())
        .arg("2")
        .arg("-file")
        .arg(&path)
        .output();
    matches!(output, Ok(output) if output.status.success()).then(|| path.display().to_string())
}

#[cfg(not(target_os = "macos"))]
fn capture_stall_sample() -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn idle_loop_consuming_every_ping_is_never_reported() {
        let mut watch = StallWatch::new();
        let start = Instant::now();
        let mut consumed = 0;
        for step in 0..10u32 {
            let observation = watch.observe(consumed, start + PING_INTERVAL * step);
            if let Some(ping) = observation.ping {
                consumed = ping;
            }
            assert!(!observation.stalled);
        }
    }

    #[test]
    fn unconsumed_ping_reports_one_stall_and_recovers_after_consumption() {
        let mut watch = StallWatch::new();
        let start = Instant::now();
        let first = watch.observe(0, start);
        let ping = first.ping.expect("first ping");
        assert!(!first.stalled);

        let before_timeout = watch.observe(0, start + STALL_TIMEOUT - Duration::from_secs(1));
        assert!(!before_timeout.stalled);
        assert_eq!(before_timeout.ping, None);

        let at_timeout = watch.observe(0, start + STALL_TIMEOUT);
        assert!(at_timeout.stalled);

        let repeated = watch.observe(0, start + STALL_TIMEOUT + PING_INTERVAL);
        assert!(!repeated.stalled, "a permanent hang must report only once");
        assert_eq!(repeated.ping, None);

        let recovered = watch.observe(ping, start + STALL_TIMEOUT + 2 * PING_INTERVAL);
        assert!(!recovered.stalled);
        assert_eq!(
            recovered.ping,
            Some(ping + 1),
            "pings resume after recovery"
        );
    }
}
