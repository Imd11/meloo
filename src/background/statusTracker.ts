import type { PlatformSyncStatus } from '@/shared/types';

export type StatusListener = (platformId: string, status: PlatformSyncStatus) => void;

export class StatusTracker {
  private readonly statuses = new Map<string, PlatformSyncStatus>();
  private readonly listeners: StatusListener[] = [];

  init(platformIds: readonly string[]): void {
    this.statuses.clear();
    for (const id of platformIds) {
      this.statuses.set(id, { state: 'pending' });
    }
  }

  update(platformId: string, status: PlatformSyncStatus): void {
    this.statuses.set(platformId, status);
    for (const listener of this.listeners) {
      listener(platformId, status);
    }
  }

  get(platformId: string): PlatformSyncStatus | undefined {
    return this.statuses.get(platformId);
  }

  getAll(): ReadonlyMap<string, PlatformSyncStatus> {
    return this.statuses;
  }

  onUpdate(listener: StatusListener): () => void {
    this.listeners.push(listener);
    return () => {
      const idx = this.listeners.indexOf(listener);
      if (idx >= 0) this.listeners.splice(idx, 1);
    };
  }

  isComplete(): boolean {
    return Array.from(this.statuses.values()).every(
      (s) => s.state === 'success' || s.state === 'failed' || s.state === 'skipped'
    );
  }
}
