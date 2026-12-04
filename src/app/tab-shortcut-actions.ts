import { PANE_SIDES } from '@/features/tabs/model/tab-layout';
import type { TabLayoutAction } from '@/features/tabs/model/tab-layout';
import { SHORTCUT_IDS, matchShortcut, tabTargetOfKey } from './app-shortcuts';
import type { ShortcutId, ShortcutKeyEvent } from './app-shortcuts';

/**
 * The tab layout action a tab or split shortcut dispatches (`key` is the
 * pressed `KeyboardEvent.key`: `switchTab` reads the digit), or `null` for
 * shortcuts that do something else.
 */
export function tabLayoutActionOf(
  id: ShortcutId,
  key: string
): TabLayoutAction | null {
  switch (id) {
    case SHORTCUT_IDS.switchTab: {
      const target = tabTargetOfKey(key);
      if (target === null) {
        return null;
      }
      return target.kind === 'last'
        ? { type: 'activateLastTab' }
        : { type: 'activateIndex', index: target.index };
    }
    case SHORTCUT_IDS.nextTab:
      return { type: 'activateAdjacentTab', offset: 1 };
    case SHORTCUT_IDS.previousTab:
      return { type: 'activateAdjacentTab', offset: -1 };
    case SHORTCUT_IDS.reopenClosedTab:
      return { type: 'reopenClosedTab' };
    case SHORTCUT_IDS.focusLeftPane:
      return { type: 'focusPaneSide', side: PANE_SIDES.start };
    case SHORTCUT_IDS.focusRightPane:
      return { type: 'focusPaneSide', side: PANE_SIDES.end };
    case SHORTCUT_IDS.moveTabLeft:
      return { type: 'moveActiveTabToSide', side: PANE_SIDES.start };
    case SHORTCUT_IDS.moveTabRight:
      return { type: 'moveActiveTabToSide', side: PANE_SIDES.end };
    default:
      return null;
  }
}

/** The tab layout action a keydown dispatches, or `null` (also while composing). */
export function tabLayoutActionOfKeyEvent(
  event: ShortcutKeyEvent,
  isMac: boolean
): TabLayoutAction | null {
  const id = matchShortcut(event, isMac);
  return id === null ? null : tabLayoutActionOf(id, event.key);
}
