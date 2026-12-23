import { describe, expect, it } from 'vitest';
import { setCommandsFromCliBlock } from './fc-cli.js';

describe('setCommandsFromCliBlock', () => {
  it('keeps only set lines, preserving zero and raw tokens', () => {
    const block = ['set p_pitch = 45', '# comment', '', 'set d_min_roll = 0', 'feature GPS']
      .join('\r\n');
    expect(setCommandsFromCliBlock(block)).toEqual(['set p_pitch = 45', 'set d_min_roll = 0']);
  });

  it('returns an empty list for an empty block', () => {
    expect(setCommandsFromCliBlock('')).toEqual([]);
  });
});
