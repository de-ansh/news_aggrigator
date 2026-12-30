import type { Mute, MuteDuration } from './api';

export const MUTE_DURATIONS: ReadonlyArray<readonly [MuteDuration, string]> = [
  ['day', '24 hours'], ['week', '7 days'], ['forever', 'Until I unmute'],
];
export type MuteStatus = 'active' | 'paused' | 'expired';
/** Missing dates/paused fields are tolerated during rolling upgrades from older clients. */
export function muteStatus(rule: Pick<Mute, 'paused' | 'expiresAt'>, now: number): MuteStatus {
  if (rule.expiresAt && Date.parse(rule.expiresAt) <= now) return 'expired';
  return rule.paused ? 'paused' : 'active';
}
export function muteLabel(rule: Mute, sources: ReadonlyArray<{id:number;title:string}>): string {
  return rule.kind === 'source' ? sources.find(s=>String(s.id)===rule.value)?.title ?? `Source #${rule.value} (unavailable)` : rule.value;
}
