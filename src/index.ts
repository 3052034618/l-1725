import { EventStore } from './eventStore';
import { Aggregate } from './aggregate';
import { EventBus } from './eventBus';
import { SideEffectManager, sideEffectManager as defaultSideEffectManager } from './sideEffects';
import { TimeTravelEngine } from './timeTravel';
import { WhatIfEngine } from './whatIf';
import { AggregateDefinition, Event, ExecutionMode } from './types';

export class EventSourcedSystem<TState extends Record<string, any>> {
  readonly eventStore: EventStore;
  readonly eventBus: EventBus;
  readonly sideEffectManager: SideEffectManager;
  readonly timeTravel: TimeTravelEngine<TState>;
  readonly whatIf: WhatIfEngine<TState>;
  
  private definition: AggregateDefinition<TState>;
  private aggregateId: string;
  private aggregate: Aggregate<TState>;
  private snapshotInterval: number = 5;

  constructor(
    aggregateId: string,
    definition: AggregateDefinition<TState>,
    sideEffectManager?: SideEffectManager
  ) {
    const sem = sideEffectManager || defaultSideEffectManager;
    
    this.eventStore = new EventStore();
    this.eventBus = new EventBus(sem);
    this.sideEffectManager = sem;
    this.definition = definition;
    this.aggregateId = aggregateId;
    
    this.aggregate = new Aggregate<TState>(aggregateId, definition);
    
    this.timeTravel = new TimeTravelEngine<TState>(
      this.eventStore,
      this.eventBus,
      this.sideEffectManager,
      definition,
      aggregateId
    );
    
    this.whatIf = new WhatIfEngine<TState>(
      this.eventStore,
      this.eventBus,
      this.sideEffectManager,
      definition,
      aggregateId
    );

    this.eventStore.setSnapshotInterval(this.snapshotInterval);
  }

  setSnapshotInterval(interval: number): void {
    this.snapshotInterval = interval;
    this.eventStore.setSnapshotInterval(interval);
  }

  getAggregate(): Aggregate<TState> {
    return this.aggregate;
  }

  getState(): Readonly<TState> {
    return this.aggregate.getState();
  }

  getVersion(): number {
    return this.aggregate.getVersion();
  }

  setExecutionMode(mode: ExecutionMode): void {
    this.aggregate.setExecutionMode(mode);
    this.eventBus.setMode(mode);
    this.sideEffectManager.setMode(mode);
  }

  executeCommand(
    command: (agg: Aggregate<TState>) => void
  ): Event[] {
    const currentVersion = this.aggregate.getVersion();
    command(this.aggregate);
    
    const events = this.aggregate.getUncommittedEvents();
    
    if (events.length > 0) {
      this.eventStore.appendEvents(this.aggregateId, events, currentVersion);
      
      for (const event of events) {
        this.eventBus.publish(event);
      }

      if (this.shouldTakeSnapshot(events)) {
        const snapshot = this.aggregate.createSnapshot();
        this.eventStore.saveSnapshot(this.aggregateId, snapshot);
      }
      
      this.aggregate.clearUncommittedEvents();
    }
    
    return events;
  }

  private shouldTakeSnapshot(events: Event[]): boolean {
    const lastEvent = events[events.length - 1];
    return lastEvent && lastEvent.version % this.snapshotInterval === 0;
  }

  rebuildFromHistory(): void {
    const snapshot = this.eventStore.getLatestSnapshot(this.aggregateId);
    const startVersion = snapshot ? snapshot.version : 0;
    const events = this.eventStore.getEvents(this.aggregateId, startVersion);

    this.aggregate = new Aggregate<TState>(this.aggregateId, this.definition);
    
    if (snapshot) {
      this.aggregate.loadFromSnapshot(snapshot);
    }
    
    this.aggregate.applyEvents(events);
  }

  takeSnapshot(): void {
    const snapshot = this.aggregate.createSnapshot();
    this.eventStore.saveSnapshot(this.aggregateId, snapshot);
  }

  getEventHistory(): Event[] {
    return this.eventStore.getEvents(this.aggregateId);
  }
}

export * from './types';
export { EventStore } from './eventStore';
export { Aggregate, createAggregateDefinition } from './aggregate';
export { EventBus } from './eventBus';
export { SideEffectManager, sideEffectManager } from './sideEffects';
export { TimeTravelEngine } from './timeTravel';
export { WhatIfEngine } from './whatIf';
export { bankAccountDefinition, initialBankAccountState } from './bankAccount';
export type { BankAccountState, TransactionRecord } from './bankAccount';
