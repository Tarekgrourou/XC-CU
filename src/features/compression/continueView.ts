/* What "Continue in new chat" shows, as plain data (HANDOFF §6.4; boards "Continue in new chat"
 * and "Popup warning, dialog errors"). ContinueDialog.tsx only draws it. Tested in
 * continueView.test.ts. */

import { plural } from '../../shared/format';

// ---- the improve card --------------------------------------------------------------------

/**
 *   idle        the draft, nothing asked yet
 *   waiting     the request is in the message box (or sent); Claude hasn't answered
 *   improved    Claude's snapshot replaced the draft
 *   unreadable  Claude answered, but not in the snapshot format; the draft is unchanged
 *   no-box      Claude's message box wasn't found, so the request was copied instead
 */
export type ImproveState = 'idle' | 'waiting' | 'improved' | 'unreadable' | 'no-box';

export function improveState(s: { noBox: boolean; pending: boolean; unreadable: boolean; improved: boolean }): ImproveState {
  if (s.noBox) return 'no-box';
  if (s.pending) return 'waiting';
  if (s.unreadable) return 'unreadable';
  return s.improved ? 'improved' : 'idle';
}

export interface ImproveCard {
  text: string;
  /** always a secondary button: "Open new chat with summary" is the dialog's one primary */
  button: string;
  /** plain = white, waiting = dashed + spinner, warn = status note, muted = grey note */
  look: 'plain' | 'waiting' | 'warn' | 'muted';
  icon: 'none' | 'spinner' | 'info' | 'copy';
}

export const IMPROVE_CARD: Record<ImproveState, ImproveCard> = {
  idle: {
    text: 'Claude can rewrite this with its decisions and open tasks. Nothing is sent until you press Send.',
    button: 'Improve · 1 reply',
    look: 'plain',
    icon: 'none',
  },
  waiting: {
    text: 'Request placed in the message box. Press Send; the snapshot updates here when Claude replies.',
    button: 'Place again',
    look: 'waiting',
    icon: 'spinner',
  },
  improved: {
    text: 'Ask again to rewrite it from the chat as it is now.',
    button: 'Improve again',
    look: 'plain',
    icon: 'none',
  },
  unreadable: {
    text: 'Claude replied, but not in the snapshot format, so your draft is unchanged. You can try once more or start from the draft.',
    button: 'Try again',
    look: 'warn',
    icon: 'info',
  },
  'no-box': {
    text: 'Couldn’t find Claude’s message box, so the request was copied instead. Paste it into the chat and press Send.',
    button: 'Copy again',
    look: 'muted',
    icon: 'copy',
  },
};

// ---- header ---------------------------------------------------------------

export function continueSubtitle(title: string, messages: number): string {
  return `From "${title || 'Untitled chat'}" · ${plural(messages, 'message')}`;
}
