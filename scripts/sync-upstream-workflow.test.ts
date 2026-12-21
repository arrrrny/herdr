import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const workflow: any = Bun.YAML.parse(
  readFileSync(new URL("../.github/workflows/sync-upstream.yml", import.meta.url), "utf8"),
);
const steps = workflow.jobs.sync.steps;
const stepIf = (name: string): string => steps.find((step: any) => step.name === name)?.if;

describe("sync catch-all issue", () => {
  // The conflict and guardrail paths fail the job on purpose and open their own
  // issue. Without an explicit exclusion the catch-all also fires for them, so
  // every conflicted sync files a second "failed unexpectedly" issue (#64) for a
  // failure that was already reported.
  test("stays silent when the conflict path already opened an issue", () => {
    expect(stepIf("Open failure issue (catch-all)")).toContain(
      "steps.conflict_issue.outcome != 'success'",
    );
  });

  test("stays silent when the marker guardrail already opened an issue", () => {
    expect(stepIf("Open failure issue (catch-all)")).toContain("steps.verify.outcome != 'failure'");
  });

  test("still reports failures no other path claims", () => {
    expect(stepIf("Open failure issue (catch-all)")).toContain("failure()");
  });

  // The two clause assertions above pin the spelling of the condition; this
  // truth table pins its routing. Substring matching cannot express which
  // failures still reach the step — the property that actually went wrong when
  // the condition keyed on `merge_state`, which the merge step sets to
  // `conflicts` for any non-zero exit, not just a real conflict.
  const runsCatchAll = (o: { merge: string; verify: string; conflictIssue: string }): boolean =>
    o.verify !== "failure" && o.conflictIssue !== "success";

  test("fires when the merge never ran (checkout, fetch, push rejection)", () => {
    expect(runsCatchAll({ merge: "", verify: "skipped", conflictIssue: "skipped" })).toBe(true);
  });

  test("fires when the conflict issue step itself failed", () => {
    expect(runsCatchAll({ merge: "conflicts", verify: "skipped", conflictIssue: "failure" })).toBe(
      true,
    );
  });

  test("stays silent when the conflict path already reported", () => {
    expect(runsCatchAll({ merge: "conflicts", verify: "skipped", conflictIssue: "success" })).toBe(
      false,
    );
  });

  test("stays silent when the guardrail already reported", () => {
    expect(runsCatchAll({ merge: "clean", verify: "failure", conflictIssue: "skipped" })).toBe(false);
  });

  test("the conflict path opens its own issue under an id the catch-all can read", () => {
    const conflictStep = steps.find((step: any) => step.name === "Open sync-conflict issue");
    expect(conflictStep.id).toBe("conflict_issue");
    expect(stepIf("Open sync-conflict issue")).toBe("steps.merge.outputs.merge_state == 'conflicts'");
    expect(stepIf("Fail job on conflict")).toBe("steps.merge.outputs.merge_state == 'conflicts'");
  });
});

describe("sync checkout auth", () => {
  // The sync checks out with a PAT so a push can carry workflow-file changes
  // the default token may not. When that PAT is unset or empty the checkout
  // configures no credential and the very first fetch dies with
  // "could not read Username for 'https://github.com'" before any merge runs
  // (#106). The token expression must fall back to the default github.token,
  // which carries contents: write and can read the fork and push sync commits.
  const checkout = steps.find((step: any) => step.name === "Checkout");
  const resolve = steps.find((step: any) => step.name === "Resolve sync token");

  test("falls back to the default token when SYNC_PAT is empty", () => {
    // The resolution step selects the token; an empty SYNC_PAT must resolve to
    // the default github.token rather than configuring no credential (#106).
    expect(resolve).toBeDefined();
    expect(resolve.id).toBe("token");
    expect(resolve.run).toContain("DEFAULT_TOKEN");
    expect(resolve.run).toContain("github.token");
  });

  test("falls back to the default token when SYNC_PAT is present but rejected", () => {
    // An expired or revoked PAT is non-empty, so the old `||` expression picked
    // it and the first fetch died with "could not read Username" (#108). The
    // resolution step must validate the PAT against the API and fall back to
    // github.token on any non-200, not only on empty.
    expect(resolve.run).toContain("api.github.com");
    expect(resolve.run).toContain('if [ "$code" = "200" ]');
    expect(resolve.run).toContain("$GITHUB_OUTPUT");
  });

  test("checks out with the resolved token, before any git auth runs", () => {
    // Checkout must consume the resolution step's output and run after it, so
    // the very first fetch already carries a working credential.
    expect(checkout.with.token).toBe("${{ steps.token.outputs.token }}");
    const names = steps.map((step: any) => step.name);
    expect(names.indexOf("Resolve sync token")).toBeLessThan(names.indexOf("Checkout"));
  });
});

describe("sync push freshness", () => {
  // A scheduled run can sit in the queue for hours. actions/checkout then
  // checks out the run-creation SHA, not the tip that is live when the job
  // finally executes: on 2026-12-20 the run was created at 03:00Z, executed at
  // 17:17Z, and master had advanced at 14:22Z (PR #112). The merge was clean
  // and the guardrail passed, but `git push origin master` was rejected
  // non-fast-forward from the stale tip (arrrrny/herdr#113). The job must
  // build on the live origin/master tip, and must reconcile + retry if master
  // moves again before the push.
  const switchStep = steps.find((step: any) => step.name === "Switch to master");
  const pushStep = steps.find((step: any) => step.name === "Push");

  test("switches to the live origin/master tip, not the run-creation checkout", () => {
    expect(switchStep.run).toContain("git fetch origin master");
    expect(switchStep.run).toContain("git checkout -B master origin/master");
  });

  test("reconciles a master that moved during the run before retrying the push", () => {
    expect(pushStep.run).toContain("git fetch origin master");
    expect(pushStep.run).toContain("git merge-base --is-ancestor origin/master HEAD");
    expect(pushStep.run).toContain("git merge --no-edit origin/master");
  });

  test("aborts the reconcile merge instead of pushing a conflicted tree", () => {
    expect(pushStep.run).toContain("git merge --abort");
  });

  test("never force-pushes over a moved master", () => {
    expect(pushStep.run).not.toContain("--force");
    expect(pushStep.run).not.toContain("push -f");
  });
});

describe("sync push reconcile loop (executable)", () => {
  // The substring assertions above pin the script's spelling, not its
  // behavior: a loop with the right strings in the wrong order or with a
  // broken bound still passes them, and the scratch-repo simulation quoted in
  // the PR body was never committed. These tests extract the real `Push`
  // script from the workflow and run it (as `bash -e`, GitHub's default shell
  // on Linux) against scratch bare origins, so the freshness, reconcile,
  // abort, fast-fail, and attempt-bound properties are pinned by outcome.
  const pushScript: string = steps.find((step: any) => step.name === "Push").run;

  const gitEnv = (pathPrefix?: string): NodeJS.ProcessEnv => ({
    ...process.env,
    ...(pathPrefix ? { PATH: `${pathPrefix}:${process.env.PATH}` } : {}),
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "sync-test",
    GIT_AUTHOR_EMAIL: "sync-test@example.com",
    GIT_COMMITTER_NAME: "sync-test",
    GIT_COMMITTER_EMAIL: "sync-test@example.com",
  });

  const git = (cwd: string, ...args: string[]): string => {
    const result = spawnSync("git", args, { cwd, encoding: "utf8", env: gitEnv() });
    if (result.status !== 0) {
      throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
    }
    return result.stdout.trim();
  };

  const isAncestor = (cwd: string, ancestor: string, descendant: string): boolean =>
    spawnSync("git", ["merge-base", "--is-ancestor", ancestor, descendant], {
      cwd,
      env: gitEnv(),
    }).status === 0;

  const scratchDirs: string[] = [];
  afterEach(() => {
    while (scratchDirs.length > 0) {
      rmSync(scratchDirs.pop()!, { recursive: true, force: true });
    }
  });

  const setup = () => {
    const root = mkdtempSync(join(tmpdir(), "sync-push-"));
    scratchDirs.push(root);
    const origin = join(root, "origin.git");
    const work = join(root, "work");
    git(root, "init", "--bare", "-b", "master", origin);
    git(root, "clone", origin, work);
    writeFileSync(join(work, "base.txt"), "base\n");
    git(work, "add", "-A");
    git(work, "commit", "-m", "base");
    git(work, "push", "origin", "master");
    return { root, origin, work };
  };

  const commit = (work: string, file: string, content: string, message: string) => {
    writeFileSync(join(work, file), content);
    git(work, "add", "-A");
    git(work, "commit", "-m", message);
  };

  const runPush = (work: string, pathPrefix?: string) => {
    const script = join(work, "..", "push.sh");
    writeFileSync(script, pushScript);
    const result = spawnSync("bash", ["-e", script], {
      cwd: work,
      encoding: "utf8",
      env: gitEnv(pathPrefix),
    });
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  };

  test("pushes straight through when master has not moved", () => {
    const { origin, work } = setup();
    commit(work, "change.txt", "change\n", "sync work");
    const local = git(work, "rev-parse", "HEAD");

    const run = runPush(work);
    expect(run.status).toBe(0);
    expect(run.output).not.toContain("integrating origin/master");
    expect(git(origin, "rev-parse", "master")).toBe(local);
  });

  test("reconciles a master that moved during the run and retries the push", () => {
    const { root, origin, work } = setup();
    const other = join(root, "other");
    git(root, "clone", origin, other);
    commit(other, "other.txt", "other\n", "concurrent merge");
    git(other, "push", "origin", "master");
    const movedTip = git(origin, "rev-parse", "master");

    commit(work, "change.txt", "change\n", "sync work");
    const local = git(work, "rev-parse", "HEAD");

    const run = runPush(work);
    expect(run.status).toBe(0);
    expect(run.output).toContain("integrating origin/master (attempt 1)");
    // The retry integrated the moved tip and kept the sync work: no rewrite.
    expect(isAncestor(origin, movedTip, "master")).toBe(true);
    expect(isAncestor(origin, local, "master")).toBe(true);
  });

  test("a failing abort does not skip the diagnosis and the worktree ends clean", () => {
    const { root, origin, work } = setup();
    const other = join(root, "other");
    git(root, "clone", origin, other);
    commit(other, "shared.txt", "theirs\n", "concurrent conflicting merge");
    git(other, "push", "origin", "master");

    commit(work, "shared.txt", "ours\n", "sync work");
    const local = git(work, "rev-parse", "HEAD");

    // Force `git merge --abort` to fail, as it can under `bash -e` when an
    // untracked file blocks the abort: the step must still print its
    // manual-resolution diagnosis, and `git reset --merge` must clean up.
    const realGit = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
    const bin = join(root, "bin");
    mkdirSync(bin);
    writeFileSync(
      join(bin, "git"),
      `#!/bin/bash\nif [ "$1" = "merge" ] && [ "$2" = "--abort" ]; then exit 1; fi\nexec "${realGit}" "$@"\n`,
    );
    chmodSync(join(bin, "git"), 0o755);

    const run = runPush(work, bin);
    expect(run.status).toBe(1);
    expect(run.output).toContain("manual resolution required");
    expect(git(work, "status", "--porcelain")).toBe("");
    expect(git(work, "rev-parse", "HEAD")).toBe(local);
  });

  test("fails fast without merging when the rejection is not a staleness race", () => {
    const { origin, work } = setup();
    const hook = join(origin, "hooks", "pre-receive");
    writeFileSync(hook, "#!/bin/sh\necho 'rejected: token cannot push' >&2\nexit 1\n");
    chmodSync(hook, 0o755);

    commit(work, "change.txt", "change\n", "sync work");

    const run = runPush(work);
    expect(run.status).toBe(1);
    expect(run.output).toContain("not a staleness race");
    expect(run.output).not.toContain("integrating origin/master");
  });

  test("stops after 3 reconcile attempts when the push keeps being rejected", () => {
    const { origin, work } = setup();
    // Reject every push and move master forward, so each reconcile attempt
    // sees a new tip and the loop can only end on its bound.
    const hook = join(origin, "hooks", "pre-receive");
    writeFileSync(
      hook,
      [
        "#!/bin/sh",
        `cd "${origin}"`,
        "unset GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_QUARANTINE_PATH",
        "tree=$(git rev-parse refs/heads/master^{tree})",
        'next=$(git commit-tree "$tree" -p refs/heads/master -m "moved by a rejected push")',
        'git update-ref refs/heads/master "$next"',
        "exit 1",
      ].join("\n") + "\n",
    );
    chmodSync(hook, 0o755);

    commit(work, "change.txt", "change\n", "sync work");

    const run = runPush(work);
    expect(run.status).toBe(1);
    expect(run.output).toContain("kept being rejected after 3 reconcile attempts");
    expect(run.output.match(/integrating origin\/master/g)?.length).toBe(3);
  });
});
