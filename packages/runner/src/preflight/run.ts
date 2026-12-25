import {
  checkCard,
  checkCleanCheckout,
  checkDrive,
  checkReviewBudget,
  checkSlots,
} from "./checks.js";
import { checkInstalled } from "./installed.js";
import type {
  CheckResult,
  PreflightDeps,
  PreflightInput,
  PreflightReport,
} from "./types.js";

/**
 * Runs every check, in order, and returns all results (it does not stop at the
 * first failure). If the drive is down, the checks that need the repo are skipped
 * with a fail each so the report still has one line per check.
 */
export async function runPreflight(
  deps: PreflightDeps,
  input: PreflightInput,
): Promise<PreflightReport> {
  const results: CheckResult[] = [];
  const drive = await checkDrive(deps, input.repoPath);
  results.push(drive);
  if (drive.status === "fail") {
    for (const id of ["clean-checkout", "card", "review-budget"])
      results.push({
        id,
        status: "fail",
        reason: "skipped: repo not reachable",
      });
  } else {
    results.push(await checkCleanCheckout(deps, input.repoPath));
    const installed = await checkInstalled(deps, input.repoPath);
    if (installed) results.push(installed);
    results.push(
      await checkReviewBudget(deps, input.rachetariJsonPath, input.usage),
    );
    results.push(
      await checkCard(
        deps,
        input.rachetariJsonPath,
        input.cardText,
        input.validator,
      ),
    );
  }
  results.push(await checkSlots(deps, input.usage, input.machineJsonPath));
  return { ok: results.every((r) => r.status !== "fail"), results };
}
