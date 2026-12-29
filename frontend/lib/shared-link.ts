/** The web address in what another app shared (its url, or a link inside its text), or null. */
export function sharedLink(shared: { url?: string | null; text?: string | null; title?: string | null }): string | null {
  for (const v of [shared.url, shared.text, shared.title]) {
    const m = v?.match(/https?:\/\/[^\s<>"']+/);
    if (m) return m[0].replace(/[.,;:!?)\]]+$/, ''); // a sentence's closing punctuation isn't part of the link
  }
  return null;
}
