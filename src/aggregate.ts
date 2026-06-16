import { Event, Snapshot, EventHandler, AggregateDefinition, ExecutionMode } from './types';

export class Aggregate<TState extends Record<string, any>> {
  readonly id: string;
  readonly type: string;
  
  private state: TState;
  private version: number = 0;
  private uncommittedEvents: Event[] = [];
  private definition: AggregateDefinition<TState>;
  private executionMode: ExecutionMode = 'live';
  private eventIdCounter: number = 0;

  constructor(id: string, definition: AggregateDefinition<TState>, initialState?: TState) {
    this.id = id;
    this.type = definition.type;
    this.definition = definition;
    this.state = initialState ? { ...initialState } : { ...definition.initialState };
  }

  getState(): Readonly<TState> {
    return this.state as Readonly<TState>;
  }

  getVersion(): number {
    return this.version;
  }

  getUncommittedEvents(): Event[] {
    return [...this.uncommittedEvents];
  }

  clearUncommittedEvents(): void {
    this.uncommittedEvents = [];
  }

  setExecutionMode(mode: ExecutionMode): void {
    this.executionMode = mode;
  }

  getExecutionMode(): ExecutionMode {
    return this.executionMode;
  }

  apply(event: Event): void {
    const handler = this.definition.handlers[event.type];
    if (!handler) {
      throw new Error(`No handler registered for event type: ${event.type}`);
    }

    const newState = handler(this.state, event);
    
    if (newState === undefined || newState === null) {
      throw new Error(`Event handler for ${event.type} must return a new state`);
    }

    this.state = newState;
    this.version = event.version;
  }

  applyEvents(events: Event[]): void {
    for (const event of events) {
      this.apply(event);
    }
  }

  raiseEvent(
    type: string,
    payload: Record<string, any>,
    metadata: Record<string, any> = {}
  ): Event {
    const nextVersion = this.version + 1;
    const eventId = this.generateEventId(type, nextVersion);

    const event: Event = {
      id: eventId,
      type,
      aggregateId: this.id,
      aggregateType: this.type,
      version: nextVersion,
      timestamp: this.getCurrentTime(),
      payload: { ...payload },
      metadata: { ...metadata },
    };

    this.apply(event);
    this.uncommittedEvents.push(event);

    return event;
  }

  loadFromSnapshot(snapshot: Snapshot): void {
    if (snapshot.aggregateId !== this.id) {
      throw new Error('Snapshot aggregate ID mismatch');
    }
    this.state = { ...snapshot.state } as TState;
    this.version = snapshot.version;
  }

  loadFromHistory(events: Event[], snapshot?: Snapshot): void {
    if (snapshot) {
      this.loadFromSnapshot(snapshot);
    } else {
      this.state = { ...this.definition.initialState };
      this.version = 0;
    }

    const applicableEvents = events.filter(e => e.version > this.version);
    this.applyEvents(applicableEvents);
  }

  createSnapshot(): Snapshot {
    return {
      aggregateId: this.id,
      aggregateType: this.type,
      version: this.version,
      state: { ...this.state },
      timestamp: Date.now(),
    };
  }

  private generateEventId(type: string, version: number): string {
    this.eventIdCounter++;
    return `${this.id}-${type}-${version}-${this.eventIdCounter}`;
  }

  private getCurrentTime(): number {
    if (this.executionMode === 'replay') {
      return 0;
    }
    return Date.now();
  }

  toJSON(): { id: string; type: string; version: number; state: TState } {
    return {
      id: this.id,
      type: this.type,
      version: this.version,
      state: { ...this.state },
    };
  }
}

export function createAggregateDefinition<TState extends Record<string, any>>(
  type: string,
  initialState: TState,
  handlers: Record<string, EventHandler<TState>>
): AggregateDefinition<TState> {
  return { type, initialState, handlers };
}
