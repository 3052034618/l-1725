import { Event, WhatIfResult, AggregateDefinition, Snapshot } from './types';
import { EventStore } from './eventStore';
import { Aggregate } from './aggregate';
import { EventBus } from './eventBus';
import { SideEffectManager } from './sideEffects';

export class WhatIfEngine<TState extends Record<string, any>> {
  private eventStore: EventStore;
  private eventBus: EventBus;
  private sideEffectManager: SideEffectManager;
  private definition: AggregateDefinition<TState>;
  private aggregateId: string;

  constructor(
    eventStore: EventStore,
    eventBus: EventBus,
    sideEffectManager: SideEffectManager,
    definition: AggregateDefinition<TState>,
    aggregateId: string
  ) {
    this.eventStore = eventStore;
    this.eventBus = eventBus;
    this.sideEffectManager = sideEffectManager;
    this.definition = definition;
    this.aggregateId = aggregateId;
  }

  createBranch(branchName: string, baseVersion: number): string {
    const branchId = `branch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    this.eventStore.createBranch(branchId, branchName, null, baseVersion);
    return branchId;
  }

  addHypotheticalEvent(
    branchId: string,
    eventType: string,
    payload: Record<string, any>,
    metadata: Record<string, any> = {}
  ): Event {
    const branch = this.eventStore.getBranch(branchId);
    if (!branch) {
      throw new Error(`Branch not found: ${branchId}`);
    }

    const branchEvents = this.eventStore.getBranchEvents(branchId);
    const nextVersion = branch.baseEventIndex + branchEvents.length + 1;

    const event: Event = {
      id: `${branchId}-${eventType}-${nextVersion}`,
      type: eventType,
      aggregateId: this.aggregateId,
      aggregateType: this.definition.type,
      version: nextVersion,
      timestamp: Date.now(),
      payload: { ...payload },
      metadata: {
        ...metadata,
        branchId,
        hypothetical: true,
      },
    };

    this.eventStore.appendToBranch(branchId, [event]);
    return event;
  }

  runWhatIf(
    branchId: string,
    options: {
      useSnapshots?: boolean;
      publishEvents?: boolean;
    } = {}
  ): WhatIfResult<TState> {
    const { useSnapshots = true, publishEvents = false } = options;

    const branch = this.eventStore.getBranch(branchId);
    if (!branch) {
      throw new Error(`Branch not found: ${branchId}`);
    }

    const originalMode = this.eventBus.getMode();
    this.eventBus.setMode('whatif');
    this.sideEffectManager.setMode('whatif');

    try {
      let snapshot: Snapshot | null = null;
      let startVersion = 0;

      if (useSnapshots) {
        snapshot = this.eventStore.getLatestSnapshot(this.aggregateId, branch.baseEventIndex);
        if (snapshot) {
          startVersion = snapshot.version;
        }
      }

      const mainlineEvents = this.eventStore.getEvents(
        this.aggregateId,
        startVersion,
        branch.baseEventIndex
      );

      const branchEvents = this.eventStore.getBranchEvents(branchId);

      const allEvents = [...mainlineEvents, ...branchEvents];

      const aggregate = new Aggregate<TState>(this.aggregateId, this.definition);
      aggregate.setExecutionMode('whatif');

      if (snapshot) {
        aggregate.loadFromSnapshot(snapshot);
      }

      const appliedEvents: Event[] = [];
      for (const event of allEvents) {
        aggregate.apply(event);
        appliedEvents.push(event);

        if (publishEvents) {
          this.eventBus.publish(event);
        }
      }

      return {
        state: aggregate.getState() as TState,
        eventsApplied: appliedEvents,
        fromSnapshot: snapshot,
        finalVersion: aggregate.getVersion(),
        branchId,
        baseEventIndex: branch.baseEventIndex,
        hypotheticalEvents: branchEvents,
      };
    } finally {
      this.eventBus.setMode(originalMode);
      this.sideEffectManager.setMode(originalMode);
    }
  }

  compareWithMainline(branchId: string): {
    mainlineState: TState;
    branchState: TState;
    differences: string[];
  } {
    const branch = this.eventStore.getBranch(branchId);
    if (!branch) {
      throw new Error(`Branch not found: ${branchId}`);
    }

    const mainlineVersion = branch.baseEventIndex + this.eventStore.getBranchEvents(branchId).length;
    const actualMainlineVersion = Math.min(
      mainlineVersion,
      this.eventStore.getCurrentVersion(this.aggregateId)
    );

    const mainlineResult = this.replayMainline(actualMainlineVersion);
    const whatIfResult = this.runWhatIf(branchId);

    const differences = this.compareStates(
      mainlineResult.state as Record<string, any>,
      whatIfResult.state as Record<string, any>
    );

    return {
      mainlineState: mainlineResult.state,
      branchState: whatIfResult.state,
      differences,
    };
  }

  private replayMainline(targetVersion: number): { state: TState; finalVersion: number } {
    const snapshot = this.eventStore.getLatestSnapshot(this.aggregateId, targetVersion);
    const startVersion = snapshot ? snapshot.version : 0;
    const events = this.eventStore.getEvents(this.aggregateId, startVersion, targetVersion);

    const aggregate = new Aggregate<TState>(this.aggregateId, this.definition);
    if (snapshot) {
      aggregate.loadFromSnapshot(snapshot);
    }
    aggregate.applyEvents(events);

    return {
      state: aggregate.getState() as TState,
      finalVersion: aggregate.getVersion(),
    };
  }

  private compareStates(
    stateA: Record<string, any>,
    stateB: Record<string, any>,
    path: string = ''
  ): string[] {
    const differences: string[] = [];
    const allKeys = new Set([...Object.keys(stateA), ...Object.keys(stateB)]);

    for (const key of allKeys) {
      const fullPath = path ? `${path}.${key}` : key;
      const valA = stateA[key];
      const valB = stateB[key];

      if (typeof valA === 'object' && valA !== null && typeof valB === 'object' && valB !== null) {
        if (Array.isArray(valA) && Array.isArray(valB)) {
          if (JSON.stringify(valA) !== JSON.stringify(valB)) {
            differences.push(`${fullPath}: arrays differ - [${valA}] vs [${valB}]`);
          }
        } else if (!Array.isArray(valA) && !Array.isArray(valB)) {
          differences.push(...this.compareStates(valA, valB, fullPath));
        } else {
          differences.push(`${fullPath}: type mismatch - array vs object`);
        }
      } else if (valA !== valB) {
        differences.push(`${fullPath}: ${valA} → ${valB}`);
      }
    }

    return differences;
  }

  listBranches(): { id: string; name: string; baseEventIndex: number; eventCount: number }[] {
    return this.eventStore.listBranches().map(b => ({
      id: b.id,
      name: b.name,
      baseEventIndex: b.baseEventIndex,
      eventCount: b.events.length,
    }));
  }

  getBranchEvents(branchId: string): Event[] {
    return this.eventStore.getBranchEvents(branchId);
  }

  mergeBranchToMainline(branchId: string): Event[] {
    const branch = this.eventStore.getBranch(branchId);
    if (!branch) {
      throw new Error(`Branch not found: ${branchId}`);
    }

    const mainlineVersion = this.eventStore.getCurrentVersion(this.aggregateId);
    if (branch.baseEventIndex !== mainlineVersion) {
      throw new Error(
        `Cannot merge: branch base (${branch.baseEventIndex}) != mainline head (${mainlineVersion})`
      );
    }

    const branchEvents = this.eventStore.getBranchEvents(branchId);
    
    const reindexedEvents = branchEvents.map((event, index) => ({
      ...event,
      version: mainlineVersion + index + 1,
      id: event.id.replace(branchId, 'mainline-merged'),
      metadata: {
        ...event.metadata,
        mergedFromBranch: branchId,
      },
    }));

    this.eventStore.appendEvents(this.aggregateId, reindexedEvents);

    return reindexedEvents;
  }
}
