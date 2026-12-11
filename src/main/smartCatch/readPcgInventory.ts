import { session as electronSession, webContents as electronWebContents } from 'electron';
import type { WebFrameMain } from 'electron';
import { ballIdFromName } from '../../shared/smartCatch/TmcSmartCatch';

/**
 * Reads the Poké Ball counts shown on PCG's Inventory tab, for one account.
 *
 * The page script below only reads the DOM and returns plain data; it is run by
 * the main process in PCG's extension frame (`*.ext-twitch.tv`, never
 * `supervisor.`), so the remote page gets no channel to TMC. Its selectors are
 * those of the Android probe `pcg_probe_inventory.js` (TwitchMiniChat f113c9b):
 * a heading reading exactly "Ball", the `.item-grid` after it, and in each
 * `.item-entry-button.text-center.item-card` the `__name` and `__amount`.
 *
 * Deliberately stricter than Android in one point: without the "Ball" heading
 * the read fails instead of falling back to the first `.item-grid`. Android can
 * fall back because a separate tab scout confirms the Inventory tab; here the
 * heading is that confirmation.
 *
 * The page's answer is untrusted: names must end in "ball", counts must be
 * integers in range, the list is bounded, and ball ids are derived here.
 */
const READ_INVENTORY_SCRIPT = `(() => {
  const text = (node, max) => String((node && (node.innerText || node.textContent)) || '').replace(/\\s+/g, ' ').trim().slice(0, max);
  const heading = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6,.category-heading')).find((node) => /^ball$/i.test(text(node, 80)));
  if (!heading) return { status: 'no_ball_section' };
  let grid = heading.nextElementSibling;
  while (grid && !(grid.matches && grid.matches('.item-grid'))) grid = grid.nextElementSibling;
  if (!grid) return { status: 'no_ball_section' };
  const balls = Array.from(grid.querySelectorAll('.item-entry-button.text-center.item-card')).map((card) => ({
    name: text(card.querySelector('.item-entry-button__name'), 80),
    amount: text(card.querySelector('.item-entry-button__amount'), 40),
  }));
  return { status: 'ok', balls };
})()`;

const MAX_BALL_TYPES = 64;
const MAX_BALL_COUNT = 1_000_000;
const SETTLE_DELAY_MS = 1_500;

export type TmcInventoryBall = { readonly ballId: string; readonly name: string; readonly count: number };

export type TmcInventoryReadResult =
  | { readonly status: 'ok'; readonly balls: readonly TmcInventoryBall[] }
  | { readonly status: 'no_pcg' | 'no_ball_section' | 'empty' | 'unstable' | 'invalid' };

/** Validates the page's answer. Exported for tests. @testseam */
export function readInventoryAnswer(answer: unknown): TmcInventoryReadResult {
  if (!answer || typeof answer !== 'object') return { status: 'invalid' };
  const { status, balls } = answer as { status?: unknown; balls?: unknown };
  if (status === 'no_ball_section') return { status: 'no_ball_section' };
  if (status !== 'ok' || !Array.isArray(balls) || balls.length > MAX_BALL_TYPES) return { status: 'invalid' };
  const byId = new Map<string, TmcInventoryBall>();
  for (const item of balls as unknown[]) {
    if (!item || typeof item !== 'object') return { status: 'invalid' };
    const { name, amount } = item as { name?: unknown; amount?: unknown };
    if (typeof name !== 'string' || typeof amount !== 'string') return { status: 'invalid' };
    const cleanName = name.replace(/\s+/g, ' ').trim();
    if (!/ball$/i.test(cleanName) || cleanName.length > 80) continue;
    if (!/^\d{1,7}$/.test(amount.trim())) continue;
    const count = Number(amount.trim());
    if (count > MAX_BALL_COUNT) return { status: 'invalid' };
    const ballId = ballIdFromName(cleanName);
    if (!ballId || byId.has(ballId)) return { status: 'invalid' };
    byId.set(ballId, { ballId, name: /^poke ball$/i.test(cleanName) ? 'Poké Ball' : cleanName, count });
  }
  if (byId.size === 0) return { status: 'empty' };
  return { status: 'ok', balls: [...byId.values()].sort((left, right) => left.name.localeCompare(right.name)) };
}

const sameBalls = (left: readonly TmcInventoryBall[], right: readonly TmcInventoryBall[]): boolean =>
  left.length === right.length && left.every((ball, index) => ball.ballId === right[index]?.ballId && ball.count === right[index]?.count);

function isPcgExtensionFrame(frame: WebFrameMain): boolean {
  try {
    const { protocol, hostname } = new URL(frame.url);
    return protocol === 'https:' && hostname.endsWith('.ext-twitch.tv') && !hostname.startsWith('supervisor.');
  } catch {
    return false;
  }
}

/** PCG extension frames in every page of this account's web session (panel, detached window, popouts). */
function pcgFramesForPartition(partition: string): WebFrameMain[] {
  const accountSession = electronSession.fromPartition(partition);
  return electronWebContents.getAllWebContents()
    .filter((contents) => !contents.isDestroyed() && contents.session === accountSession)
    .flatMap((contents) => contents.mainFrame.framesInSubtree)
    .filter(isPcgExtensionFrame);
}

async function readOnce(partition: string): Promise<TmcInventoryReadResult> {
  const frames = pcgFramesForPartition(partition);
  if (frames.length === 0) return { status: 'no_pcg' };
  let best: TmcInventoryReadResult = { status: 'no_ball_section' };
  for (const frame of frames) {
    let answer: unknown;
    try {
      answer = await frame.executeJavaScript(READ_INVENTORY_SCRIPT);
    } catch {
      continue;
    }
    const result = readInventoryAnswer(answer);
    if (result.status === 'ok') return result;
    if (result.status === 'invalid' || result.status === 'empty') best = result;
  }
  return best;
}

/**
 * Reads twice, `SETTLE_DELAY_MS` apart, and accepts only identical answers, so a
 * grid that is still rendering is not registered half-loaded (Android waits for
 * the DOM to settle for the same reason).
 */
export async function readPcgInventory(partition: string,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))): Promise<TmcInventoryReadResult> {
  const first = await readOnce(partition);
  if (first.status !== 'ok') return first;
  await wait(SETTLE_DELAY_MS);
  const second = await readOnce(partition);
  if (second.status !== 'ok') return second;
  return sameBalls(first.balls, second.balls) ? second : { status: 'unstable' };
}
