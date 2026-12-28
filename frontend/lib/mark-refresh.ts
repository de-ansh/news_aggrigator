// A stale read must not replace a newer local mutation, or data from the previous article/book.
export type RefreshTicket = { version: number; sequence: number };
export class MarkRefreshGate {
  private version = 0;
  private sequence = 0;
  private pending = 0;
  private active = true;

  beginRefresh(): RefreshTicket | null {
    if (!this.active || this.pending) return null;
    return { version: this.version, sequence: ++this.sequence };
  }
  accepts(ticket: RefreshTicket): boolean {
    return this.active && this.pending === 0 && ticket.version === this.version && ticket.sequence === this.sequence;
  }
  beginMutation(): (() => void) | null {
    if (!this.active) return null;
    this.pending++;
    this.version++;
    let ended = false;
    return () => { if (!ended) { ended = true; this.pending--; this.version++; } };
  }
  dispose(): void { this.active = false; }
}
