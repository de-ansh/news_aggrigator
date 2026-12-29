// A tab can play one reader audio source at a time. No storage, cookies or cross-tab media control.
export type ReaderAudioOwner = 'episode' | 'speech';
export const AUDIO_FOCUS_EVENT = 'reader:audio-focus';
export const PRIVATE_CLEARED_EVENT = 'reader:private-cleared';
let activeOwner: ReaderAudioOwner | null = null;

export function claimAudioFocus(owner: ReaderAudioOwner) {
  activeOwner = owner;
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(AUDIO_FOCUS_EVENT, { detail: owner }));
}
export const mayClearAudioSession = (owner: ReaderAudioOwner) => activeOwner === null || activeOwner === owner;
export const ownsAudioFocus = (owner: ReaderAudioOwner) => activeOwner === owner;
export function releaseAudioFocus(owner: ReaderAudioOwner) {
  if (activeOwner !== owner) return false;
  activeOwner = null;
  return true;
}
export function onAudioFocus(owner: ReaderAudioOwner, onOther: () => void) {
  const handler = (event: Event) => {
    if ((event as CustomEvent<ReaderAudioOwner>).detail !== owner) onOther();
  };
  window.addEventListener(AUDIO_FOCUS_EVENT, handler);
  return () => window.removeEventListener(AUDIO_FOCUS_EVENT, handler);
}
