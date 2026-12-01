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

In `apply_noninteractive_ssh_options` (src/remote/attach.rs), replace
`StrictHostKeyChecking=yes` with `StrictHostKeyChecking=accept-new`:

- Unknown host keys are accepted and recorded (the codespace-recreated case), so
  non-interactive attach works out of the box.
- Changed host keys are still rejected — the man-in-the-middle protection of `yes`
  is preserved; only the unknown-key case is relaxed.
- Interactive authentication (`authentication_command_with_config`) already uses
  `StrictHostKeyChecking=yes` with a TTY; it is unchanged.

Update the unit test `noninteractive_ssh_command_cannot_prompt_or_accept_unknown_hosts`
to assert `StrictHostKeyChecking=accept-new`.

## Out of scope

- The timeout widening shipped in PR #100 (ConnectTimeout=30, ConnectionAttempts=3,
  ServerAliveCountMax=10, NONINTERACTIVE_SSH_COMMAND_TIMEOUT=30s) — already merged.
- Any herdr config-file knob for ssh options (none exists today).