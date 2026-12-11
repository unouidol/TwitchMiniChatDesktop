/**
 * Smart Catch: suggests Poké Balls for the active PCG spawn.
 *
 * Ported from the Android app (TwitchMiniChat `main-v5` at f113c9b):
 * `CatchBallCatalog`, `CatchBallRecommender`, `SpawnMessageParser`,
 * `BuddyMessageParser`, `PcgPokemonNameNormalizer`,
 * `QuickCatchRecommendationProvider` and the Smart-row filter of
 * `QuickCatchMenuBuilder`. Scores, windows and reasons are kept identical so both
 * apps recommend the same balls; change them on both sides together.
 *
 * Desktop scope differs in one way: there is no Pokédex reading yet, so
 * "already caught" is always unknown and Repeat Ball is never recommended.
 */

/** PCG's chat bot; only its messages announce spawns and buddies. */
export const PCG_BOT_LOGIN = 'pokemoncommunitygame';

/** A spawn stays catchable for 90 seconds (Android `SmartCatchSpawnMergePolicy`). */
export const SPAWN_WINDOW_MS = 90_000;
const QUICK_BALL_WINDOW_MS = 15_000;
const TIMER_BALL_START_MS = 75_000;
/** An observation dated further ahead than this is ignored, as on Android. */
const MAX_FUTURE_CLOCK_SKEW_MS = 5_000;

/** Ball id of the plain `!pokecatch`: PCG spends a Poké Ball, or a Premier Ball when none is left. */
export const BALL_ID_BASIC_CATCH = 'auto_catch_basic';

export type TmcBallCatalogEntry = {
  readonly ballId: string;
  readonly label: string;
  readonly command: string;
};

const entry = (ballId: string, label: string, command = `!pokecatch ${label.toLowerCase()} ball`): TmcBallCatalogEntry =>
  ({ ballId, label, command });

/** Same entries and order as Android `CatchBallCatalog.entries`. */
export const TMC_BALL_CATALOG: readonly TmcBallCatalogEntry[] = [
  entry(BALL_ID_BASIC_CATCH, 'Poke', '!pokecatch'),
  entry('great_ball', 'Great'),
  entry('ultra_ball', 'Ultra'),
  entry('friend_ball', 'Friend'),
  entry('quick_ball', 'Quick'),
  entry('timer_ball', 'Timer'),
  entry('repeat_ball', 'Repeat'),
  entry('nest_ball', 'Nest'),
  entry('fast_ball', 'Fast'),
  entry('feather_ball', 'Feather'),
  entry('heavy_ball', 'Heavy'),
  entry('heal_ball', 'Heal'),
  entry('frozen_ball', 'Frozen'),
  entry('night_ball', 'Night'),
  entry('phantom_ball', 'Phantom'),
  entry('cipher_ball', 'Cipher'),
  entry('magnet_ball', 'Magnet'),
  entry('net_ball', 'Net'),
  entry('sun_ball', 'Sun'),
  entry('fantasy_ball', 'Fantasy'),
  entry('geo_ball', 'Geo'),
  entry('basic_ball', 'Basic'),
  entry('mach_ball', 'Mach'),
  entry('luxury_ball', 'Luxury'),
  entry('level_ball', 'Level'),
  entry('clone_ball', 'Clone'),
  entry('stone_ball', 'Stone'),
  entry('sport_ball', 'Sport'),
  entry('premier_ball', 'Premier'),
  entry('master_ball', 'Master'),
  entry('cherish_ball', 'Cherish'),
  entry('great_cherish_ball', 'Great Cherish'),
  entry('ultra_cherish_ball', 'Ultra Cherish'),
];

const CATALOG_BY_ID = new Map(TMC_BALL_CATALOG.map((ball) => [ball.ballId, ball]));

/** Looks up a catalog ball; the renderer may only throw balls that exist here. */
export function findCatalogBall(ballId: unknown): TmcBallCatalogEntry | null {
  return typeof ballId === 'string' ? CATALOG_BY_ID.get(ballId) ?? null : null;
}

/**
 * Balls the panel can buy, with PCG's shop name and the ball the purchase adds
 * (Android `CatchPresetBallHelper.resolveShopBallNameForPreset`).
 */
const SHOP_BALLS: ReadonlyMap<string, { readonly shopName: string; readonly boughtBallId: string }> = new Map([
  [BALL_ID_BASIC_CATCH, { shopName: 'poke ball', boughtBallId: 'poke_ball' }],
  ['poke_ball', { shopName: 'poke ball', boughtBallId: 'poke_ball' }],
  ['great_ball', { shopName: 'great ball', boughtBallId: 'great_ball' }],
  ['ultra_ball', { shopName: 'ultra ball', boughtBallId: 'ultra_ball' }],
]);

/** Whether the panel and the preset editor offer `Buy` for this ball. */
export function canBuyBall(ballId: string | null): boolean {
  return !!ballId && SHOP_BALLS.has(ballId);
}

/** Largest purchase the panel sends in one command. */
export const MAX_PURCHASE_QUANTITY = 999;

/** The `!pokeshop` command and the ball it adds, or null when this ball cannot be bought here or the quantity is invalid. */
export function purchaseFor(ballId: string, quantity: number): { readonly command: string; readonly boughtBallId: string } | null {
  const shop = SHOP_BALLS.get(ballId);
  if (!shop || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_PURCHASE_QUANTITY) return null;
  return { command: `!pokeshop ${shop.shopName} ${quantity}`, boughtBallId: shop.boughtBallId };
}

/** PCG's command that makes the bot answer with the user's buddy (Android `requestBuddyInfo`). */
export const BUDDY_COMMAND = '!pokebuddy';

/** Balls always shown in the standard section (Android's core standard presets). */
/** Never Smart suggestions: they are user presets (Android `isExcludedFromSmartPresets`). */
const STANDARD_BALL_IDS: readonly string[] = [BALL_ID_BASIC_CATCH, 'poke_ball', 'great_ball', 'ultra_ball'];
const HIDDEN_BALL_IDS = new Set(['master_ball', 'cherish_ball', 'great_cherish_ball', 'ultra_cherish_ball']);

/** Spawn data the recommender reads; statistics are null when the catalog lacks them. */
export type TmcSpawn = {
  readonly name: string;
  readonly types: readonly string[];
  readonly weightKg: number | null;
  readonly baseSpeed: number | null;
  readonly baseHp: number | null;
  readonly evolvesTwice: boolean | null;
  /** When the spawn was announced, epoch milliseconds. */
  readonly seenAtMs: number;
};

export type TmcBuddy = {
  readonly name: string;
  readonly types: readonly string[];
  readonly level: number | null;
  readonly updatedAtMs: number;
};

type TmcBallReason =
  | 'base_30' | 'base_55' | 'base_80' | 'buddy_shared_type' | 'speed_100_plus' | 'weight_under_10kg'
  | 'weight_over_100kg' | 'hp_100_plus' | 'evolves_twice' | 'already_caught' | 'type_ice' | 'type_dark'
  | 'type_ghost' | 'type_poison_psychic' | 'type_electric_steel' | 'type_water_bug' | 'type_fire_grass'
  | 'type_fairy_dragon' | 'type_rock_ground' | 'type_normal' | 'type_fighting_flying' | 'quick_window'
  | 'timer_window';

/** Same wording as Android `ball_reason_*` strings. */
const TMC_BALL_REASON_LABELS: Readonly<Record<TmcBallReason, string>> = {
  base_30: '30% catch rate',
  base_55: '55% catch rate',
  base_80: '80% catch rate',
  buddy_shared_type: 'Buddy type match',
  speed_100_plus: 'Speed ≥ 100',
  weight_under_10kg: 'Weight < 10 kg',
  weight_over_100kg: 'Weight > 100 kg',
  hp_100_plus: 'HP ≥ 100',
  evolves_twice: 'Can evolve twice',
  already_caught: 'Already caught',
  type_ice: 'Ice type',
  type_dark: 'Dark type',
  type_ghost: 'Ghost type',
  type_poison_psychic: 'Poison/Psychic type',
  type_electric_steel: 'Electric/Steel type',
  type_water_bug: 'Water/Bug type',
  type_fire_grass: 'Fire/Grass type',
  type_fairy_dragon: 'Fairy/Dragon type',
  type_rock_ground: 'Rock/Ground type',
  type_normal: 'Normal type',
  type_fighting_flying: 'Fighting/Flying type',
  quick_window: 'First 15s',
  timer_window: 'Last 15s',
};

type TmcBallScore = { readonly score: number; readonly reasons: readonly TmcBallReason[] };

const NONE: TmcBallScore = { score: 0, reasons: [] };
const scored = (score: number, reason: TmcBallReason): TmcBallScore => ({ score, reasons: [reason] });

const TYPE_BALLS: Readonly<Record<string, readonly [readonly string[], TmcBallReason]>> = {
  frozen_ball: [['ice'], 'type_ice'],
  night_ball: [['dark'], 'type_dark'],
  phantom_ball: [['ghost'], 'type_ghost'],
  cipher_ball: [['poison', 'psychic'], 'type_poison_psychic'],
  magnet_ball: [['electric', 'steel'], 'type_electric_steel'],
  net_ball: [['water', 'bug'], 'type_water_bug'],
  sun_ball: [['fire', 'grass'], 'type_fire_grass'],
  fantasy_ball: [['fairy', 'dragon'], 'type_fairy_dragon'],
  geo_ball: [['rock', 'ground'], 'type_rock_ground'],
  basic_ball: [['normal'], 'type_normal'],
  mach_ball: [['fighting', 'flying'], 'type_fighting_flying'],
};

const lowerTypes = (types: readonly string[] | undefined): Set<string> =>
  new Set((types ?? []).map((type) => type.trim().toLowerCase()).filter(Boolean));

/**
 * Scores one ball for a spawn: Android `CatchBallRecommender.scorePreset`.
 * `alreadyCaught` null means unknown, which never recommends Repeat Ball.
 * Exported for tests. @testseam
 */
export function scoreBall(ballId: string, spawn: TmcSpawn | null, buddy: TmcBuddy | null,
  alreadyCaught: boolean | null, nowMs: number): TmcBallScore {
  const types = lowerTypes(spawn?.types);
  const ageMs = spawn ? Math.max(0, nowMs - spawn.seenAtMs) : null;
  switch (ballId) {
    case BALL_ID_BASIC_CATCH: case 'poke_ball': return scored(30, 'base_30');
    case 'great_ball': return scored(55, 'base_55');
    case 'ultra_ball': return scored(80, 'base_80');
    case 'friend_ball': {
      const buddyTypes = lowerTypes(buddy?.types);
      return [...types].some((type) => buddyTypes.has(type)) ? scored(70, 'buddy_shared_type') : NONE;
    }
    case 'fast_ball': return (spawn?.baseSpeed ?? 0) >= 100 ? scored(80, 'speed_100_plus') : NONE;
    case 'feather_ball': return spawn?.weightKg != null && spawn.weightKg < 10 ? scored(80, 'weight_under_10kg') : NONE;
    case 'heavy_ball': return spawn?.weightKg != null && spawn.weightKg > 100 ? scored(80, 'weight_over_100kg') : NONE;
    case 'heal_ball': return (spawn?.baseHp ?? 0) >= 100 ? scored(80, 'hp_100_plus') : NONE;
    case 'nest_ball': return spawn?.evolvesTwice === true ? scored(90, 'evolves_twice') : NONE;
    case 'repeat_ball': return alreadyCaught === true ? scored(75, 'already_caught') : NONE;
    case 'quick_ball': return ageMs !== null && ageMs < QUICK_BALL_WINDOW_MS ? scored(90, 'quick_window') : NONE;
    case 'timer_ball':
      return ageMs !== null && ageMs >= TIMER_BALL_START_MS && ageMs < SPAWN_WINDOW_MS ? scored(90, 'timer_window') : NONE;
    default: {
      const typeBall = TYPE_BALLS[ballId];
      if (!typeBall) return NONE;
      const [required, reason] = typeBall;
      return required.some((type) => types.has(type)) ? scored(80, reason) : NONE;
    }
  }
}

export type TmcSmartCatchRow = {
  /** Catalog ball id for a Smart row, preset id for a user preset row. */
  readonly key: string;
  readonly kind: 'smart' | 'preset';
  /** The ball this row throws, when known. */
  readonly ballId: string | null;
  readonly label: string;
  /** Text under the label: reasons, the basic catch's ball, or the buddy for Friend Ball. Empty when none. */
  readonly subtitle: string;
  /** Displayed count, or null while no inventory was registered or the ball is unknown. */
  readonly count: number | null;
  /** Poké, Great and Ultra can be bought from their row, as on Android. */
  readonly canBuy: boolean;
  /** Friend Ball rows carry the Pokébuddy button, as on Android. */
  readonly isFriendBall: boolean;
  /** Smart Quick and Timer Ball rows are tinted, as on Android. */
  readonly highlight: 'quick' | 'timer' | null;
};

/**
 * The count shown for a ball. The basic catch shows Poké Balls, or Premier Balls
 * once Poké Balls run out, like Android `BasicCatchPresetDisplayHelper`.
 */
export function displayedCount(ballId: string, counts: ReadonlyMap<string, number> | null): number | null {
  if (!counts) return null;
  if (ballId === BALL_ID_BASIC_CATCH) {
    const poke = counts.get('poke_ball') ?? 0;
    return poke > 0 ? poke : counts.get('premier_ball') ?? 0;
  }
  return counts.get(ballId) ?? 0;
}

/** Ball the basic catch spends with these counts, or null when there is none to spend. */
export function basicCatchSpends(counts: ReadonlyMap<string, number> | null): 'poke_ball' | 'premier_ball' | null {
  if (!counts) return null;
  if ((counts.get('poke_ball') ?? 0) > 0) return 'poke_ball';
  if ((counts.get('premier_ball') ?? 0) > 0) return 'premier_ball';
  return null;
}

/** Buddy text of Friend Ball rows (Android `FriendBallSubtitleFormatter`). */
function buddySubtitle(buddy: TmcBuddy | null): string {
  if (!buddy) return 'Buddy unknown';
  const types = buddy.types.length ? buddy.types.join(' / ') : null;
  if (buddy.level !== null && types) return `Buddy: ${buddy.name} (Lvl ${buddy.level} • ${types})`;
  if (buddy.level !== null) return `Buddy: ${buddy.name} (Lvl ${buddy.level})`;
  if (types) return `Buddy: ${buddy.name} (${types})`;
  return `Buddy: ${buddy.name}`;
}

/** The basic catch's subtitle: which ball it spends now (Android `BasicCatchPresetDisplayHelper.buildSubtitle`). */
function basicSubtitle(counts: ReadonlyMap<string, number> | null, rate: string): string {
  const spends = basicCatchSpends(counts);
  if (counts && !spends) return 'No Poké Ball or Premier Ball available';
  const using = spends === 'premier_ball' ? 'Using Premier Ball' : 'Using Poké Ball';
  return rate ? `${using} • ${rate}` : using;
}

const CORE_STANDARD_BALL_IDS = new Set([BALL_ID_BASIC_CATCH, 'poke_ball', 'great_ball', 'ultra_ball']);

function subtitleFor(ballId: string | null, score: TmcBallScore, showReasons: boolean, buddy: TmcBuddy | null,
  counts: ReadonlyMap<string, number> | null): string {
  const rate = showReasons ? score.reasons.map((reason) => TMC_BALL_REASON_LABELS[reason]).join(' • ') : '';
  if (ballId === 'friend_ball') return buddySubtitle(buddy);
  if (ballId === BALL_ID_BASIC_CATCH) return basicSubtitle(counts, rate);
  return rate;
}

/** A user preset as the panel shows it; the command stays in the main process. */
export type TmcPanelPreset = { readonly id: string; readonly label: string; readonly ballId: string | null };

/**
 * Builds the panel's two sections, as Android `QuickCatchMenuBuilder`:
 *
 * - Smart: spawn-specific suggestions from the whole catalog, score > 0,
 *   without the basic, Great and Ultra balls and the hidden ones, and without
 *   balls the registered inventory has none of (kept while no inventory is
 *   known). Sorted by score, then catalog order.
 * - User presets: the enabled presets with a command, in the user's order;
 *   a recommendation only adds its reason under the row.
 */
export function buildPanelRows(spawn: TmcSpawn | null, buddy: TmcBuddy | null, counts: ReadonlyMap<string, number> | null,
  presets: readonly TmcPanelPreset[], nowMs: number): { smart: TmcSmartCatchRow[]; presets: TmcSmartCatchRow[] } {
  const smart = spawn ? TMC_BALL_CATALOG.map((ball, index) => ({ ball, index, score: scoreBall(ball.ballId, spawn, buddy, null, nowMs) }))
    .filter(({ ball, score }) => score.score > 0 && !STANDARD_BALL_IDS.includes(ball.ballId) && !HIDDEN_BALL_IDS.has(ball.ballId))
    .filter(({ ball }) => !counts || (displayedCount(ball.ballId, counts) ?? 0) > 0)
    .sort((left, right) => right.score.score - left.score.score || left.index - right.index)
    .map(({ ball, score }): TmcSmartCatchRow => ({
      key: ball.ballId, kind: 'smart', ballId: ball.ballId, label: ball.label,
      subtitle: subtitleFor(ball.ballId, score, true, buddy, counts),
      count: displayedCount(ball.ballId, counts), canBuy: canBuyBall(ball.ballId), isFriendBall: ball.ballId === 'friend_ball',
      highlight: ball.ballId === 'quick_ball' ? 'quick' : ball.ballId === 'timer_ball' ? 'timer' : null,
    })) : [];
  const presetRows = presets.map((preset): TmcSmartCatchRow => {
    const score = preset.ballId ? scoreBall(preset.ballId, spawn, buddy, null, nowMs) : NONE;
    const showReasons = !!preset.ballId && !HIDDEN_BALL_IDS.has(preset.ballId) && (score.score > 0 || CORE_STANDARD_BALL_IDS.has(preset.ballId));
    return {
      key: preset.id, kind: 'preset', ballId: preset.ballId, label: preset.label,
      subtitle: subtitleFor(preset.ballId, score, showReasons, buddy, counts),
      count: preset.ballId ? displayedCount(preset.ballId, counts) : null,
      canBuy: canBuyBall(preset.ballId), isFriendBall: preset.ballId === 'friend_ball', highlight: null,
    };
  });
  return { smart, presets: presetRows };
}

/** Same key as Android `PcgPokemonNameNormalizer`: accent-, case- and punctuation-insensitive. */
export function normalizePokemonName(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase()
    .replace(/[^a-z0-9♀♂]+/g, ' ').trim().replace(/\s+/g, ' ');
}

/** Same id as the Android inventory probe's `ballIdFromName` (after its Poke Ball fix-up). */
export function ballIdFromName(name: string): string {
  const cleaned = name.replace(/\s+/g, ' ').trim();
  const normalized = /^poke ball$/i.test(cleaned) ? 'Poké Ball' : cleaned;
  return normalized.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

/** Pokémon name from "A wild <name> appears", or null (Android `SpawnMessageParser`). */
export function parseSpawnMessage(text: string): string | null {
  // IRC CTCP ACTION framing (\u0001ACTION ... \u0001), as Android strips it.
  const cleaned = text.split('\u0001ACTION').join(' ').split('\u0001').join(' ').replace(/\s+/g, ' ').trim();
  const name = /\bA wild\s+(.+?)\s+appears\b/i.exec(cleaned)?.[1]?.trim();
  return name || null;
}

/** "@user Buddy: Name (Lvl N) Avg IV: x" (Android `BuddyMessageParser`). */
export function parseBuddyMessage(text: string): { readonly login: string; readonly name: string; readonly level: number | null } | null {
  const match = /^@([A-Za-z0-9_]+)\s+Buddy:\s+(.+?)\s*$/i.exec(text.trim());
  const login = match?.[1]?.toLowerCase();
  let tail = match?.[2]?.trim();
  if (!login || !tail) return null;
  const levelPattern = /\s*\(Lvl\s+(\d+)\)/i;
  const levelText = levelPattern.exec(tail)?.[1];
  tail = tail.replace(new RegExp(levelPattern.source, 'gi'), '').trim();
  tail = tail.replace(/(?:👀\s*)?Avg IV:\s*(\d+)/giu, '').trim();
  // Emoji are decoration around the name, never part of it.
  tail = tail.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, ' ');
  tail = tail.replace(/\s+/g, ' ').replace(/^[-•·\s]+|[-•·\s]+$/g, '');
  if (!tail) return null;
  return { login, name: tail, level: levelText ? Number(levelText) : null };
}

/**
 * Whether an incoming spawn observation replaces the current one (Android
 * `SmartCatchSpawnMergePolicy.decide`): future or expired observations are
 * ignored; the same Pokémon keeps its earliest time; an older different one is ignored.
 */
export function shouldReplaceSpawn(current: { readonly key: string; readonly seenAtMs: number } | null,
  incoming: { readonly key: string; readonly seenAtMs: number }, nowMs: number): number | null {
  if (!incoming.key) return null;
  if (incoming.seenAtMs > nowMs + MAX_FUTURE_CLOCK_SKEW_MS) return null;
  const seenAtMs = incoming.seenAtMs > 0 ? Math.min(incoming.seenAtMs, nowMs) : nowMs;
  if (nowMs - seenAtMs > SPAWN_WINDOW_MS) return null;
  const existing = current && current.seenAtMs > 0 && current.seenAtMs <= nowMs + MAX_FUTURE_CLOCK_SKEW_MS
    && nowMs - Math.min(current.seenAtMs, nowMs) <= SPAWN_WINDOW_MS ? { ...current, seenAtMs: Math.min(current.seenAtMs, nowMs) } : null;
  if (!existing || !existing.key) return seenAtMs;
  if (existing.key === incoming.key) return seenAtMs < existing.seenAtMs ? seenAtMs : null;
  if (existing.seenAtMs > seenAtMs) return null;
  return seenAtMs;
}
