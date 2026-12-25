import { useEffect, useState } from "react";

import type { TaskItem } from "../../shared/ipc";

/** The first paragraph of a card's "Why", read when the card is brought up. */
export function useTaskWhy(repoPath: string, task: TaskItem | null): string {
  const key = task?.key ?? null;
  const stamp = task?.updated ?? null;
  const [why, setWhy] = useState("");
  useEffect(() => {
    let live = true;
    setWhy("");
    if (key !== null)
      window.rachetari.tasks.detail(repoPath, key).then(
        (d) => live && setWhy(d.card?.why.trim().split(/\n\s*\n/)[0] ?? ""),
        // The card still shows; only its paragraph is missing.
        () => undefined,
      );
    return () => {
      live = false;
    };
  }, [repoPath, key, stamp]);
  return why;
}
