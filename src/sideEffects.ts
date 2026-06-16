import { SideEffect, SideEffectHandler, ExecutionMode } from './types';

export class SideEffectManager {
  private handlers: Map<string, SideEffectHandler> = new Map();
  private executedEffects: SideEffect[] = [];
  private capturedEffects: Map<string, SideEffect[]> = new Map();
  private mode: ExecutionMode = 'live';
  private eventEffectMap: Map<string, string[]> = new Map();

  setMode(mode: ExecutionMode): void {
    this.mode = mode;
  }

  getMode(): ExecutionMode {
    return this.mode;
  }

  registerHandler(type: string, handler: SideEffectHandler): void {
    this.handlers.set(type, handler);
  }

  registerHandlers(handlers: Record<string, SideEffectHandler>): void {
    for (const [type, handler] of Object.entries(handlers)) {
      this.handlers.set(type, handler);
    }
  }

  trigger(effectType: string, eventId: string, payload: Record<string, any>): SideEffect {
    const effect: SideEffect = {
      id: `effect-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      eventId,
      type: effectType,
      payload: { ...payload },
      timestamp: Date.now(),
      executed: false,
    };

    const handler = this.handlers.get(effectType);

    if (this.mode === 'live' && handler) {
      try {
        handler(effect, 'live');
        effect.executed = true;
      } catch (error) {
        console.error(`Side effect handler failed for ${effectType}:`, error);
        effect.executed = false;
      }
    } else {
      effect.executed = false;
    }

    this.executedEffects.push(effect);

    const eventEffects = this.eventEffectMap.get(eventId) || [];
    eventEffects.push(effect.id);
    this.eventEffectMap.set(eventId, eventEffects);

    if (this.mode !== 'live') {
      const captured = this.capturedEffects.get(this.mode) || [];
      captured.push(effect);
      this.capturedEffects.set(this.mode, captured);
    }

    return effect;
  }

  triggerFromEvent(event: { id: string }, effectType: string, payload: Record<string, any>): SideEffect {
    return this.trigger(effectType, event.id, payload);
  }

  getEffectsByEventId(eventId: string): SideEffect[] {
    const effectIds = this.eventEffectMap.get(eventId) || [];
    return effectIds
      .map(id => this.executedEffects.find(e => e.id === id))
      .filter((e): e is SideEffect => e !== undefined);
  }

  getExecutedEffects(): SideEffect[] {
    return [...this.executedEffects];
  }

  getCapturedEffects(mode: ExecutionMode = 'replay'): SideEffect[] {
    return [...(this.capturedEffects.get(mode) || [])];
  }

  clearCapturedEffects(mode?: ExecutionMode): void {
    if (mode) {
      this.capturedEffects.delete(mode);
    } else {
      this.capturedEffects.clear();
    }
  }

  wasEffectExecuted(effectId: string): boolean {
    const effect = this.executedEffects.find(e => e.id === effectId);
    return effect?.executed || false;
  }

  getStats(): {
    total: number;
    executed: number;
    captured: { [key: string]: number };
  } {
    const capturedStats: { [key: string]: number } = {};
    for (const [mode, effects] of this.capturedEffects.entries()) {
      capturedStats[mode] = effects.length;
    }

    return {
      total: this.executedEffects.length,
      executed: this.executedEffects.filter(e => e.executed).length,
      captured: capturedStats,
    };
  }

  reset(): void {
    this.executedEffects = [];
    this.capturedEffects.clear();
    this.eventEffectMap.clear();
  }
}

export const sideEffectManager = new SideEffectManager();
