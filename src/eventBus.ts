import { Event, ExecutionMode } from './types';
import { SideEffectManager } from './sideEffects';

export type EventListener = (event: Event, mode: ExecutionMode) => void;

export class EventBus {
  private listeners: Map<string, Set<EventListener>> = new Map();
  private globalListeners: Set<EventListener> = new Set();
  private sideEffectManager: SideEffectManager;
  private mode: ExecutionMode = 'live';

  constructor(sideEffectManager: SideEffectManager) {
    this.sideEffectManager = sideEffectManager;
  }

  setMode(mode: ExecutionMode): void {
    this.mode = mode;
    this.sideEffectManager.setMode(mode);
  }

  getMode(): ExecutionMode {
    return this.mode;
  }

  subscribe(eventType: string, listener: EventListener): () => void {
    let listeners = this.listeners.get(eventType);
    if (!listeners) {
      listeners = new Set();
      this.listeners.set(eventType, listeners);
    }
    listeners.add(listener);

    return () => {
      listeners!.delete(listener);
    };
  }

  subscribeAll(listener: EventListener): () => void {
    this.globalListeners.add(listener);
    return () => {
      this.globalListeners.delete(listener);
    };
  }

  publish(event: Event): void {
    this.globalListeners.forEach(listener => {
      try {
        listener(event, this.mode);
      } catch (error) {
        console.error(`Error in global event listener:`, error);
      }
    });

    const typeListeners = this.listeners.get(event.type);
    if (typeListeners) {
      typeListeners.forEach(listener => {
        try {
          listener(event, this.mode);
        } catch (error) {
          console.error(`Error in event listener for ${event.type}:`, error);
        }
      });
    }
  }

  publishMany(events: Event[]): void {
    for (const event of events) {
      this.publish(event);
    }
  }

  getSideEffectManager(): SideEffectManager {
    return this.sideEffectManager;
  }

  clear(): void {
    this.listeners.clear();
    this.globalListeners.clear();
  }
}
