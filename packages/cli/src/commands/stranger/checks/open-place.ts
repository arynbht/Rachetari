import { isOk } from "../answers.js";
import type { Answer, Visitor } from "../client.js";
import { brokeIn, held, notTried, type Outcome, unproven } from "../outcome.js";

/** Somewhere a database keeps things, and how that database answers about it. */
export interface Place {
  /** `table "orders"`, `bucket "receipts"`. */
  name: string;
  /** What anyone can do when it is open: `read the table "orders"`. */
  open: string;
  /** Whose answer it should be, such as `a Supabase database`. */
  kind: string;
  ask(as?: Visitor): Promise<Answer>;
  refused(answer: Answer): boolean;
  /** How many things it showed; undefined when this database would not answer like that. */
  shown(answer: Answer): number | undefined;
  /** A signed-in account the database itself knows, to tell "empty" from "hidden". */
  insider(): Promise<Visitor | undefined>;
}

export async function tryPlace(place: Place): Promise<Outcome> {
  const answer = await place.ask();
  const shown = isOk(answer) ? place.shown(answer) : undefined;
  if (shown) return brokeIn(`Anyone can ${place.open}.`, answer.repeat);
  if (answer.status === 404) return notTried(`there is no ${place.name}.`);
  if (place.refused(answer))
    return held(`The ${place.name} refused a stranger (${answer.status}).`);
  if (shown === undefined)
    return notTried(
      `${answer.url.host} did not answer like ${place.kind} (${answer.status}).`,
    );
  const as = await place.insider();
  const theirs = as && (await place.ask(as));
  if (theirs && isOk(theirs) && place.shown(theirs))
    return held(
      `The ${place.name} showed account A its rows and a stranger none.`,
    );
  return unproven(
    `The ${place.name} gave a stranger nothing, but it may just be empty. Put something in it as account A and run this again.`,
    answer.repeat,
  );
}
