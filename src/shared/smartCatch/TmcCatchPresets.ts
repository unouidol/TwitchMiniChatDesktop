/**
 * User catch presets, ported from the Android app (TwitchMiniChat `main-v5` at
 * f113c9b): `CatchPreset`, `CatchPresetStore` (defaults, sanitizing, ball-id
 * inference, inventory merge), `CatchPresetBallHelper`,
 * `UserCatchPresetEditorFilter`, `CatchPresetDefaultRestorer` and
 * `CatchPresetEditorSearchMatcher`. Same rules so a preset list means the same
 * thing on both apps.
 */
import { BALL_ID_BASIC_CATCH, TMC_BALL_CATALOG } from './TmcSmartCatch';

export type TmcCatchPreset = {
  readonly id: string;
  readonly label: string;
  readonly command: string;
  readonly enabled: boolean;
  readonly ballId: string | null;
};

/** Android `CatchPresetStore.MAX_SAVED_PRESETS`. */
export const MAX_SAVED_PRESETS = 50;
const MAX_LABEL_LENGTH = 40;
/** A preset's command is sent as one chat message. */
const MAX_COMMAND_LENGTH = 200;
const PRESET_ID = /^[A-Za-z0-9_.-]{1,80}$/;

/**
 * Android `CatchPresetStore.defaultPresets()`: the list a profile starts with,
 * without Repeat Ball (see {@link withoutRemovedPresets}).
 */
export const DEFAULT_CATCH_PRESETS: readonly TmcCatchPreset[] = [
  { id: 'normal', label: 'Pokeball', command: '!pokecatch', enabled: true, ballId: BALL_ID_BASIC_CATCH },
  { id: 'great', label: 'Greatball', command: '!pokecatch great ball', enabled: true, ballId: 'great_ball' },
  { id: 'ultra', label: 'Ultraball', command: '!pokecatch ultra ball', enabled: true, ballId: 'ultra_ball' },
  { id: 'timer', label: 'Timerball', command: '!pokecatch timer ball', enabled: true, ballId: 'timer_ball' },
  { id: 'quick', label: 'Quickball', command: '!pokecatch quick ball', enabled: true, ballId: 'quick_ball' },
];

/**
 * Balls the desktop keeps out of user presets, unlike Android: Repeat Ball
 * depends on the Pokédex and will be suggested by Smart Catch once the
 * Pokédex is read (Federico, 2026-12-11).
 */
const REMOVED_PRESET_BALL_IDS = new Set(['repeat_ball']);

/** Saved presets without the removed balls, so a list saved before the removal no longer shows them. */
export function withoutRemovedPresets(presets: readonly TmcCatchPreset[]): TmcCatchPreset[] {
  return presets.filter((preset) => {
    const ballId = effectiveBallId(preset);
    return !ballId || !REMOVED_PRESET_BALL_IDS.has(ballId);
  });
}

/** Context-driven balls the editor hides: Smart presets show them when they fit (Android `UserCatchPresetEditorFilter`). */
const EDITOR_HIDDEN_BALL_IDS = new Set([
  'frozen_ball', 'night_ball', 'phantom_ball', 'cipher_ball', 'magnet_ball', 'net_ball', 'sun_ball', 'fantasy_ball',
  'geo_ball', 'basic_ball', 'mach_ball', 'heavy_ball', 'feather_ball', 'fast_ball', 'heal_ball', 'nest_ball',
]);

/** Android `CatchPresetStore.normalizeStoredBallId`: the plain `!pokecatch` is the basic catch, else explicit, else inferred. */
function storedBallId(command: string, explicitBallId: string | null): string | null {
  const normalized = command.trim().toLowerCase();
  if (normalized === '!pokecatch') return BALL_ID_BASIC_CATCH;
  const explicit = explicitBallId?.trim();
  if (explicit) return explicit;
  if (!normalized.startsWith('!pokecatch ')) return null;
  const suffix = normalized.slice('!pokecatch '.length).trim();
  if (!suffix.endsWith(' ball')) return null;
  return suffix.replace(/poké/g, 'poke').replace(/\s+/g, '_');
}

const INFERRED_BALLS: readonly (readonly [string, string])[] = [
  ['poke ball', 'poke_ball'], ['great ball', 'great_ball'], ['ultra ball', 'ultra_ball'], ['master ball', 'master_ball'],
  ['premier ball', 'premier_ball'], ['cherish ball', 'cherish_ball'], ['great cherish ball', 'great_cherish_ball'],
  ['ultra cherish ball', 'ultra_cherish_ball'], ['heavy ball', 'heavy_ball'], ['feather ball', 'feather_ball'],
  ['timer ball', 'timer_ball'], ['quick ball', 'quick_ball'], ['nest ball', 'nest_ball'], ['fast ball', 'fast_ball'],
  ['heal ball', 'heal_ball'], ['repeat ball', 'repeat_ball'], ['friend ball', 'friend_ball'], ['frozen ball', 'frozen_ball'],
  ['night ball', 'night_ball'], ['phantom ball', 'phantom_ball'], ['cipher ball', 'cipher_ball'], ['magnet ball', 'magnet_ball'],
  ['net ball', 'net_ball'], ['sun ball', 'sun_ball'], ['fantasy ball', 'fantasy_ball'], ['geo ball', 'geo_ball'],
  ['basic ball', 'basic_ball'], ['mach ball', 'mach_ball'], ['luxury ball', 'luxury_ball'], ['stone ball', 'stone_ball'],
  ['level ball', 'level_ball'], ['clone ball', 'clone_ball'], ['sport ball', 'sport_ball'],
];

const normalizeBallText = (raw: string): string => raw.trim().toLowerCase().replace(/é/g, 'e').replace(/[_-]/g, ' ')
  .replace(/[^a-z0-9\s!]/g, '').replace(/\s+/g, ' ').trim();

/**
 * The ball a preset throws (Android `CatchPresetBallHelper.effectiveBallId`):
 * the stored id, else inferred from label and command. Android's inference
 * checks `pokecatch` first, so any catch command without a stored id counts as
 * the basic catch; kept as is for parity.
 */
export function effectiveBallId(preset: TmcCatchPreset): string | null {
  const explicit = preset.ballId?.trim().toLowerCase();
  if (explicit) return explicit;
  const label = normalizeBallText(preset.label);
  const command = normalizeBallText(preset.command);
  if (command.includes('pokecatch')) return BALL_ID_BASIC_CATCH;
  const joined = `${label} | ${command}`;
  for (const [needle, ballId] of INFERRED_BALLS) {
    if (joined.includes(needle) || joined.includes(needle.replace(/ /g, ''))) return ballId;
  }
  return null;
}

/**
 * Validates a preset list from the renderer or the file, the way Android saves
 * it: blank label and command dropped, a blank label becomes "Preset N",
 * the ball id normalized, at most 50. Anything malformed throws by name.
 */
export function sanitizePresets(value: unknown): TmcCatchPreset[] {
  if (!Array.isArray(value)) throw new Error('Catch presets must be a list.');
  const seen = new Set<string>();
  const presets: TmcCatchPreset[] = [];
  value.forEach((raw: unknown, index) => {
    if (!raw || typeof raw !== 'object') throw new Error('Invalid catch preset.');
    const { id, label, command, enabled, ballId } = raw as Record<string, unknown>;
    if (typeof id !== 'string' || !PRESET_ID.test(id) || seen.has(id)) throw new Error('Invalid catch preset id.');
    if (typeof label !== 'string' || typeof command !== 'string' || typeof enabled !== 'boolean') throw new Error('Invalid catch preset.');
    if (ballId !== null && ballId !== undefined && (typeof ballId !== 'string' || !/^[a-z0-9_]{1,64}$/.test(ballId))) {
      throw new Error('Invalid catch preset ball.');
    }
    const cleanLabel = label.trim();
    const cleanCommand = command.trim();
    if (cleanLabel.length > MAX_LABEL_LENGTH || cleanCommand.length > MAX_COMMAND_LENGTH || /[\r\n]/.test(cleanCommand)) {
      throw new Error('Catch preset label or command too long.');
    }
    if (!cleanLabel && !cleanCommand) return;
    seen.add(id);
    presets.push({
      id,
      label: cleanLabel || `Preset ${index + 1}`,
      command: cleanCommand,
      enabled,
      ballId: storedBallId(cleanCommand, typeof ballId === 'string' ? ballId : null),
    });
  });
  if (presets.length > MAX_SAVED_PRESETS) throw new Error(`At most ${MAX_SAVED_PRESETS} catch presets.`);
  return presets;
}

type InventoryBall = { readonly ballId: string; readonly name: string; readonly count: number };

/**
 * Adds a preset for each registered ball no preset throws yet (Android
 * `mergeMissingInventoryPresets`); enabled when the count is above zero. The
 * Poké Ball is covered by the basic catch.
 */
function mergeMissingInventoryPresets(existing: readonly TmcCatchPreset[], balls: readonly InventoryBall[]): TmcCatchPreset[] {
  const out = [...existing];
  const represented = new Set(existing.map((preset) => preset.ballId).filter((ballId): ballId is string => !!ballId));
  const hasBasic = represented.has(BALL_ID_BASIC_CATCH);
  for (const ball of [...balls].sort((left, right) => left.name.toLowerCase().localeCompare(right.name.toLowerCase()))) {
    if (!ball.ballId || represented.has(ball.ballId)) continue;
    represented.add(ball.ballId);
    if (ball.ballId === 'poke_ball' && hasBasic) continue;
    const name = ball.name.trim();
    const label = /^pok[eé] ball$/i.test(name) ? 'Poké' : / ball$/i.test(name) ? name.slice(0, -' ball'.length) : name;
    out.push({ id: `auto_${ball.ballId}`, label, command: `!pokecatch ${name.toLowerCase().replace(/poké/g, 'poke')}`,
      enabled: ball.count > 0, ballId: ball.ballId });
  }
  return out;
}

/** The editor's list: the saved presets plus missing inventory balls, without context-driven balls. */
export function editorPresets(saved: readonly TmcCatchPreset[], balls: readonly InventoryBall[]): TmcCatchPreset[] {
  return withoutRemovedPresets(mergeMissingInventoryPresets(saved, balls)).filter((preset) => !preset.ballId || !EDITOR_HIDDEN_BALL_IDS.has(preset.ballId));
}

/** "Restore presets": one preset per catalog ball, filtered like the editor, plus inventory balls (Android `CatchPresetDefaultRestorer`). */
export function restoredPresets(balls: readonly InventoryBall[]): TmcCatchPreset[] {
  const base = TMC_BALL_CATALOG.map((ball, index): TmcCatchPreset => ({
    id: `catalog_${ball.ballId}_${index}`, label: ball.label, command: ball.command, enabled: true, ballId: ball.ballId,
  }));
  return editorPresets(base.filter((preset) => !preset.ballId || !EDITOR_HIDDEN_BALL_IDS.has(preset.ballId)), balls);
}

/** Editor search over label, command, ball id and preset id (Android `CatchPresetEditorSearchMatcher`). */
export function presetMatchesSearch(preset: TmcCatchPreset, rawQuery: string): boolean {
  const normalize = (value: string): string => value.trim().toLowerCase().replace(/[éè]/g, 'e');
  const query = normalize(rawQuery);
  if (!query) return true;
  return [preset.label, preset.command, preset.ballId ?? '', preset.id].map(normalize).join(' ').includes(query);
}

/** A new, empty preset row for the editor (Android `newEmptyPreset`). */
export function newEmptyPreset(nowMs: number, position: number): TmcCatchPreset {
  return { id: `custom_${nowMs}_${position}`, label: '', command: '', enabled: false, ballId: null };
}
