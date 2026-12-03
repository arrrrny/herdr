# Feature Specification: Vibe CLI integration

**Feature Branch**: `issue/102-vibe-integration`

**Created**: 2026-11-23

**Status**: Draft

**Input**: User description: "/spec-whole Add \"vibe\" to integrations and open a PR" — source issue: https://github.com/arrrrny/herdr/issues/102

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Vibe panes report their session so they survive a restart (Priority: P1)

An operator runs Mistral Vibe CLI inside a Herdr pane. After a Herdr server
restart the pane comes back with a fresh `vibe` and the conversation is gone,
because nothing told Herdr which Vibe session that pane belonged to. Installing
the Vibe integration makes Vibe's `session_start` hook report the session id, so
Herdr can resume the pane with `vibe --resume <id>`.

**Why this priority**: Session identity is the guaranteed capability every
integration provides. Without it, adding the target buys nothing.

**Independent Test**: Install the integration, fire a Vibe `session_start`
payload at the installed hook script over a recording socket, and confirm the
request is `pane.report_agent_session` carrying Vibe's session id and source.

**Acceptance Scenarios**:

1. **Given** a Vibe home directory that exists, **When** the integration is
   installed, **Then** the Herdr hook script and a Herdr-owned `[[hooks]]` block
   in `hooks.toml` exist, and `herdr integration status` reports `vibe: current`.
2. **Given** a `session_start` payload with a session id and a `source`,
   **When** the installed hook runs, **Then** it reports
   `pane.report_agent_session` with that session id and source.
3. **Given** the installed hook script, **When** Herdr resumes the pane,
   **Then** it uses `vibe --resume <session-id>`.

---

### User Story 2 - Vibe panes report their state, so the sidebar is honest (Priority: P2)

While Vibe's hooks report, Herdr must show working, blocked and idle from the
agent instead of guessing from the screen.

**Why this priority**: State reporting is what makes the pane useful at a
glance, but the integration is still worth having for session restore alone.

**Independent Test**: Fire each lifecycle payload at the hook and confirm the
reported state, then confirm a non-`notification` payload is ignored by the
`blocked` entry.

**Acceptance Scenarios**:

1. **Given** a turn starts, **When** the `pre_agent` hook runs, **Then** the
   reported state is `working`.
2. **Given** Vibe asks for approval or asks a question, **When** the
   `notification` hook runs, **Then** the reported state is `blocked`.
3. **Given** a turn completes or fails, **When** the `notification` hook runs,
   **Then** the reported state is `idle`.
4. **Given** a hook payload for a different event than the action it was
   invoked with, **When** the hook runs, **Then** it reports nothing.

---

### User Story 3 - Installing never damages an existing Vibe setup (Priority: P1)

A user already has `~/.vibe/hooks.toml` with their own hooks and has installed
Vibe plugins. Installing and uninstalling the Herdr integration must not disturb
any of it.

**Why this priority**: Overwriting user configuration is data loss. This is a
precondition for shipping the installer at all.

**Independent Test**: Pre-populate `hooks.toml` with a user hook, install,
uninstall, and confirm the user hook survives byte-identical while the Herdr
block appears exactly once and then disappears.

**Acceptance Scenarios**:

1. **Given** `hooks.toml` with a user hook, **When** the integration is
   installed twice, **Then** the user hook is untouched and exactly one Herdr
   block exists.
2. **Given** an installed integration, **When** it is uninstalled, **Then** the
   Herdr block and the Herdr hook script are gone and everything else in
   `hooks.toml` remains.
3. **Given** no Vibe home directory, **When** the integration is installed,
   **Then** installation fails with an error naming the missing directory and
   writes nothing.
4. **Given** an installed integration whose `hooks.toml` block was removed by
   hand, **When** status is read, **Then** it reports the target as needing
   repair rather than current.

### Edge Cases

- Vibe home resolves from `VIBE_HOME` when set, otherwise `~/.vibe`.
- The hook stays silent when it is not running inside Herdr (no `HERDR_ENV=1`,
  no socket path, no pane id), so a user's global `hooks.toml` cannot error
  outside Herdr.
- Vibe runs hooks for subagents too. `pre_agent` and `post_agent` must be
  scoped to the main agent so a subagent's turn cannot mark the pane idle while
  the main agent is still working.
- A `session_start` payload with no session id reports nothing rather than
  inventing one.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `IntegrationTarget` MUST include `vibe`, listed by
  `herdr integration status`, installable and uninstallable through both the CLI
  and the integrations panel.
- **FR-002**: Installation MUST write the hook script to
  `<vibe-home>/herdr/herdr-agent-state.sh` (`herdr-agent-state.ps1` on Windows).
- **FR-003**: Installation MUST register the Herdr hooks in
  `<vibe-home>/hooks.toml` inside a marker block, preserving every byte outside
  it.
- **FR-004**: The registration MUST use Vibe's documented hook types
  (`session_start`, `pre_agent`, `post_agent`, `notification`, `session_end`)
  with a unique `name` per entry and main-agent scoping on the turn hooks.
- **FR-005**: The hook MUST report session identity through
  `pane.report_agent_session` with Vibe's `session_id` and `source`.
- **FR-006**: The hook MUST report `working`, `blocked` and `idle` through
  `pane.report_agent`.
- **FR-007**: Uninstall MUST remove exactly the Herdr block, the Herdr script
  directory and nothing else.
- **FR-008**: Status MUST report `current`, `outdated`, or needs-repair when the
  script is current but the `hooks.toml` registration is missing or drifted.
- **FR-009**: Vibe availability MUST be detected by the `vibe` command on the
  user's `PATH` (including the login-shell `PATH`).
- **FR-010**: The integrations documentation MUST list Vibe (English, Japanese,
  Chinese) with its install command and version.
- **FR-011**: A Vibe pane MUST be identifiable by its process name, so a
  reported session is persisted rather than parked, and a superseding session
  report MUST replace the stored one.

### Key Entities

- **Vibe install paths**: the hook script path and the `hooks.toml` path, both
  under the resolved Vibe home.
- **Herdr hook block**: the marker-delimited region of `hooks.toml` Herdr owns.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: After `herdr integration install vibe`, `herdr integration
  status` prints `vibe: current (...)`, and the hook script and `hooks.toml`
  block both exist.
- **SC-002**: Installing over a `hooks.toml` containing a user hook leaves that
  hook intact and produces exactly one Herdr block, even when installed twice.
- **SC-003**: Uninstalling leaves `hooks.toml` with the user hook only, and
  removes the Herdr script.
- **SC-004**: Installing with no Vibe home directory fails with an error naming
  that directory and creates no files.
- **SC-005**: A `session_start` payload produces exactly one
  `pane.report_agent_session` request carrying the session id and source.
- **SC-006**: `working`, `blocked` and `idle` payloads each produce the matching
  `pane.report_agent` state, and a mismatched event produces no request at all.
- **SC-007**: A hook run without Herdr's environment produces no request and
  exits successfully.
- **SC-008**: `herdr integration install/uninstall vibe` are accepted by the CLI
  help and the argument parser.
- **SC-009**: Removing the Herdr block by hand makes `herdr integration status`
  report the target as needing repair.
- **SC-010**: `parse_agent_label("vibe")` resolves to the Vibe agent, and a
  `session_start` report for an identified Vibe pane replaces the stored session
  for every documented source (`startup`, `resume`, `clear`, `fork`).

## Out of Scope

- Screen state detection for Vibe (`src/detect/manifests/vibe.toml`). AGENTS.md
  requires captured bottom-buffer evidence and a live hot-reload smoke test per
  detection change; Vibe's state comes from its hooks, so no manifest is needed
  for the integration to work. `Agent::SCREEN_MANIFEST_AGENTS` therefore does
  not list Vibe.

## Discovery during implementation

`Agent::Vibe` (process identification only) turned out to be **required**, not
optional. `TerminalState::set_agent_session_ref_for_session_start` accepts a
full-lifecycle session report only when the pane's running agent is identified
(`process_present`), otherwise it parks the report as a pending replacement and
never persists it. Without an `Agent::Vibe` variant a Vibe pane is never
identified, so the integration would report a session id that Herdr could never
resume. Identity detection ships here; screen state detection does not.
