const assert = require('node:assert/strict');
const { test } = require('node:test');
const { TmcChatScrollController } = require('../.test-build/renderer/chat/TmcChatScrollController.js');

class ChatViewport extends EventTarget {
  constructor() { super(); this.scrollHeight = 1000; this.clientHeight = 400; this.position = 0; this.ownerDocument = new EventTarget(); }
  get scrollTop() { return this.position; }
  set scrollTop(value) { this.position = Math.max(0, Math.min(value, this.scrollHeight - this.clientHeight)); }
}

/** Frames run only when a test calls run(), like animation frames between tasks. */
function manualFrames() {
  let next = 1;
  const pending = new Map();
  return {
    request(callback) { pending.set(next, callback); return next++; },
    cancel(handle) { pending.delete(handle); },
    run() {
      for (let guard = 0; pending.size; guard++) {
        assert.ok(guard < 10, 'following settles within a few frames');
        const callbacks = [...pending.values()];
        pending.clear();
        for (const callback of callbacks) callback();
      }
    },
    get pending() { return pending.size; },
  };
}

test('opening and closing an integrated panel keeps a following chat at the latest message', () => {
  const chat = new ChatViewport();
  const frames = manualFrames();
  const button = new EventTarget();
  const controller = new TmcChatScrollController(chat, button, frames);
  controller.handleInitialHistoryLoaded();
  assert.equal(chat.scrollTop, 600);
  chat.clientHeight = 200;
  controller.notifyViewportChanged();
  frames.run();
  assert.equal(chat.scrollTop, 800);
  chat.clientHeight = 400;
  controller.notifyViewportChanged();
  frames.run();
  assert.equal(chat.scrollTop, 600);
  controller.destroy();
});

test('resizing chat for the emote panel does not pull a reader away from older messages', () => {
  const chat = new ChatViewport();
  const frames = manualFrames();
  const button = new EventTarget();
  const controller = new TmcChatScrollController(chat, button, frames);
  controller.handleInitialHistoryLoaded();
  frames.run();
  chat.dispatchEvent(new Event('wheel'));
  chat.scrollTop = 100;
  chat.dispatchEvent(new Event('scroll'));
  controller.notifyMessagesAppended();
  assert.equal(button.hidden, false);
  chat.clientHeight = 200;
  controller.notifyViewportChanged();
  assert.equal(chat.scrollTop, 100);
  assert.equal(button.hidden, false);
  chat.clientHeight = 400;
  controller.notifyViewportChanged();
  assert.equal(chat.scrollTop, 100);
  controller.destroy();
});

test('explicit mention navigation pauses following and retains the existing new-message indicator owner', () => {
  const chat = new ChatViewport();
  const frames = manualFrames();
  const button = new EventTarget();
  const controller = new TmcChatScrollController(chat, button, frames);
  controller.handleInitialHistoryLoaded();
  let focused = false;
  controller.revealMessage({
    scrollIntoView(options) { assert.equal(options.block, 'center'); chat.scrollTop = 100; },
    focus(options) { assert.equal(options.preventScroll, true); focused = true; },
  });
  assert.equal(focused, true);
  controller.notifyMessagesAppended();
  assert.equal(chat.scrollTop, 100);
  assert.equal(button.hidden, false);
  controller.destroy();
});

test('a near-bottom reveal ignores its queued scroll event until the reader moves or jumps', () => {
  const chat = new ChatViewport();
  const frames = manualFrames();
  const button = new EventTarget();
  const controller = new TmcChatScrollController(chat, button, frames);
  controller.handleInitialHistoryLoaded();
  controller.revealMessage({ scrollIntoView() { chat.scrollTop = 580; }, focus() {} });
  chat.dispatchEvent(new Event('scroll'));
  controller.notifyMessagesAppended();
  assert.equal(chat.scrollTop, 580);
  assert.equal(button.hidden, false);
  chat.scrollTop = 590;
  chat.dispatchEvent(new Event('scroll'));
  controller.notifyMessagesAppended();
  frames.run();
  assert.equal(chat.scrollTop, 600);
  assert.equal(button.hidden, true);
  controller.revealMessage({ scrollIntoView() { chat.scrollTop = 580; }, focus() {} });
  button.dispatchEvent(new Event('click'));
  controller.notifyMessagesAppended();
  frames.run();
  assert.equal(chat.scrollTop, 600);
  controller.destroy();
});

test('a follower scrolls once per frame however many rows arrive, and settles estimated heights', () => {
  const chat = new ChatViewport();
  const frames = manualFrames();
  const button = new EventTarget();
  const controller = new TmcChatScrollController(chat, button, frames);
  controller.handleInitialHistoryLoaded();
  frames.run();
  let heightReads = 0;
  let height = 1000;
  Object.defineProperty(chat, 'scrollHeight', { get() { heightReads++; return height; } });
  for (let index = 0; index < 50; index++) { height += 20; controller.notifyMessagesAppended(); }
  assert.equal(heightReads, 0, 'appending rows does not lay out the list');
  assert.equal(frames.pending, 1, 'one frame is scheduled for all appended rows');
  frames.run();
  assert.equal(chat.scrollTop, height - chat.clientHeight);
  // A new row is laid out with its estimated height, and turns out taller
  // once it is shown at the bottom.
  height += 20;
  controller.notifyMessagesAppended();
  let grew = false;
  const original = Object.getOwnPropertyDescriptor(ChatViewport.prototype, 'scrollTop');
  Object.defineProperty(chat, 'scrollTop', {
    get() { return original.get.call(this); },
    set(value) { original.set.call(this, value); if (!grew) { grew = true; height += 30; } },
  });
  frames.run();
  assert.equal(chat.scrollTop, height - chat.clientHeight, 'following repeats until the height is stable');
  assert.equal(button.hidden, true);
  controller.destroy();
});

test('content changes never stop following; only the reader scrolling does', () => {
  const chat = new ChatViewport();
  const frames = manualFrames();
  const button = new EventTarget();
  const controller = new TmcChatScrollController(chat, button, frames);
  controller.handleInitialHistoryLoaded();
  frames.run();
  // Rows arrive and a late scroll event sees the list 300px above the new bottom.
  chat.scrollHeight = 1300;
  chat.dispatchEvent(new Event('scroll'));
  controller.notifyMessagesAppended();
  frames.run();
  assert.equal(chat.scrollTop, 900, 'still following');
  // The reader wheels up: following stops and new rows only count.
  chat.dispatchEvent(new Event('wheel'));
  chat.scrollTop = 500;
  chat.dispatchEvent(new Event('scroll'));
  chat.scrollHeight = 1400;
  controller.notifyMessagesAppended();
  frames.run();
  assert.equal(chat.scrollTop, 500);
  assert.equal(button.hidden, false);
  assert.equal(button.textContent, '1 new message');
  // Dragging the scrollbar back to the bottom resumes following.
  chat.dispatchEvent(new Event('pointerdown'));
  chat.scrollTop = 1000;
  chat.dispatchEvent(new Event('scroll'));
  chat.ownerDocument.dispatchEvent(new Event('pointerup'));
  assert.equal(button.hidden, true);
  chat.scrollHeight = 1450;
  controller.notifyMessagesAppended();
  frames.run();
  assert.equal(chat.scrollTop, 1050);
  controller.destroy();
});
