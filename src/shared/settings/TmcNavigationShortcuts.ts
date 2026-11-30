/** Navigation actions that can be bound to keys. */
export const TMC_NAVIGATION_ACTIONS = ['previousAccount', 'nextAccount', 'previousChannel', 'nextChannel'] as const;
export type TmcNavigationAction = (typeof TMC_NAVIGATION_ACTIONS)[number];

/**
 * Up to two key bindings per action. A binding is a physical key
 * (`KeyboardEvent.code`) with optional modifiers, written `Ctrl+Alt+Shift+Meta+Code`
 * in that order, for example `Alt+ArrowLeft`.
 */
export type TmcNavigationShortcuts = { readonly [action in TmcNavigationAction]: readonly string[] };

export const MAX_BINDINGS_PER_ACTION = 2;

/**
 * Plain arrows work when no text field or list has the keyboard; Alt+arrows
 * work everywhere, like Chatterino's default Alt+arrow split navigation.
 */
export const DEFAULT_NAVIGATION_SHORTCUTS: TmcNavigationShortcuts = {
  previousAccount: ['ArrowLeft', 'Alt+ArrowLeft'],
  nextAccount: ['ArrowRight', 'Alt+ArrowRight'],
  previousChannel: ['ArrowUp', 'Alt+ArrowUp'],
  nextChannel: ['ArrowDown', 'Alt+ArrowDown'],
};

const BINDING = /^(Ctrl\+)?(Alt\+)?(Shift\+)?(Meta\+)?([A-Z][A-Za-z0-9]{0,23})$/;
/** Keys that only modify another key cannot be bound on their own. */
const MODIFIER_CODES = /^(Control|Alt|Shift|Meta|OS)(Left|Right)?$/;

/** Whether a binding has no Ctrl, Alt or Meta, so it would also type or move a caret. */
export function isPlainBinding(binding: string): boolean {
  return !/(^|\+)(Ctrl|Alt|Meta)\+/.test(binding);
}

/** Builds the binding a keyboard event would match, or null for a lone modifier key. */
export function bindingFromKeyEvent(event: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>): string | null {
  if (!event.code || MODIFIER_CODES.test(event.code)) return null;
  const binding = `${event.ctrlKey ? 'Ctrl+' : ''}${event.altKey ? 'Alt+' : ''}${event.shiftKey ? 'Shift+' : ''}${event.metaKey ? 'Meta+' : ''}${event.code}`;
  return BINDING.test(binding) ? binding : null;
}

/** Validates a complete shortcut set: known actions, well-formed and non-duplicated bindings. */
export function isNavigationShortcuts(value: unknown): value is TmcNavigationShortcuts {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = new Map<string, unknown>(Object.entries(value));
  if (entries.size !== TMC_NAVIGATION_ACTIONS.length || !TMC_NAVIGATION_ACTIONS.every((action) => entries.has(action))) return false;
  const seen = new Set<string>();
  for (const action of TMC_NAVIGATION_ACTIONS) {
    const bindings = entries.get(action);
    if (!Array.isArray(bindings) || bindings.length > MAX_BINDINGS_PER_ACTION) return false;
    for (const binding of bindings) {
      if (typeof binding !== 'string' || !BINDING.test(binding) || MODIFIER_CODES.test(binding.split('+').at(-1) ?? '') || seen.has(binding)) return false;
      seen.add(binding);
    }
  }
  return true;
}

/** Saved shortcuts, or the defaults when nothing valid was saved. */
export function readNavigationShortcuts(value: unknown): TmcNavigationShortcuts {
  if (!isNavigationShortcuts(value)) return DEFAULT_NAVIGATION_SHORTCUTS;
  return {
    previousAccount: [...value.previousAccount],
    nextAccount: [...value.nextAccount],
    previousChannel: [...value.previousChannel],
    nextChannel: [...value.nextChannel],
  };
}

const ARROW_LABELS = new Map([['ArrowLeft', '←'], ['ArrowRight', '→'], ['ArrowUp', '↑'], ['ArrowDown', '↓']]);

/** Human-readable label for a binding, for example `Alt + ←`. */
export function describeBinding(binding: string): string {
  const parts = binding.split('+');
  const code = parts.pop() ?? '';
  const key = ARROW_LABELS.get(code) ?? code.replace(/^Key(?=[A-Z]$)/, '').replace(/^Digit(?=\d$)/, '').replace(/^Numpad/, 'Num ');
  return [...parts, key].join(' + ');
}
