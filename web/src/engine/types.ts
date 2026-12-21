export type BuiltinScenarioId =
  | 'classic-marathon'
  | 'marathon-2'
  | 'marathon-infinity';

export type ScenarioId = BuiltinScenarioId | 'custom-drop';

export interface ScenarioDescriptor {
  readonly id: ScenarioId;
  readonly title: string;
  readonly archiveName: string;
  readonly byteLength: number;
}

export type EngineState =
  | { readonly phase: 'idle' }
  | {
      readonly phase: 'loading-assets';
      readonly scenario: ScenarioDescriptor;
      readonly loadedBytes: number;
      readonly totalBytes: number;
    }
  | {
      readonly phase: 'booting';
      readonly scenario: ScenarioDescriptor;
    }
  | {
      readonly phase: 'running';
      readonly scenario: ScenarioDescriptor;
      readonly pointerLocked: boolean;
    }
  | {
      readonly phase: 'paused';
      readonly scenario: ScenarioDescriptor;
      readonly reason: 'user' | 'pointer-unlocked';
    }
  | {
      readonly phase: 'error';
      readonly message: string;
      readonly recoverable: boolean;
    };

export type EngineEvent =
  | { readonly type: 'LOAD_SCENARIO'; readonly scenario: ScenarioDescriptor }
  | { readonly type: 'ASSET_PROGRESS'; readonly loadedBytes: number; readonly totalBytes: number }
  | { readonly type: 'ASSETS_READY' }
  | { readonly type: 'ENGINE_BOOTED'; readonly pointerLocked: boolean }
  | { readonly type: 'POINTER_LOCK_CHANGED'; readonly locked: boolean }
  | { readonly type: 'PAUSE'; readonly reason: 'user' | 'pointer-unlocked' }
  | { readonly type: 'RESUME'; readonly pointerLocked: boolean }
  | { readonly type: 'FAIL'; readonly message: string; readonly recoverable: boolean }
  | { readonly type: 'RESET' };
