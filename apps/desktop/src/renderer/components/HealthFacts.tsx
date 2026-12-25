import { useNowState } from "@/lib/use-repo-state";

/** What else says how the repo is doing: its skills and its last night. */
export function HealthFacts({ repoPath }: { repoPath: string }) {
  const { state } = useNowState(repoPath);
  if (!state?.ready) return null;
  const { skills, lastNight } = state.health;
  return (
    <section aria-labelledby="health-facts" className="space-y-2">
      <h3 id="health-facts" className="text-[17px] font-semibold">
        Skills and last night
      </h3>
      <div className="space-y-1 text-sm text-muted-foreground">
        <p>
          {skills.count} {skills.count === 1 ? "skill" : "skills"} in the index.
          On live cards:{" "}
          {skills.onLiveCards.length > 0
            ? skills.onLiveCards.join(", ")
            : "none"}
          .
        </p>
        <p>
          {lastNight
            ? `${lastNight.date}: ${lastNight.merged} merged, ${lastNight.held} held${lastNight.blocked > 0 ? `, ${lastNight.blocked} blocked` : ""}.`
            : "No night report yet."}
        </p>
      </div>
    </section>
  );
}
