import { describe, expect, it } from 'vitest';
import {
  createInitialEngineState,
  transitionEngineState,
} from './stateMachine';
import type { ScenarioDescriptor } from './types';

const TEST_SCENARIO: ScenarioDescriptor = {
  id: 'classic-marathon',
  title: 'Classic Marathon (1994)',
  archiveName: 'Marathon.zip',
  byteLength: 1024,
};

describe('transitionEngineState', () => {
  it('progresses cleanly through the full boot and play lifecycle', () => {
    let state = createInitialEngineState();
    expect(state.phase).toBe('idle');

    state = transitionEngineState(state, {
      type: 'LOAD_SCENARIO',
      scenario: TEST_SCENARIO,
    });
    expect(state.phase).toBe('loading-assets');

    state = transitionEngineState(state, {
      type: 'ASSET_PROGRESS',
      loadedBytes: 512,
      totalBytes: 1024,
    });
    expect(state).toEqual({
      phase: 'loading-assets',
      scenario: TEST_SCENARIO,
      loadedBytes: 512,
      totalBytes: 1024,
    });

    state = transitionEngineState(state, { type: 'ASSETS_READY' });
    expect(state.phase).toBe('booting');

    state = transitionEngineState(state, {
      type: 'ENGINE_BOOTED',
      pointerLocked: true,
    });
    expect(state).toEqual({
      phase: 'running',
      scenario: TEST_SCENARIO,
      pointerLocked: true,
    });
  });

  it('pauses when pointer lock is released during play and resumes on relock', () => {
    const running = {
      phase: 'running' as const,
      scenario: TEST_SCENARIO,
      pointerLocked: true,
    };

    const paused = transitionEngineState(running, {
      type: 'POINTER_LOCK_CHANGED',
      locked: false,
    });
    expect(paused).toEqual({
      phase: 'paused',
      scenario: TEST_SCENARIO,
      reason: 'pointer-unlocked',
    });

    const resumed = transitionEngineState(paused, {
      type: 'POINTER_LOCK_CHANGED',
      locked: true,
    });
    expect(resumed).toEqual({
      phase: 'running',
      scenario: TEST_SCENARIO,
      pointerLocked: true,
    });
  });

  it('ignores out-of-order transitions and recovers from errors via reset or load', () => {
    const idle = createInitialEngineState();
    expect(transitionEngineState(idle, { type: 'ASSETS_READY' })).toEqual(idle);
    expect(
      transitionEngineState(idle, { type: 'RESUME', pointerLocked: true }),
    ).toEqual(idle);

    const errored = transitionEngineState(idle, {
      type: 'FAIL',
      message: 'WASM missing',
      recoverable: true,
    });
    expect(errored.phase).toBe('error');

    const retrying = transitionEngineState(errored, {
      type: 'LOAD_SCENARIO',
      scenario: TEST_SCENARIO,
    });
    expect(retrying.phase).toBe('loading-assets');
  });
});
