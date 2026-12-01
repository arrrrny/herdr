# Chore Assessment: codespace host-key verification on non-interactive attach

## Verdict

in scope

## Size

S (one ssh option + unit test alignment)

## Problem

After PR #100 (timeouts) merged and the nightly binary was installed, `herdr machine status`
still reported gh-codespace as `error: remote platform detection failed: exit status: 255`,
and the UI kept showing "reconnection".

Root cause (reproduced with herdr's exact managed ssh invocation):

- `apply_noninteractive_ssh_options` passed `-o StrictHostKeyChecking=yes` on the ssh
  command line.
- An ssh CLI `-o` beats the user's config, which herdr only `Include`s — so the user's
  `StrictHostKeyChecking no` / `UserKnownHostsFile=/dev/null` for `Host gh-codespace`
  was silently overridden.
- A codespace recreated under the same label has a new ed25519 host key that is not in
  known_hosts, so every non-interactive probe/attach failed with
  `No ED25519 host key is known for gh-codespace and you have requested strict checking.
  Host key verification failed.` (exit 255). Interactive ssh worked because it does not
  pass that flag.

Evidence:

- `ssh -F <managed-config> ... -o StrictHostKeyChecking=yes -T gh-codespace '/bin/sh -s'`
  → exit 255, "Host key verification failed".
- Same command with `StrictHostKeyChecking=accept-new` → exit 0, `Linux / x86_64`.

## Approach

In `apply_noninteractive_ssh_options` (src/remote/attach.rs), stop passing
`StrictHostKeyChecking` on the ssh command line and instead default it in the
managed config's `Host *` block (`write_managed_ssh_config`):

- A command-line `-o` beats every config file, so keeping the directive on the
  CLI would silently override a deliberate `StrictHostKeyChecking yes`/`no` in
  the user's config — the same class of override this change removes. The
  managed config `Include`s the user's config first and OpenSSH keeps the first
  obtained value, so emitting `StrictHostKeyChecking accept-new` in the
  `Host *` block lets the user's setting genuinely win while still supplying a
  default.
- Unknown host keys are accepted and recorded (the codespace-recreated-with-no-
  prior-entry case), so non-interactive attach works out of the box.
- Changed host keys are still rejected — the man-in-the-middle protection of
  `yes` is preserved; only the unknown-key case is relaxed.
- The no-managed-config path keeps `-o StrictHostKeyChecking=accept-new` on the
  CLI, where there is no file to carry the default.
- Interactive authentication (`authentication_command_with_config`) no longer
  forces `StrictHostKeyChecking=yes` on the CLI either: it rides the same
  managed config, so the user's setting wins and the `accept-new` default
  applies. This also fixes the recreated-codespace failure on herdr's own
  interactive recovery path (the PR's original "interactive ssh works" evidence
  covered a hand-typed `ssh`, not herdr's recovery command).

Update the unit test
`noninteractive_ssh_command_cannot_prompt_and_accepts_new_hosts` to assert the
CLI no longer duplicates the host-key directive when a managed config is in
play (and still defaults to `accept-new` when it is not), plus a negative
assertion that `StrictHostKeyChecking=yes` is absent.

## Residual limit

`accept-new` is trust-on-first-use: it accepts and records an *unknown* key but
still rejects a *changed* one. A codespace recreated under the same `Host` label
*after* a key was already recorded therefore keeps failing with
`REMOTE HOST IDENTIFICATION HAS CHANGED` (exit 255). Fully closing that needs a
herdr-owned `UserKnownHostsFile` the managed config points at so herdr can
rotate the entry it owns; that is out of scope here. The reported case
(`UserKnownHostsFile=/dev/null`, no prior entry) is fixed.

## Out of scope

- The timeout widening shipped in PR #100 (ConnectTimeout=30, ConnectionAttempts=3,
  ServerAliveCountMax=10, NONINTERACTIVE_SSH_COMMAND_TIMEOUT=30s) — already merged.
- Any herdr config-file knob for ssh options (none exists today).
