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

it('keeps artifact links once without fetching or touching other links', () => {
  const publicArtifact = 'https://claude.ai/public/artifacts/0123-abcd';
  const privateArtifact = 'https://claude.ai/artifact/board123';
  const otherLink = 'https://claude.ai/chat/other';
  const messages = [{ role: 'user', text: `${publicArtifact}\n${privateArtifact}\n${publicArtifact}\n${otherLink}` }] as const;
  const body = `Edited summary\n- ${privateArtifact}\n- ${otherLink}`;
  expect(continuationMessage(body, messages, 0, true)).toContain(`## Artifact links\n\n- ${publicArtifact}`);
  expect(continuationMessage(body, messages, 0, true).split(privateArtifact)).toHaveLength(2);
  expect(continuationMessage(body, messages, 0, false)).toContain(`Edited summary\n- ${otherLink}`);
  expect(continuationMessage(body, messages, 0, false)).not.toContain(privateArtifact);
  expect(continuationMessage(`Read [the board](${privateArtifact}).`, messages, 0, false)).toContain('Read the board.');
  const reference = `https://example.com/?url=${privateArtifact}`;
  expect(continuationMessage(`${reference}\n${privateArtifact}`, messages, 0, false)).toContain(reference);
  expect(continuationMessage(body, messages, 2, false)).toContain(messages[0].text);
  expect(continuationMessage(body, messages, 2, true)).not.toContain('## Artifact links');
});
