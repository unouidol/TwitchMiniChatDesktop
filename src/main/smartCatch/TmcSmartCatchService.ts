import type { TmcLiveChatMessage } from '../../shared/chat/TmcChatModels';
import {
  BALL_ID_BASIC_CATCH, PCG_BOT_LOGIN, SPAWN_WINDOW_MS, basicCatchSpends, buildPanelRows, findCatalogBall,
  normalizePokemonName, parseBuddyMessage, parseSpawnMessage, shouldReplaceSpawn,
  type TmcSpawn,
} from '../../shared/smartCatch/TmcSmartCatch';
import {
  DEFAULT_CATCH_PRESETS, editorPresets, effectiveBallId, restoredPresets, sanitizePresets, withoutRemovedPresets, type TmcCatchPreset,
} from '../../shared/smartCatch/TmcCatchPresets';
import type {
  TmcPresetEditorState, TmcRegisterInventoryResult, TmcSmartCatchState, TmcThrowBallRequest,
} from '../../shared/smartCatch/TmcSmartCatchModels';
import type { TmcPokemonCatalog, TmcPokemonEntry } from './TmcPokemonCatalog';
import type { TmcInventoryReadResult } from './readPcgInventory';
import { displayCounts, type TmcSmartCatchStore } from './TmcSmartCatchStore';

type Account = { readonly profileId: string; readonly username: string };

/**
 * Owns Smart Catch state: the active spawn, each account's buddy and inventory.
 *
 * It only observes and recommends. Nothing here sends a chat or PCG command;
 * the one command path is the user's click in the panel, through chat IPC
 * (see `registerSmartCatchIpcHandlers`).
 *
 * The spawn is global, as on Android: PCG announces the same spawn in every
 * channel, so it is read from any channel TMC's live chat receives.
 */
export class TmcSmartCatchService {
  private spawn: (TmcSpawn & { readonly key: string }) | null = null;

  constructor(
    private readonly catalog: TmcPokemonCatalog,
    private readonly store: TmcSmartCatchStore,
    private readonly accounts: () => readonly Account[],
    private readonly readInventory: (profileId: string) => Promise<TmcInventoryReadResult>,
    private readonly onChanged: () => void,
    private readonly now: () => number = Date.now,
  ) {}

  /** Reads spawn and buddy announcements from PCG's bot in live chat. */
  async observeChatMessage(message: TmcLiveChatMessage): Promise<void> {
    if (message.username.toLowerCase() !== PCG_BOT_LOGIN) return;
    const spawnName = parseSpawnMessage(message.text);
    if (spawnName) {
      this.observeSpawn(spawnName, message.timestampMs);
      return;
    }
    const buddy = parseBuddyMessage(withoutTwitchEmotes(message));
    if (!buddy) return;
    const account = this.accounts().find((candidate) => candidate.username.toLowerCase() === buddy.login);
    if (!account) return;
    const entry = findPokemonIn(this.catalog, buddy.name);
    await this.store.saveBuddy(account.profileId, {
      name: entry?.name ?? buddy.name, types: entry?.types ?? [], level: buddy.level, updatedAtMs: this.now(),
    });
    this.onChanged();
  }

  private observeSpawn(rawName: string, seenAtMs: number): void {
    const nowMs = this.now();
    const entry = this.catalog.find(rawName);
    const key = normalizePokemonName(entry?.name ?? rawName);
    const accepted = shouldReplaceSpawn(this.spawn, { key, seenAtMs }, nowMs);
    if (accepted === null) return;
    this.spawn = {
      key,
      name: entry?.name ?? rawName,
      types: entry?.types ?? [],
      weightKg: entry?.weightKg ?? null,
      baseSpeed: entry?.baseSpeed ?? null,
      baseHp: entry?.baseHp ?? null,
      evolvesTwice: entry?.evolvesTwice ?? null,
      seenAtMs: accepted,
    };
    this.onChanged();
  }

  /** Panel state for one account; the spawn counts only inside its 90-second window. */
  async getState(profileId: string): Promise<TmcSmartCatchState> {
    const nowMs = this.now();
    const profile = await this.store.getProfile(profileId);
    const spawn = this.spawn && nowMs - this.spawn.seenAtMs < SPAWN_WINDOW_MS ? this.spawn : null;
    const saved = withoutRemovedPresets(profile.presets ?? DEFAULT_CATCH_PRESETS).filter((preset) => preset.command.length > 0);
    const enabled = saved.filter((preset) => preset.enabled)
      .map((preset) => ({ id: preset.id, label: preset.label, ballId: effectiveBallId(preset) }));
    const rows = buildPanelRows(spawn, profile.buddy, displayCounts(profile), enabled, nowMs);
    return {
      profileId,
      spawn: spawn ? { name: spawn.name, types: spawn.types, known: spawn.types.length > 0, seenAtMs: spawn.seenAtMs,
        endsAtMs: spawn.seenAtMs + SPAWN_WINDOW_MS } : null,
      buddy: profile.buddy ? { name: profile.buddy.name, types: profile.buddy.types } : null,
      smart: rows.smart,
      presets: rows.presets,
      hasSavedPresets: saved.length > 0,
      nowMs,
    };
  }

  /** Registers the inventory shown in this account's PCG Inventory tab. Only ever runs on the user's click. */
  async registerInventory(profileId: string): Promise<TmcRegisterInventoryResult> {
    const result = await this.readInventory(profileId);
    if (result.status !== 'ok') return { status: result.status };
    await this.store.saveInventory(profileId, result.balls, this.now());
    this.onChanged();
    return { status: 'ok' };
  }

  /**
   * The command and ball of a row the user clicked, or null when the row no
   * longer exists. A preset's command is read from the store, never taken from
   * the renderer. The caller sends it once and then calls {@link noteThrown}.
   */
  async throwFor(request: Pick<TmcThrowBallRequest, 'profileId' | 'kind' | 'key'>): Promise<{ command: string; ballId: string | null } | null> {
    if (request.kind === 'smart') {
      const ball = findCatalogBall(request.key);
      return ball ? { command: ball.command, ballId: ball.ballId } : null;
    }
    const preset = (await this.presetsOf(request.profileId)).find((candidate) => candidate.id === request.key);
    return preset && preset.enabled && preset.command ? { command: preset.command, ballId: effectiveBallId(preset) } : null;
  }

  /** The preset editor's list: saved presets plus registered balls, as Android's editor opens. */
  async getPresetEditor(profileId: string): Promise<TmcPresetEditorState> {
    const profile = await this.store.getProfile(profileId);
    const counts = displayCounts(profile);
    return { profileId, presets: editorPresets(profile.presets ?? DEFAULT_CATCH_PRESETS, profile.inventory?.balls ?? []),
      counts: counts ? Object.fromEntries(counts) : null };
  }

  /** Saves the editor's list after validating it. */
  async savePresets(profileId: string, presets: unknown): Promise<void> {
    await this.store.savePresets(profileId, sanitizePresets(presets));
    this.onChanged();
  }

  /** "Restore presets": saves the catalog defaults plus registered balls, as Android does, and returns them. */
  async restorePresets(profileId: string): Promise<TmcPresetEditorState> {
    const profile = await this.store.getProfile(profileId);
    await this.store.savePresets(profileId, restoredPresets(profile.inventory?.balls ?? []));
    this.onChanged();
    return this.getPresetEditor(profileId);
  }

  private async presetsOf(profileId: string): Promise<readonly TmcCatchPreset[]> {
    return withoutRemovedPresets((await this.store.getProfile(profileId)).presets ?? DEFAULT_CATCH_PRESETS);
  }

  /** Adds a purchase after its `!pokeshop` command was sent. */
  async noteBought(profileId: string, ballId: string, quantity: number): Promise<void> {
    await this.store.noteBought(profileId, ballId, quantity);
    this.onChanged();
  }

  /** Counts one thrown ball after its command was sent (the basic catch spends Poké, then Premier). */
  async noteThrown(profileId: string, ballId: string | null): Promise<void> {
    if (!ballId) return;
    let spent: string | null = ballId;
    if (ballId === BALL_ID_BASIC_CATCH) spent = basicCatchSpends(displayCounts(await this.store.getProfile(profileId)));
    if (!spent) return;
    await this.store.noteThrown(profileId, spent);
    this.onChanged();
  }
}

/** The message text with Twitch emotes removed: PCG can put channel emotes next to the buddy's name. */
function withoutTwitchEmotes(message: TmcLiveChatMessage): string {
  if (!message.fragments) return message.text;
  return message.fragments.map((fragment) => fragment.kind === 'text' ? fragment.text : ' ').join('');
}

/** Most words a buddy text may carry around the name that are tried. */
const MAX_NAME_WORDS = 8;

/**
 * The Pokémon named in a buddy text that may still carry emote words the chat
 * did not mark (third-party emotes): the whole text first, then the longest run
 * of words that names a Pokémon, leftmost first.
 */
function findPokemonIn(catalog: TmcPokemonCatalog, text: string): TmcPokemonEntry | null {
  const whole = catalog.find(text);
  if (whole) return whole;
  const words = text.split(' ').slice(0, MAX_NAME_WORDS);
  for (let length = words.length - 1; length > 0; length -= 1) {
    for (let start = 0; start + length <= words.length; start += 1) {
      const entry = catalog.find(words.slice(start, start + length).join(' '));
      if (entry) return entry;
    }
  }
  return null;
}
