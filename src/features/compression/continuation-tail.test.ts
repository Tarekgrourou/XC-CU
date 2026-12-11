import { expect, it } from 'vitest';
import { continuationMessage, SNAPSHOT_HEADING } from './snapshot';

it('appends the chosen number of full messages in order after the summary', () => {
  const messages = [
    { role: 'user', text: 'Older' }, { role: 'assistant', text: 'Start here' },
    { role: 'user', text: 'All lines\nStay here' }, { role: 'assistant', text: 'Last' },
    { role: 'assistant', text: SNAPSHOT_HEADING },
  ] as const;
  expect(continuationMessage('Summary', messages, 0)).toBe(continuationMessage('Summary'));
  expect(continuationMessage('Summary', messages, 2)).toContain('User:\nAll lines\nStay here\n\nAssistant:\nLast');
  expect(continuationMessage('Summary', messages, 2)).not.toContain('Start here');
  expect(continuationMessage('Summary', messages, 4)).toContain('User:\nOlder');
  expect(continuationMessage('Summary', messages, 4)).not.toContain(SNAPSHOT_HEADING);
});
