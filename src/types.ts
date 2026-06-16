export interface Event {
  id: string;
  type: string;
  aggregateId: string;
  aggregateType: string;
  version: number;
  timestamp: number;
  payload: Record<string, any>;
  metadata: EventMetadata;
}

export interface EventMetadata {
  causationId?: string;
  correlationId?: string;
  userId?: string;
  [key: string]: any;
}

export interface Snapshot {
  aggregateId: string;
  aggregateType: string;
  version: number;
  state: Record<string, any>;
  timestamp: number;
}

export type EventHandler<TState> = (state: TState, event: Event) => TState;

export interface SideEffect {
  id: string;
  eventId: string;
  type: string;
  payload: Record<string, any>;
  timestamp: number;
  executed: boolean;
}

export type SideEffectHandler = (effect: SideEffect, mode: 'live' | 'replay') => void;

export interface AggregateDefinition<TState> {
  type: string;
  initialState: TState;
  handlers: Record<string, EventHandler<TState>>;
}

export interface Branch {
  id: string;
  name: string;
  parentBranchId: string | null;
  baseEventIndex: number;
  events: Event[];
  createdAt: number;
}

export type ExecutionMode = 'live' | 'replay' | 'whatif';

export interface ReplayResult<TState> {
  state: TState;
  eventsApplied: Event[];
  fromSnapshot: Snapshot | null;
  finalVersion: number;
}

export interface WhatIfResult<TState> extends ReplayResult<TState> {
  branchId: string;
  baseEventIndex: number;
  hypotheticalEvents: Event[];
}
