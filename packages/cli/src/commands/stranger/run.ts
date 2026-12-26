import {
  ordinaryUserOnAdmin,
  otherPeoplesRecords,
  withoutSigningIn,
} from "./checks/access.js";
import { cachedAnswers, extraFields } from "./checks/answers-to-me.js";
import type { Check } from "./checks/check.js";
import { forgedChange, readFromOtherSite } from "./checks/cross-site.js";
import { openStorage, openTables } from "./checks/database.js";
import { debugPages, errorPages } from "./checks/debug.js";
import { keyboardChecks } from "./checks/keyboard.js";
import { openFiles } from "./checks/open-files.js";
import { fakePayment, repeatedPayment } from "./checks/payment.js";
import {
  manyCodes,
  manyMessages,
  manyPasswords,
  manySignUps,
  spendMoney,
} from "./checks/rate.js";
import { browserSecrets, sourceMaps } from "./checks/served-scripts.js";
import { signedOutSession, signInCookie } from "./checks/sign-in.js";
import { headers, transport } from "./checks/transport.js";
import { type Context, type ContextInput, createContext } from "./context.js";
import { type Finding, notTried, settle } from "./outcome.js";

/**
 * In this order on purpose: signing out ends account A's session, which sending an invite
 * needs, and the bursts at the end can lock the sign-in for a while.
 */
export const checksFor = (project: string): Check[] => [
  otherPeoplesRecords,
  withoutSigningIn,
  ordinaryUserOnAdmin,
  fakePayment,
  repeatedPayment,
  openTables,
  openStorage,
  openFiles,
  browserSecrets,
  sourceMaps,
  debugPages,
  errorPages,
  extraFields,
  cachedAnswers,
  forgedChange,
  readFromOtherSite,
  signInCookie,
  transport,
  headers,
  ...keyboardChecks(project),
  spendMoney,
  manyMessages,
  signedOutSession,
  manySignUps,
  manyCodes,
  manyPasswords,
];

async function runCheck(check: Check, ctx: Context): Promise<Finding> {
  try {
    return settle(check.id, check.title, await check.run(ctx));
  } catch (e) {
    const why = (e as Error).message.split("\n")[0];
    return settle(check.id, check.title, [
      notTried(`this check itself failed: ${why}`),
    ]);
  }
}

/** Every check, one after another. One that fails is said and the rest go on. */
export async function runChecks(
  project: string,
  input: ContextInput,
  onStart: (title: string) => void,
): Promise<Finding[]> {
  const ctx = await createContext(input);
  const findings: Finding[] = [];
  for (const check of checksFor(project)) {
    onStart(check.title);
    findings.push(await runCheck(check, ctx));
  }
  return findings;
}
