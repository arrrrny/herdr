# Feature Specification: Upstream sync push freshness

**Feature Branch**: `feat/issue-113`

**Created**: 2026-12-21

**Status**: Draft

**Input**: Pool brief for https://github.com/arrrrny/herdr/issues/113 — the daily upstream sync failed on 2026-12-20 (run 50573479115) because the job pushed from the run-creation checkout SHA after master had advanced.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The daily sync lands on the current master tip (Priority: P1)

The maintainer relies on the scheduled upstream sync to keep the fork current.
A scheduled run may wait hours in the queue; when it finally executes, master
can have advanced by other merges. The sync must build its merge on the tip that
is live at execution time so its push is a fast-forward, instead of failing
non-fast-forward after an otherwise clean merge.

**Why this priority**: The sync is the only path that carries upstream changes
into the fork. A run that merges cleanly and then loses the push does no work
and hides upstream drift behind a red workflow.

**Independent Test**: Point the sync job's checkout at an older master commit,
advance the remote master, and run the job: the job fetches the live tip,
merges, and pushes successfully.

**Acceptance Scenarios**:

1. **Given** a scheduled run whose checkout is pinned to an older master commit,
   **When** the job executes after master advanced, **Then** it switches to the
   live origin/master tip before merging upstream.
2. **Given** master advances again between the job's fetch and its push,
   **When** the push is rejected, **Then** the job integrates the new tip,
   retries the push, and succeeds without rewriting history.
3. **Given** master advances with changes that conflict with the sync's work,
   **When** the reconcile merge conflicts, **Then** the job aborts the merge,
   leaves the worktree clean, and fails with an error naming manual resolution.

### Edge Cases

- Upstream has nothing new (already contained in master): the merge is a no-op
  and the push is a no-op success.
- The push is rejected for a reason other than a moved master (for example a
  token that cannot push workflow files): the job must not loop; it fails with
  the push error after detecting that master did not move.
- `SYNC_PAT` is expired or revoked: the existing fallback to the default token
  stays in force; the sync still pushes non-workflow changes.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The sync job MUST operate on the origin/master tip that is live
  when the job executes, not on the run-creation checkout SHA.
- **FR-002**: When a push is rejected because master moved, the job MUST fetch
  the new tip, merge it into the sync work, and retry the push.
- **FR-003**: The job MUST NEVER force-push over master.
- **FR-004**: A reconcile merge that conflicts MUST be aborted, MUST leave the
  worktree clean, and MUST fail the job with a manual-resolution error.
- **FR-005**: A push rejection that is not caused by a moved master MUST fail
  the job without retrying.
- **FR-006**: The job MUST keep using the existing token resolution: a valid
  `SYNC_PAT` when present, otherwise the default token.

### Key Entities

- **Sync job**: the scheduled workflow run that merges upstream into master.
- **Run-creation SHA**: the master commit frozen when the run was queued.
- **Live tip**: `origin/master` fetched at execution time.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A run whose checkout is at an older master commit completes green
  and pushes the merged result.
- **SC-002**: Zero force-pushes to master across all runs.
- **SC-003**: A conflicting concurrent merge ends the run red with an aborted,
  clean worktree, and no partial push.
- **SC-004**: The existing workflow test suite passes with new cases covering
  the freshness, retry, abort, and no-force properties.

## Assumptions

- Only the fork's own `master` moves during a run; upstream is merged, never
  pushed to.
- The default token can push the merge when it carries no workflow-file changes;
  an expired `SYNC_PAT` is an operator action, not a code path.
- Queue delays of many hours are normal for scheduled runs.
