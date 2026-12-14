/**
 * Defines the Inter-Process Communication channel names used by TMC Desktop.
 *
 * Keeping channel names in one shared file avoids typo-prone string literals
 * across the main process, preload bridge, and renderer.
 */
export const TMC_IPC_CHANNELS = {
  /**
   * Diagnostic ping from the renderer to the main process.
   */
  appPing: 'tmc:app:ping',
  WELCOME_START: 'tmc:welcome:start',
  WELCOME_GET: 'tmc:welcome:get',
  WELCOME_CHECK: 'tmc:welcome:check',
  WELCOME_CHANGED: 'tmc:welcome:changed',
  SMART_CATCH_GET: 'tmc:smart-catch:get',
  SMART_CATCH_REGISTER_INVENTORY: 'tmc:smart-catch:register-inventory',
  SMART_CATCH_THROW: 'tmc:smart-catch:throw',
  SMART_CATCH_BUY: 'tmc:smart-catch:buy',
  SMART_CATCH_GET_PRESETS: 'tmc:smart-catch:get-presets',
  SMART_CATCH_SAVE_PRESETS: 'tmc:smart-catch:save-presets',
  SMART_CATCH_RESTORE_PRESETS: 'tmc:smart-catch:restore-presets',
  SMART_CATCH_REQUEST_BUDDY: 'tmc:smart-catch:request-buddy',
  SMART_CATCH_CHANGED: 'tmc:smart-catch:changed',
  EMOTE_CATALOG: 'tmc:emotes:catalog',
  CHAT_USER_COLORS: 'tmc:chat:user-colors',
  CHAT_OPEN_LINK: 'tmc:chat:open-link',
  CHAT_BADGES: 'tmc:chat:badges',
  PLAYER_OPEN: 'tmc:player:open',
  PLAYER_STATUS: 'tmc:player:status',
  PLAYER_CHANGED: 'tmc:player:changed',
  PLAYER_LAYOUT: 'tmc:player:layout',
  PLAYER_MODE: 'tmc:player:mode',
  PLAYER_CLOSE: 'tmc:player:close',
  PLAYER_OCCLUDE: 'tmc:player:occlude',
  SETTINGS_SET_CHAT_APPEARANCE: 'tmc:settings:set-chat-appearance',
  SETTINGS_SET_NAVIGATION_SHORTCUTS: 'tmc:settings:set-navigation-shortcuts',

  /**
   * Loads cached Twitch chat history from the TMC backend.
   */
  backendLoadHistory: 'tmc:backend:load-history',

  /**
   * Loads non-secret local desktop settings.
   */
  settingsGet: 'tmc:settings:get',

  /**
   * Updates the current Twitch channel in local desktop settings.
   */
  settingsSetCurrentChannel: 'tmc:settings:set-current-channel',

  /**
   * Reads current authentication status.
   */
  authGetStatus: 'tmc:auth:get-status',

  /**
   * Reads current authentication session without exposing secret tokens.
   */
  authGetSession: 'tmc:auth:get-session',

  /**
   * Opens the external Twitch OAuth flow.
   */
  authOpenTwitchLogin: 'tmc:auth:open-twitch-login',

  /**
   * Finalizes the Twitch OAuth login token in the main process.
   */
  authFinalizeTwitchLogin: 'tmc:auth:finalize-twitch-login',

  /**
   * Alias for the auth open Twitch login IPC channel name.
   */
  AUTH_OPEN_TWITCH_LOGIN: 'tmc:auth:open-twitch-login',

  /**
   * Alias for the auth finalize Twitch login IPC channel name.
   */
  AUTH_FINALIZE_TWITCH_LOGIN: 'tmc:auth:finalize-twitch-login',

  /**
   * Alias for the auth get session IPC channel name.
   */
  AUTH_GET_SESSION: 'tmc:auth:get-session',

  /**
   * Alias for the auth get status IPC channel name.
   */
  AUTH_GET_STATUS: 'tmc:auth:get-status',

  /**
   * Alias for the settings get IPC channel name.
   */
  SETTINGS_GET: 'tmc:settings:get',

  /**
   * Alias for the settings set current channel IPC channel name.
   */
  SETTINGS_SET_CURRENT_CHANNEL: 'tmc:settings:set-current-channel',
  /**
   * Lists saved desktop Twitch accounts without secrets.
   */
  ACCOUNT_LIST: 'tmc:account:list',

  /**
   * Reads the active desktop Twitch account without secrets.
   */
  ACCOUNT_GET_ACTIVE: 'tmc:account:get-active',

  /**
   * Sets the active desktop Twitch account.
   */
  ACCOUNT_SET_ACTIVE: 'tmc:account:set-active',

  /**
   * Removes a saved desktop account from this device only.
   */
  ACCOUNT_REMOVE_LOCAL: 'tmc:accounts:remove-local',
  /**
   * Reads channel state for the active account.
   */
  ACCOUNT_CHANNELS_GET_ACTIVE_STATE: 'tmc:account-channels:get-active-state',

  /**
   * Sets the last channel for the active account.
   */
  ACCOUNT_CHANNELS_SET_LAST: 'tmc:account-channels:set-last',

  /**
   * Adds a recent channel for the active account.
   */
  ACCOUNT_CHANNELS_ADD_RECENT: 'tmc:account-channels:add-recent',

  /**
   * Toggles a favorite channel for the active account.
   */
  ACCOUNT_CHANNELS_TOGGLE_FAVORITE: 'tmc:account-channels:toggle-favorite',

  /**
   * Reads which favorite, followed and recent channels of the active account are live.
   */
  ACCOUNT_CHANNELS_GET_DIRECTORY: 'tmc:account-channels:get-directory',

  /**
   * Searches Twitch channels for the channel box suggestions.
   */
  ACCOUNT_CHANNELS_SEARCH: 'tmc:account-channels:search',

  /**
   * Connects the manual live Twitch chat client.
   */
  CHAT_CONNECT_LIVE: 'tmc:chat:connect-live',

  /**
   * Disconnects the manual live Twitch chat client.
   */
  CHAT_DISCONNECT_LIVE: 'tmc:chat:disconnect-live',

  /**
   * Sends one explicit user-authored Twitch chat message.
   */
  CHAT_SEND_MESSAGE: 'tmc:chat:send-message',

  /**
   * Reads the current live Twitch chat connection status.
   */
  CHAT_GET_STATUS: 'tmc:chat:get-status',

  /**
   * Activates the passive PCG desktop panel for account/channel.
   */
  PCG_ACTIVATE: 'tmc:pcg:activate',

  /**
   * Reads the passive PCG desktop panel status.
   */
  PCG_GET_STATUS: 'tmc:pcg:get-status',

  /**
   * Emits passive PCG desktop panel status changes.
   */
  PCG_STATUS_CHANGED: 'tmc:pcg:status-changed',

  /**
   * Applies renderer-measured bounds to the passive PCG WebContentsView.
   */
  PCG_SET_BOUNDS: 'tmc:pcg:set-bounds',

  /**
   * Hides the passive PCG WebContentsView without destroying its session.
   */
  PCG_HIDE_VIEW: 'tmc:pcg:hide-view',

  /**
   * Opens a manual Twitch web login window in the active PCG partition.
   */
  PCG_OPEN_TWITCH_LOGIN: 'tmc:pcg:open-twitch-login',

  /**
   * Opens the active PCG popout in a separate manual window.
   */
  PCG_OPEN_DETACHED_WINDOW: 'tmc:pcg:open-detached-window',

  /**
   * Signs the shown PCG account out of its Twitch web session (PCG and video).
   */
  PCG_SIGN_OUT_TWITCH: 'tmc:pcg:sign-out-twitch',

  /**
   * Emits a live Twitch chat message to subscribed renderer code.
   */
  CHAT_LIVE_MESSAGE: 'tmc:chat:live-message',

  /**
   * Emits live Twitch chat connection status changes.
   */
  CHAT_STATUS_CHANGED: 'tmc:chat:status-changed',
} as const;
