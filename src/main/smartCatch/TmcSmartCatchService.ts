import type { TmcLiveChatMessage } from '../../shared/chat/TmcChatModels';
import {
  BALL_ID_BASIC_CATCH, PCG_BOT_LOGIN, SPAWN_WINDOW_MS, basicCatchSpends, buildSmartCatchRows, findCatalogBall,
  normalizePokemonName, parseBuddyMessage, parseSpawnMessage, shouldReplaceSpawn,
  type TmcSpawn,
} from '../../shared/smartCatch/TmcSmartCatch';
import type { TmcSmartCatchState, TmcRegisterInventoryResult } from '../../shared/smartCatch/TmcSmartCatchModels';
import type { TmcPokemonCatalog } from './TmcPokemonCatalog';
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
    const buddy = parseBuddyMessage(message.text);
    if (!buddy) return;
    const account = this.accounts().find((candidate) => candidate.username.toLowerCase() === buddy.login);
    if (!account) return;
    const entry = this.catalog.find(buddy.name);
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
    const rows = buildSmartCatchRows(spawn, profile.buddy, displayCounts(profile), nowMs);
    return {
      profileId,
      spawn: spawn ? { name: spawn.name, types: spawn.types, known: spawn.types.length > 0, seenAtMs: spawn.seenAtMs,
        endsAtMs: spawn.seenAtMs + SPAWN_WINDOW_MS } : null,
      inventoryRegisteredAtMs: profile.inventory?.registeredAtMs ?? null,
      buddy: profile.buddy ? { name: profile.buddy.name, types: profile.buddy.types } : null,
      smart: rows.smart,
      standard: rows.standard,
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
   * The command for a ball the user chose, or null for an unknown ball. The
   * caller sends it once, on that click, and then calls {@link noteThrown}.
   */
  commandFor(ballId: string): string | null {
    return findCatalogBall(ballId)?.command ?? null;
  }

  /** Adds a purchase after its `!pokeshop` command was sent. */
  async noteBought(profileId: string, ballId: string, quantity: number): Promise<void> {
    await this.store.noteBought(profileId, ballId, quantity);
    this.onChanged();
  }

  /** Counts one thrown ball after its command was sent (the basic catch spends Poké, then Premier). */
  async noteThrown(profileId: string, ballId: string): Promise<void> {
    let spent: string | null = ballId;
    if (ballId === BALL_ID_BASIC_CATCH) spent = basicCatchSpends(displayCounts(await this.store.getProfile(profileId)));
    if (!spent) return;
    await this.store.noteThrown(profileId, spent);
    this.onChanged();
  }
}
