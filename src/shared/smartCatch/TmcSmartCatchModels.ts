import type { TmcSmartCatchRow } from './TmcSmartCatch';
import type { TmcCatchPreset } from './TmcCatchPresets';

/** What the Smart Catch panel shows for one account. */
export type TmcSmartCatchState = {
  readonly profileId: string;
  /** The active spawn, or null when none was seen in the last 90 seconds. */
  readonly spawn: {
    readonly name: string;
    readonly types: readonly string[];
    /** False when the name is not in the bundled catalog: only the standard balls are suggested. */
    readonly known: boolean;
    readonly seenAtMs: number;
    readonly endsAtMs: number;
  } | null;
  /** When this account's inventory was last registered, or null if never. */
  readonly inventoryRegisteredAtMs: number | null;
  readonly buddy: { readonly name: string; readonly types: readonly string[] } | null;
  readonly smart: readonly TmcSmartCatchRow[];
  /** Enabled user presets with a command, in the user's order. */
  readonly presets: readonly TmcSmartCatchRow[];
  /** Whether the user has any preset with a command (Android chooses its empty message by this). */
  readonly hasSavedPresets: boolean;
  /** Main-process time the rows were scored at. */
  readonly nowMs: number;
};

export type TmcRegisterInventoryResult =
  | { readonly status: 'ok' }
  | { readonly status: 'no_pcg' | 'no_ball_section' | 'empty' | 'unstable' | 'invalid' };

export type TmcBuyBallRequest = {
  readonly profileId: string;
  readonly channel: string;
  readonly ballId: string;
  readonly quantity: number;
};

export type TmcChatCommandRequest = {
  readonly profileId: string;
  readonly channel: string;
};

/** A throw from the panel: a Smart row names a catalog ball, a preset row names the preset. */
export type TmcThrowBallRequest = {
  readonly profileId: string;
  readonly channel: string;
  readonly kind: 'smart' | 'preset';
  readonly key: string;
};

/** What the preset editor opens with. */
export type TmcPresetEditorState = {
  readonly profileId: string;
  readonly presets: readonly TmcCatchPreset[];
  /** Counts per ball id, or null while no inventory was registered. */
  readonly counts: Readonly<Record<string, number>> | null;
};

export type TmcSavePresetsRequest = {
  readonly profileId: string;
  readonly presets: readonly TmcCatchPreset[];
};
