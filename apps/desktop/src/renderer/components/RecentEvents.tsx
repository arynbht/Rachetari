import { Card } from "@/components/ui/card";
import { when } from "@/lib/time";
import { useNowState } from "@/lib/use-repo-state";

/** The latest commits on the live cards, newest first; each opens its card. */
export function RecentEvents({
  repoPath,
  onOpenTask,
}: {
  repoPath: string;
  onOpenTask: (id: string) => void;
}) {
  const { state } = useNowState(repoPath);
  const recent = state?.recent ?? [];
  return (
    <section aria-labelledby="history-recent" className="space-y-2">
      <h3 id="history-recent" className="text-[17px] font-semibold">
        Recent
      </h3>
      {recent.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing has happened on these cards yet.
        </p>
      ) : (
        <Card className="overflow-hidden border-0">
          <ol className="max-h-96 divide-y divide-background overflow-y-auto">
            {recent.map((e) => (
              <li key={e.sha}>
                <button
                  type="button"
                  onClick={() => e.cardId && onOpenTask(e.cardId)}
                  disabled={!e.cardId}
                  className="flex w-full items-start gap-3 px-3.5 py-2 text-left text-[13px] hover:bg-accent focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:hover:bg-transparent"
                >
                  <span className="w-32 shrink-0 text-muted-foreground">
                    {when(e.at)}
                  </span>
                  <span className="w-16 shrink-0 font-mono text-run">
                    {e.cardId ?? ""}
                  </span>
                  <span className="min-w-0 flex-1 break-words">
                    {e.subject}
                    <span className="ml-1 text-muted-foreground">
                      ({e.author})
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </section>
  );
}
