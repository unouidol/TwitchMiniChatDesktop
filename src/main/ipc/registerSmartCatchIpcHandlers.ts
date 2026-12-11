import { ipcMain } from 'electron';
import { TMC_IPC_CHANNELS } from '../../shared/ipc/IpcChannels';
import type { TmcRegisterInventoryResult, TmcSmartCatchState, TmcThrowBallRequest } from '../../shared/smartCatch/TmcSmartCatchModels';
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
    const command = service.commandFor(request.ballId);
    if (!command) throw new Error('Unknown ball.');
    assertActive(request.profileId);
    // One click, one message: sent once through the composer's own checks, never retried.
    await chatController.sendUserMessage({ profileId: request.profileId, channel: request.channel, text: command });
    await service.noteThrown(request.profileId, request.ballId);
  });
}

function readThrowRequest(value: unknown): TmcThrowBallRequest {
  if (!value || typeof value !== 'object') throw new Error('Invalid Smart Catch request.');
  const { profileId, channel, ballId } = value as Record<string, unknown>;
  if (!isProfileId(profileId) || typeof channel !== 'string' || !/^[a-z0-9_-]{1,64}$/.test(channel)
      || typeof ballId !== 'string' || ballId.length > 64) throw new Error('Invalid Smart Catch request.');
  return { profileId, channel, ballId };
}
