import { ipcMain } from 'electron';
import { TMC_IPC_CHANNELS } from '../../shared/ipc/IpcChannels';
import type {
  TmcBuyBallRequest, TmcChatCommandRequest, TmcPresetEditorState, TmcRegisterInventoryResult, TmcSmartCatchState, TmcThrowBallRequest,
} from '../../shared/smartCatch/TmcSmartCatchModels';
import { BUDDY_COMMAND, purchaseFor } from '../../shared/smartCatch/TmcSmartCatch';
import type { TmcAccountSessionRegistry } from '../accounts/TmcAccountSessionRegistry';
import type { TmcSmartCatchService } from '../smartCatch/TmcSmartCatchService';
import type { TmcChatIpcController } from './registerChatIpcHandlers';
import { assertLocalRenderer } from './assertLocalRenderer';

const isProfileId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 256;

/**
 * Smart Catch IPC. Every request names the account it was made for and is
 * refused when that is no longer the active account, so a result or a throw is
 * never routed to a newly selected identity.
 */
export function registerSmartCatchIpcHandlers(service: TmcSmartCatchService, accountRegistry: TmcAccountSessionRegistry,
  chatController: TmcChatIpcController): void {
  const assertActive = (profileId: string): void => {
    if (accountRegistry.getActiveSession()?.profileId !== profileId) throw new Error('Smart Catch account changed.');
  };

  ipcMain.handle(TMC_IPC_CHANNELS.SMART_CATCH_GET, async (event, profileId: unknown): Promise<TmcSmartCatchState> => {
    assertLocalRenderer(event);
    if (!isProfileId(profileId)) throw new Error('Invalid Smart Catch request.');
    assertActive(profileId);
    return service.getState(profileId);
  });

  ipcMain.handle(TMC_IPC_CHANNELS.SMART_CATCH_REGISTER_INVENTORY, async (event, profileId: unknown): Promise<TmcRegisterInventoryResult> => {
    assertLocalRenderer(event);
    if (!isProfileId(profileId)) throw new Error('Invalid Smart Catch request.');
    assertActive(profileId);
    return service.registerInventory(profileId);
  });

  ipcMain.handle(TMC_IPC_CHANNELS.SMART_CATCH_THROW, async (event, value: unknown): Promise<void> => {
    assertLocalRenderer(event);
    const request = readThrowRequest(value);
    assertActive(request.profileId);
    const thrown = await service.throwFor(request);
    if (!thrown) throw new Error('This catch preset no longer exists.');
    assertActive(request.profileId);
    // One click, one message: sent once through the composer's own checks, never retried.
    await chatController.sendUserMessage({ profileId: request.profileId, channel: request.channel, text: thrown.command });
    await service.noteThrown(request.profileId, thrown.ballId);
  });

  ipcMain.handle(TMC_IPC_CHANNELS.SMART_CATCH_BUY, async (event, value: unknown): Promise<void> => {
    assertLocalRenderer(event);
    const request = readBuyRequest(value);
    const purchase = purchaseFor(request.ballId, request.quantity);
    if (!purchase) throw new Error('This ball cannot be bought here.');
    assertActive(request.profileId);
    await chatController.sendUserMessage({ profileId: request.profileId, channel: request.channel, text: purchase.command });
    await service.noteBought(request.profileId, purchase.boughtBallId, request.quantity);
  });

  ipcMain.handle(TMC_IPC_CHANNELS.SMART_CATCH_GET_PRESETS, async (event, profileId: unknown): Promise<TmcPresetEditorState> => {
    assertLocalRenderer(event);
    if (!isProfileId(profileId)) throw new Error('Invalid Smart Catch request.');
    assertActive(profileId);
    return service.getPresetEditor(profileId);
  });

  ipcMain.handle(TMC_IPC_CHANNELS.SMART_CATCH_SAVE_PRESETS, async (event, value: unknown): Promise<void> => {
    assertLocalRenderer(event);
    const { profileId, presets } = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
    if (!isProfileId(profileId)) throw new Error('Invalid Smart Catch request.');
    assertActive(profileId);
    await service.savePresets(profileId, presets);
  });

  ipcMain.handle(TMC_IPC_CHANNELS.SMART_CATCH_RESTORE_PRESETS, async (event, profileId: unknown): Promise<TmcPresetEditorState> => {
    assertLocalRenderer(event);
    if (!isProfileId(profileId)) throw new Error('Invalid Smart Catch request.');
    assertActive(profileId);
    return service.restorePresets(profileId);
  });

  ipcMain.handle(TMC_IPC_CHANNELS.SMART_CATCH_REQUEST_BUDDY, async (event, value: unknown): Promise<void> => {
    assertLocalRenderer(event);
    const request = readCommandRequest(value);
    assertActive(request.profileId);
    await chatController.sendUserMessage({ profileId: request.profileId, channel: request.channel, text: BUDDY_COMMAND });
  });
}

function readCommandRequest(value: unknown): TmcChatCommandRequest {
  if (!value || typeof value !== 'object') throw new Error('Invalid Smart Catch request.');
  const { profileId, channel } = value as Record<string, unknown>;
  if (!isProfileId(profileId) || typeof channel !== 'string' || !/^[a-z0-9_-]{1,64}$/.test(channel)) throw new Error('Invalid Smart Catch request.');
  return { profileId, channel };
}

function readBuyRequest(value: unknown): TmcBuyBallRequest {
  const base = readCommandRequest(value);
  const { ballId, quantity } = value as Record<string, unknown>;
  if (typeof ballId !== 'string' || ballId.length > 64 || typeof quantity !== 'number') throw new Error('Invalid Smart Catch request.');
  return { ...base, ballId, quantity };
}

function readThrowRequest(value: unknown): TmcThrowBallRequest {
  const base = readCommandRequest(value);
  const { kind, key } = value as Record<string, unknown>;
  if ((kind !== 'smart' && kind !== 'preset') || typeof key !== 'string' || key.length === 0 || key.length > 80) {
    throw new Error('Invalid Smart Catch request.');
  }
  return { ...base, kind, key };
}
