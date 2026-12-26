export const FINISHED_AT = 0.98;

/** Newest write wins: a save from a device with older state must not move progress backwards. */
export function isNewer(stored: Date | null, incoming: Date): boolean {
  return stored === null || incoming.getTime() > stored.getTime();
}

export function isFinished(percent: number, finished?: boolean): boolean {
  return finished === true || percent >= FINISHED_AT;
}
