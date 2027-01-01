// A bounded, fair queue for background maintenance, not a lock around user requests.
// Coalesce repeated ticks for the same job while queued or running.
export type MaintenanceKind = 'feed' | 'extract' | 'language' | 'explain' | 'details';
export class MaintenanceQueue {
  private active = false;
  private scheduled = new Set<MaintenanceKind>();
  private pending: Array<() => void> = [];

  tryAcquire(): (() => void) | undefined {
    if (this.active || this.pending.length) return undefined;
    this.active = true;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.pending.shift();
      if (next) next();
      else this.active = false;
    };
  }

  schedule(kind: MaintenanceKind, task: () => Promise<void>): Promise<boolean> {
    if (this.scheduled.has(kind)) return Promise.resolve(false);
    this.scheduled.add(kind);
    return new Promise<boolean>((resolve,reject) => {
      const run = () => {
        this.active = true;
        const finish = () => {
          this.scheduled.delete(kind);
          const next = this.pending.shift();
          if (next) next();
          else this.active = false;
        };
        void Promise.resolve().then(task).then(
          () => { finish(); resolve(true); },
          (error) => { finish(); reject(error); },
        );
      };
      if (this.active) this.pending.push(run);
      else run();
    });
  }
}
export const maintenance = new MaintenanceQueue();
