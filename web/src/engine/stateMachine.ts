import type { EngineEvent, EngineState } from './types';

export function createInitialEngineState(): EngineState {
  return { phase: 'idle' };
}

export function transitionEngineState(
  state: EngineState,
  event: EngineEvent,
): EngineState {
  switch (event.type) {
    case 'RESET':
      return { phase: 'idle' };

    case 'FAIL':
      return {
        phase: 'error',
        message: event.message,
        recoverable: event.recoverable,
      };

    case 'LOAD_SCENARIO':
      if (state.phase !== 'idle' && state.phase !== 'error') {
        return state;
      }
      return {
        phase: 'loading-assets',
        scenario: event.scenario,
        loadedBytes: 0,
        totalBytes: event.scenario.byteLength,
      };

    case 'ASSET_PROGRESS':
      if (state.phase !== 'loading-assets') {
        return state;
      }
      return {
        ...state,
        loadedBytes: Math.max(0, event.loadedBytes),
        totalBytes: Math.max(event.totalBytes, event.loadedBytes, 0),
      };

    case 'ASSETS_READY':
      if (state.phase !== 'loading-assets') {
        return state;
      }
      return {
        phase: 'booting',
        scenario: state.scenario,
      };

    case 'ENGINE_BOOTED':
      if (state.phase !== 'booting') {
        return state;
      }
      return {
        phase: 'running',
        scenario: state.scenario,
        pointerLocked: event.pointerLocked,
      };

    case 'POINTER_LOCK_CHANGED':
      if (state.phase === 'running') {
        if (!event.locked) {
          return {
            phase: 'paused',
            scenario: state.scenario,
            reason: 'pointer-unlocked',
          };
        }
        return {
          ...state,
          pointerLocked: true,
        };
      }
      if (state.phase === 'paused' && event.locked) {
        return {
          phase: 'running',
          scenario: state.scenario,
          pointerLocked: true,
        };
      }
      return state;

    case 'PAUSE':
      if (state.phase !== 'running') {
        return state;
      }
      return {
        phase: 'paused',
        scenario: state.scenario,
        reason: event.reason,
      };

    case 'RESUME':
      if (state.phase !== 'paused') {
        return state;
      }
      return {
        phase: 'running',
        scenario: state.scenario,
        pointerLocked: event.pointerLocked,
      };
  }
}
