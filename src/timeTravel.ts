import { Event, Snapshot, ReplayResult, AggregateDefinition, ExecutionMode } from './types';
import { EventStore } from './eventStore';
import { Aggregate } from './aggregate';
import { EventBus } from './eventBus';
import { SideEffectManager } from './sideEffects';

export class TimeTravelEngine<TState extends Record<string, any>> {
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

  replayToVersion(targetVersion: number, options: {
    useSnapshots?: boolean;
    publishEvents?: boolean;
  } = {}): ReplayResult<TState> {
    const { useSnapshots = true, publishEvents = false } = options;

    const originalMode = this.eventBus.getMode();
    this.eventBus.setMode('replay');
    this.sideEffectManager.setMode('replay');

    try {
      let snapshot: Snapshot | null = null;
      let startVersion = 0;

      if (useSnapshots) {
        snapshot = this.eventStore.getLatestSnapshot(this.aggregateId, targetVersion);
        if (snapshot) {
          startVersion = snapshot.version;
        }
      }

      const eventsToApply = this.eventStore.getEvents(
        this.aggregateId,
        startVersion,
        targetVersion
      );

      const aggregate = new Aggregate<TState>(this.aggregateId, this.definition);
      aggregate.setExecutionMode('replay');

      if (snapshot) {
        aggregate.loadFromSnapshot(snapshot);
      }

      const appliedEvents: Event[] = [];
      for (const event of eventsToApply) {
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
      };
    } finally {
      this.eventBus.setMode(originalMode);
      this.sideEffectManager.setMode(originalMode);
    }
  }

  replayToTime(targetTimestamp: number, options: {
    useSnapshots?: boolean;
    publishEvents?: boolean;
  } = {}): ReplayResult<TState> {
    const allEvents = this.eventStore.getEvents(this.aggregateId);
    let targetVersion = 0;

    for (const event of allEvents) {
      if (event.timestamp <= targetTimestamp) {
        targetVersion = event.version;
      } else {
        break;
      }
    }

    return this.replayToVersion(targetVersion, options);
  }

  stepForward(fromVersion: number, steps: number = 1, options: {
    useSnapshots?: boolean;
  } = {}): ReplayResult<TState> {
    const targetVersion = fromVersion + steps;
    const currentVersion = this.eventStore.getCurrentVersion(this.aggregateId);
    const actualTarget = Math.min(targetVersion, currentVersion);

    return this.replayToVersion(actualTarget, {
      ...options,
      useSnapshots: fromVersion === 0,
    });
  }

  stepBackward(fromVersion: number, steps: number = 1, options: {
    useSnapshots?: boolean;
  } = {}): ReplayResult<TState> {
    const targetVersion = Math.max(0, fromVersion - steps);
    return this.replayToVersion(targetVersion, options);
  }

  getAvailableSnapshots(): Snapshot[] {
    return this.eventStore.getSnapshots(this.aggregateId);
  }

  getEventHistory(fromVersion: number = 0, toVersion?: number): Event[] {
    return this.eventStore.getEvents(this.aggregateId, fromVersion, toVersion);
  }

  getCurrentVersion(): number {
    return this.eventStore.getCurrentVersion(this.aggregateId);
  }

  createSnapshotAtVersion(version: number): Snapshot {
    const result = this.replayToVersion(version, { useSnapshots: true });
    
    const snapshot: Snapshot = {
      aggregateId: this.aggregateId,
      aggregateType: this.definition.type,
      version,
      state: result.state as Record<string, any>,
      timestamp: Date.now(),
    };

    this.eventStore.saveSnapshot(this.aggregateId, snapshot);
    return snapshot;
  }

  verifyDeterminism(iterations: number = 3): {
    isDeterministic: boolean;
    results: ReplayResult<TState>[];
    mismatches: string[];
  } {
    const results: ReplayResult<TState>[] = [];
    const mismatches: string[] = [];
    const targetVersion = this.eventStore.getCurrentVersion(this.aggregateId);

    for (let i = 0; i < iterations; i++) {
      const result = this.replayToVersion(targetVersion, { useSnapshots: false });
      results.push(result);

      if (i > 0) {
        const prevState = results[i - 1].state;
        const currState = result.state;

        const prevStr = JSON.stringify(prevState);
        const currStr = JSON.stringify(currState);

        if (prevStr !== currStr) {
          mismatches.push(
            `Iteration ${i} differs from iteration ${i - 1}: ${prevStr} vs ${currStr}`
          );
        }
      }
    }

    return {
      isDeterministic: mismatches.length === 0,
      results,
      mismatches,
    };
  }
}
