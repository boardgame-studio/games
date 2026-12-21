import { describe, expect, it } from 'vitest';
import { describeWin } from '../src/text.js';

describe('the banner at the end', () => {
  it('names the winner and how they won', () => {
    expect(describeWin({ playerId: 'ana', reason: 'crowns' }, 'ana', 'Ana')).toEqual({
      title: 'You win!',
      detail: 'With 10 crowns.',
      isMine: true,
    });
    expect(describeWin({ playerId: 'boris', reason: 'color' }, 'ana', 'Boris')).toEqual({
      title: 'Boris wins',
      detail: 'With 10 points in one color.',
      isMine: false,
    });
  });
});
