/**
 * Maximum distance from the bottom that still enables automatic scrolling.
 */
const CHAT_BOTTOM_THRESHOLD_PX = 64;

/**
 * How long after a wheel, touch or key input a scroll still counts as the reader's.
 */
const USER_SCROLL_WINDOW_MS = 400;

/** Keys that scroll a focused chat list. */
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

/** Frame scheduling, injectable so tests can run frames explicitly. */
export type TmcFrameScheduler = {
  readonly request: (callback: () => void) => number;
  readonly cancel: (handle: number) => void;
};

/**
 * Coordinates automatic chat scrolling and the pending-message indicator.
 */
export class TmcChatScrollController {
  private shouldAutoScroll = true;
  private followFrame: number | null = null;
  private followedHeight = -1;
  private pointerDown = false;
  private userScrollUntil = 0;
  private newMessageCount = 0;
  private revealedScrollTop: number | null = null;

  private readonly markUserScroll = (): void => {
    this.userScrollUntil = performance.now() + USER_SCROLL_WINDOW_MS;
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (SCROLL_KEYS.has(event.key)) this.markUserScroll();
  };

  private readonly handlePointerDown = (): void => {
    this.pointerDown = true;
  };

  private readonly handlePointerUp = (): void => {
    this.pointerDown = false;
  };

  private readonly handleScroll = (): void => {
    if (this.revealedScrollTop !== null) {
      if (this.chatList.scrollTop === this.revealedScrollTop) return;
      this.revealedScrollTop = null;
    }
    // Scroll events arrive a frame late, after rows appended, pruned or resized
    // in the meantime have moved the bottom. A follower stops following only
    // when the reader scrolled (wheel, touch, keys, scrollbar drag), the way a
    // native chat view leaves the bottom only when its scrollbar is moved.
    if (this.shouldAutoScroll && !this.isUserScrolling()) return;
    this.shouldAutoScroll = this.isNearBottom();

    if (this.shouldAutoScroll) {
      this.clearNewMessageCount();
    }
  };

  private readonly handleJumpToLatest = (): void => {
    this.scrollToLatest();
    this.followLatest();
  };

  /**
   * Creates the controller and binds its scroll and click listeners once.
   */
  constructor(
    private readonly chatList: HTMLElement,
    private readonly jumpToLatestButton: HTMLButtonElement,
    private readonly frames: TmcFrameScheduler = {
      request: (callback) => requestAnimationFrame(callback),
      cancel: (handle) => cancelAnimationFrame(handle),
    },
  ) {
    this.chatList.addEventListener('wheel', this.markUserScroll, { passive: true });
    this.chatList.addEventListener('touchmove', this.markUserScroll, { passive: true });
    this.chatList.addEventListener('keydown', this.handleKeyDown);
    this.chatList.addEventListener('pointerdown', this.handlePointerDown);
    this.chatList.ownerDocument.addEventListener('pointerup', this.handlePointerUp);
    this.chatList.ownerDocument.addEventListener('pointercancel', this.handlePointerUp);
    this.chatList.addEventListener('scroll', this.handleScroll);
    this.jumpToLatestButton.addEventListener('click', this.handleJumpToLatest);
    this.renderIndicator();
  }

  /**
   * Handles messages appended after the initial history render.
   */
  notifyMessagesAppended(messageCount = 1): void {
    if (messageCount <= 0) {
      return;
    }

    if (this.shouldAutoScroll) {
      this.followLatest();
      return;
    }

    this.newMessageCount += messageCount;
    this.renderIndicator();
  }

  /**
   * Finishes an initial history render at the latest message without a count.
   */
  handleInitialHistoryLoaded(): void {
    this.scrollToLatest();
    this.followLatest();
  }

  /** Keep followers at the latest message when an integrated panel changes chat height. */
  notifyViewportChanged(): void {
    if (this.shouldAutoScroll) this.followLatest();
  }

  /** Explicit navigation pauses following through the existing scroll owner. */
  revealMessage(row: HTMLElement): void {
    this.shouldAutoScroll = false;
    row.scrollIntoView({ block: 'center' });
    row.tabIndex = -1;
    row.focus({ preventScroll: true });
    this.revealedScrollTop = this.chatList.scrollTop;
  }

  /**
   * Clears pending state before a channel or account context changes.
   */
  resetForContextChange(): void {
    this.revealedScrollTop = null;
    this.shouldAutoScroll = true;
    this.clearNewMessageCount();
  }

  /**
   * Removes all event listeners owned by this controller.
   */
  destroy(): void {
    if (this.followFrame !== null) this.frames.cancel(this.followFrame);
    this.followFrame = null;
    this.chatList.removeEventListener('wheel', this.markUserScroll);
    this.chatList.removeEventListener('touchmove', this.markUserScroll);
    this.chatList.removeEventListener('keydown', this.handleKeyDown);
    this.chatList.removeEventListener('pointerdown', this.handlePointerDown);
    this.chatList.ownerDocument.removeEventListener('pointerup', this.handlePointerUp);
    this.chatList.ownerDocument.removeEventListener('pointercancel', this.handlePointerUp);
    this.chatList.removeEventListener('scroll', this.handleScroll);
    this.jumpToLatestButton.removeEventListener('click', this.handleJumpToLatest);
  }

  private isUserScrolling(): boolean {
    return this.pointerDown || performance.now() <= this.userScrollUntil;
  }

  private isNearBottom(): boolean {
    const distanceFromBottom =
      this.chatList.scrollHeight -
      this.chatList.clientHeight -
      this.chatList.scrollTop;

    return distanceFromBottom <= CHAT_BOTTOM_THRESHOLD_PX;
  }

  /**
   * Follows the latest message once per frame. Reading scrollHeight lays out
   * the list, so doing it for every appended row or loaded image kept a busy
   * chat's renderer saturated; one read per frame covers all of them.
   *
   * Rows outside the viewport are laid out with an estimated height until they
   * are first shown, so scrolling to the bottom can change the height again in
   * the next frame. Following repeats until the height stays the same.
   */
  private followLatest(): void {
    if (this.followFrame !== null) return;
    this.followFrame = this.frames.request(() => {
      this.followFrame = null;
      if (!this.shouldAutoScroll) return;
      const height = this.chatList.scrollHeight;
      this.scrollToLatest();
      if (height !== this.followedHeight) {
        this.followedHeight = height;
        this.followLatest();
      }
    });
  }

  private scrollToLatest(): void {
    if (this.followFrame !== null) this.frames.cancel(this.followFrame);
    this.followFrame = null;
    this.revealedScrollTop = null;
    this.chatList.scrollTop = this.chatList.scrollHeight;
    this.shouldAutoScroll = true;
    this.clearNewMessageCount();
  }

  private clearNewMessageCount(): void {
    if (this.newMessageCount === 0 && this.jumpToLatestButton.hidden) {
      return;
    }

    this.newMessageCount = 0;
    this.renderIndicator();
  }

  private renderIndicator(): void {
    this.jumpToLatestButton.hidden = this.newMessageCount === 0;
    this.jumpToLatestButton.textContent = this.newMessageCount === 1
      ? '1 new message'
      : `${this.newMessageCount} new messages`;
  }
}
