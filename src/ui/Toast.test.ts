import { describe, expect, it } from 'vitest';
import { toastDuration } from './Toast';

describe('the one toast', () => {
  it('stays 3.2 s, 6 s for long text, 10 s with an action', () => {
    expect(toastDuration('Exported CSV', false)).toBe(3_200);
    expect(toastDuration('x'.repeat(91), false)).toBe(6_000);
    expect(toastDuration('Usage data cleared', true)).toBe(10_000);
  });
});
