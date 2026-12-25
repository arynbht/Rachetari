import { useEffect, useState } from "react";

import { errorMessage } from "./errors";
import type { NowState, TasksState } from "../../shared/ipc";

interface Source<T> {
  get(repoPath: string): Promise<T>;
  onUpdate(callback: (state: T) => void): () => void;
}

/** A repo's state as main last read it, kept current by its pushes. */
function useRepoState<T extends { repoPath: string }>(
  repoPath: string,
  source: () => Source<T>,
): { state: T | null; error: string | null } {
  const [state, setState] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const { get, onUpdate } = source();
    const off = onUpdate((next) => {
      if (active && next.repoPath === repoPath) setState(next);
    });
    get(repoPath).then(
      // A push that landed first is newer: it stays.
      (first) =>
        active &&
        setState((current) =>
          current?.repoPath === repoPath ? current : first,
        ),
      (err: unknown) => active && setError(errorMessage(err)),
    );
    return () => {
      active = false;
      off();
    };
  }, [repoPath, source]);
  return { state, error };
}

const nowSource = () => window.rachetari.now;
const tasksSource = () => window.rachetari.tasks;

export const useNowState = (repoPath: string) =>
  useRepoState<NowState>(repoPath, nowSource);
export const useTasksState = (repoPath: string) =>
  useRepoState<TasksState>(repoPath, tasksSource);
