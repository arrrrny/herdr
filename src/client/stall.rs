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
    awaiting: Option<AwaitingPing>,
    reported: bool,
}

/// One ping in flight, and how the loop can prove it is still alive.
#[derive(Debug, Clone, Copy)]
struct AwaitingPing {
    ping: u64,
    since: Instant,
    /// The loop's consumed counter when the ping was attempted. A ping that
    /// never reached the queue cannot be consumed, so later progress on the
    /// counter is what clears it.
    consumed_at_send: u64,
    delivered: bool,
}

impl AwaitingPing {
    fn recovered(self, consumed: u64) -> bool {
        if self.delivered {
            consumed >= self.ping
        } else {
            consumed > self.consumed_at_send
        }
    }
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
    /// A ping the loop consumed clears the wait; one that stays unconsumed
    /// past [`STALL_TIMEOUT`] reports a single stall until the loop recovers,
    /// so a permanent hang does not spam samples. A ping dropped on a full
    /// queue still drives the timeout, but any loop progress clears it, so a
    /// drop can never latch the watchdog off.
    pub(crate) fn observe(&mut self, consumed: u64, now: Instant) -> StallObservation {
        let mut stalled = false;
        if let Some(awaiting) = self.awaiting {
            if awaiting.recovered(consumed) {
                self.awaiting = None;
                self.reported = false;
            } else if !self.reported
                && now.saturating_duration_since(awaiting.since) >= STALL_TIMEOUT
            {
                self.reported = true;
                stalled = true;
            }
        }
        let ping = self.awaiting.is_none().then(|| {
            let ping = self.next_ping;
            self.next_ping = self.next_ping.saturating_add(1);
            ping
        });
        StallObservation { ping, stalled }
    }

    /// Records that `ping` was attempted, and whether it reached the loop's
    /// queue.
    ///
    /// A delivered ping waits to be consumed. A dropped one (full queue) is
    /// still timed: a full queue is itself evidence that the loop is behind,
    /// and any loop progress clears the wait so pings resume.
    pub(crate) fn ping_sent(&mut self, ping: u64, consumed: u64, now: Instant, delivered: bool) {
        self.awaiting = Some(AwaitingPing {
            ping,
            since: now,
            consumed_at_send: consumed,
            delivered,
        });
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
                let now = Instant::now();
                let consumed = liveness.last_consumed();
                let observation = watch.observe(consumed, now);
                if let Some(ping) = observation.ping {
                    // A full queue already means the loop is behind: the ping
                    // is still timed, and loop progress clears it.
                    let delivered = sender.try_send(ClientLoopEvent::WatchdogPing(ping)).is_ok();
                    watch.ping_sent(ping, consumed, now, delivered);
                }
                if observation.stalled {
                    let capture =
                        crate::platform::capture_stall_sample(&crate::config::config_dir());
                    tracing::error!(
                        capture = capture.as_deref().unwrap_or("none"),
                        "client event loop stalled"
                    );
                }
            }
        });
    if let Err(err) = spawned {
        tracing::warn!(err = %err, "failed to spawn client stall watchdog");
    }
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
            let now = start + PING_INTERVAL * step;
            let observation = watch.observe(consumed, now);
            if let Some(ping) = observation.ping {
                watch.ping_sent(ping, consumed, now, true);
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
        watch.ping_sent(ping, 0, start, true);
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

    #[test]
    fn dropped_ping_recovers_on_loop_progress_and_still_reports_a_hang() {
        let mut watch = StallWatch::new();
        let start = Instant::now();
        let first = watch.observe(0, start);
        let ping = first.ping.expect("first ping");
        // The event queue was full: this ping never reached the loop.
        watch.ping_sent(ping, 0, start, false);

        // Any loop progress clears the dropped wait and pings resume.
        let progress = watch.observe(1, start + PING_INTERVAL);
        let retry_ping = progress.ping.expect("progress must re-arm the ping");
        assert_eq!(retry_ping, ping + 1);
        assert!(!progress.stalled);

        // A stuck loop behind a full queue is still sampled.
        watch.ping_sent(retry_ping, 1, start + PING_INTERVAL, false);
        let at_timeout = watch.observe(1, start + PING_INTERVAL + STALL_TIMEOUT);
        assert!(
            at_timeout.stalled,
            "a dropped ping must not disable reporting"
        );
        let repeated = watch.observe(1, start + PING_INTERVAL + STALL_TIMEOUT + PING_INTERVAL);
        assert!(!repeated.stalled, "a permanent hang must report only once");
    }
}
