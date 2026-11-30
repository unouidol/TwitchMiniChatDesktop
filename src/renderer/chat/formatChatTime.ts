/**
 * One formatter for every chat row: constructing an Intl.DateTimeFormat per
 * message was a measurable share of rendering a busy chat.
 */
const CHAT_TIME_FORMAT = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * Formats a timestamp for compact local chat display.
 */
export function formatChatTime(timestampMillis: number): string {
  return CHAT_TIME_FORMAT.format(new Date(timestampMillis));
}
