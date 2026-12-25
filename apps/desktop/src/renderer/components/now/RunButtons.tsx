import { useState } from "react";

import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/errors";

/** Stops the run this window started; asks once first, since a card starts over. */
export function StopRun({ repoPath }: { repoPath: string }) {
  const [asking, setAsking] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const stop = async () => {
    setStopping(true);
    try {
      const r = await window.rachetari.run.stop(repoPath);
      setProblem(r.ok ? null : r.reason);
    } catch (err) {
      setProblem(errorMessage(err));
    }
    setStopping(false);
    setAsking(false);
  };
  if (!asking)
    return (
      <div className="space-y-1.5 pt-1">
        <Button size="sm" variant="secondary" onClick={() => setAsking(true)}>
          Stop the run
        </Button>
        {problem && <p role="alert">Not stopped: {problem}.</p>}
      </div>
    );
  return (
    <div className="space-y-2 pt-1">
      <p className="text-foreground">
        Stop it now? The card it&apos;s on starts over when you resume.
      </p>
      <div className="flex gap-2">
        <Button
          size="sm"
          autoFocus
          disabled={stopping}
          onClick={() => void stop()}
        >
          {stopping ? "Stopping…" : "Stop it"}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={stopping}
          onClick={() => setAsking(false)}
        >
          Keep going
        </Button>
      </div>
    </div>
  );
}
