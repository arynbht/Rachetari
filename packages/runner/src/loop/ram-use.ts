const SAMPLE_MS = 5_000;

/**
 * The free RAM one card takes: how far it falls below where it was with no card going,
 * shared equally between the cards going. `report` gets each card's share as it is read;
 * the caller keeps the most.
 */
export function createRamUse(
  freeGb: () => number,
  report: (shareGb: number) => void,
) {
  let going = 0;
  let idle = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  const sample = () => report(Math.max(0, (idle - freeGb()) / going));
  return {
    cardStarted(): void {
      if (going === 0) {
        idle = freeGb();
        timer = setInterval(sample, SAMPLE_MS);
        timer.unref?.();
      }
      going += 1;
    },
    cardEnded(): void {
      sample();
      going -= 1;
      if (going === 0) clearInterval(timer);
    },
  };
}
