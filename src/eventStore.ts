import { Event, Snapshot, Branch } from './types';

export class EventStore {
  private events: Map<string, Event[]> = new Map();
  private snapshots: Map<string, Snapshot[]> = new Map();
  private branches: Map<string, Branch> = new Map();
  private globalEventLog: Event[] = [];

  private snapshotInterval: number = 10;

  setSnapshotInterval(interval: number): void {
    this.snapshotInterval = interval;
  }

  appendEvents(aggregateId: string, events: Event[], expectedVersion?: number): void {
    const aggregateEvents = this.events.get(aggregateId) || [];
    
    if (expectedVersion !== undefined) {
      const currentVersion = aggregateEvents.length;
      if (currentVersion !== expectedVersion) {
        throw new Error(
          `Concurrency conflict: expected version ${expectedVersion}, got ${currentVersion}`
        );
      }
    }

    for (const event of events) {
      aggregateEvents.push(event);
      this.globalEventLog.push(event);
    }

    this.events.set(aggregateId, aggregateEvents);

    const lastEvent = events[events.length - 1];
    if (lastEvent && lastEvent.version % this.snapshotInterval === 0) {
      this.createSnapshot(aggregateId, lastEvent);
    }
  }

  private createSnapshot(aggregateId: string, upToEvent: Event): Snapshot | null {
    const snapshotList = this.snapshots.get(aggregateId) || [];
    const existing = snapshotList.find(s => s.version === upToEvent.version);
    if (existing) return existing;
    return null;
  }

  saveSnapshot(aggregateId: string, snapshot: Snapshot): void {
    const snapshotList = this.snapshots.get(aggregateId) || [];
    const existingIndex = snapshotList.findIndex(s => s.version === snapshot.version);
    if (existingIndex >= 0) {
      snapshotList[existingIndex] = snapshot;
    } else {
      snapshotList.push(snapshot);
      snapshotList.sort((a, b) => a.version - b.version);
    }
    this.snapshots.set(aggregateId, snapshotList);
  }

  getEvents(aggregateId: string, fromVersion: number = 0, toVersion?: number): Event[] {
    const aggregateEvents = this.events.get(aggregateId) || [];
    if (toVersion === undefined) {
      return aggregateEvents.slice(fromVersion);
    }
    return aggregateEvents.slice(fromVersion, toVersion);
  }

  getLatestSnapshot(aggregateId: string, upToVersion?: number): Snapshot | null {
    const snapshotList = this.snapshots.get(aggregateId) || [];
    if (snapshotList.length === 0) return null;

    if (upToVersion === undefined) {
      return snapshotList[snapshotList.length - 1];
    }

    let result: Snapshot | null = null;
    for (const snapshot of snapshotList) {
      if (snapshot.version <= upToVersion) {
        result = snapshot;
      } else {
        break;
      }
    }
    return result;
  }

  getSnapshots(aggregateId: string): Snapshot[] {
    return this.snapshots.get(aggregateId) || [];
  }

  getCurrentVersion(aggregateId: string): number {
    return (this.events.get(aggregateId) || []).length;
  }

  getAllEvents(): Event[] {
    return [...this.globalEventLog];
  }

  getEventCount(aggregateId: string): number {
    return (this.events.get(aggregateId) || []).length;
  }

  getEventById(eventId: string): Event | undefined {
    return this.globalEventLog.find(e => e.id === eventId);
  }

  createBranch(branchId: string, name: string, parentBranchId: string | null, baseEventIndex: number): Branch {
    const branch: Branch = {
      id: branchId,
      name,
      parentBranchId,
      baseEventIndex,
      events: [],
      createdAt: Date.now(),
    };
    this.branches.set(branchId, branch);
    return branch;
  }

  getBranch(branchId: string): Branch | undefined {
    return this.branches.get(branchId);
  }

  appendToBranch(branchId: string, events: Event[]): void {
    const branch = this.branches.get(branchId);
    if (!branch) {
      throw new Error(`Branch not found: ${branchId}`);
    }
    branch.events.push(...events);
  }

  getBranchEvents(branchId: string): Event[] {
    const branch = this.branches.get(branchId);
    if (!branch) return [];
    return branch.events;
  }

  listBranches(): Branch[] {
    return Array.from(this.branches.values());
  }

  clear(): void {
    this.events.clear();
    this.snapshots.clear();
    this.branches.clear();
    this.globalEventLog = [];
  }
}
