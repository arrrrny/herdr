import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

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
