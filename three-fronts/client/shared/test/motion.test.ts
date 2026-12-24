import { SPECTATOR_ID } from '@boardgame-studio/sdk';
import { describe, expect, it } from 'vitest';
import game, { type Command, type Event } from 'three-fronts/rules';
import { startWith } from '../../../core/test/helpers.js';
import { describeBattle, planMotion, shareOf } from '../src/motion.js';

/** Sends a command, and reads the motion that one player sees. */
function step(
  match: ReturnType<typeof startWith>,
  viewer: string,
  sender: string,
  command: Command,
) {
  const previous = match.view(viewer);
  match.send(sender, command);
  // The events of the last command, as the viewer sees them.
  const events = match.events.flatMap(
    (event) => game.getPlayerEvent(event, viewer) ?? [],
  ) as Event[];
  return { previous, next: match.view(viewer), events };
}

describe('the motion of the table', () => {
  it('brings a played card from the hand of its player', () => {
    const match = startWith({ hands: { ana: ['sky-6', 'sea-6'], boris: ['ground-6', 'sea-5'] } });
    const { previous, next, events } = step(match, 'ana', 'ana', {
      type: 'DEPLOY',
      card: 'sky-6',
      front: 0,
    });
    const motion = planMotion(previous, next, events, new Set(['hand-sky-6']));
    expect([...motion.origins.values()]).toEqual(['hand-sky-6']);
    expect(motion.shifted).toEqual(new Set([0]));

    // A card of Boris comes from the end of his hand, the last of two small cards.
    const play = match.session
      .getAvailableActions('boris')
      .find((action) => action.type === 'DEPLOY' || action.type === 'IMPROVISE');
    if (!play) throw new Error('Boris has no card to play.');
    const boris = step(match, 'ana', 'boris', play);
    const theirs = planMotion(boris.previous, boris.next, boris.events, new Set(['other-1']));
    expect([...theirs.origins.values()]).toEqual(['other-1']);
  });

  it('brings a card from the closed hand, for someone who watches', () => {
    const match = startWith({ hands: { ana: ['sky-6', 'sea-6'], boris: ['ground-6', 'sea-5'] } });
    const look = () => match.view(SPECTATOR_ID);
    const previous = look();
    match.send('ana', { type: 'DEPLOY', card: 'sky-6', front: 0 });
    const events = match.events.flatMap((event) => game.spectators?.getEvent(event) ?? []);
    const motion = planMotion(previous, look(), events, new Set(['hand-0', 'hand-1']));
    expect([...motion.origins.values()]).toEqual(['hand-1']);
  });

  it('burns a destroyed card, and only from a place that was there', () => {
    const match = startWith({ boris: [['sky-5'], [], []], hands: { ana: ['sea-6', 'sea-1'] } });
    const { previous, next, events } = step(match, 'ana', 'ana', {
      type: 'IMPROVISE',
      card: 'sea-6',
      front: 0,
    });
    const motion = planMotion(previous, next, events, new Set());
    expect([...motion.exits.values()]).toEqual(['destroyed']);
    expect(motion.origins.size).toBe(0);
  });

  it('marks a front that changes hands', () => {
    const match = startWith({ boris: [['~sky-1'], [], []], hands: { ana: ['sky-6', 'sea-6'] } });
    const { previous, next, events } = step(match, 'ana', 'ana', {
      type: 'DEPLOY',
      card: 'sky-6',
      front: 0,
    });
    expect(previous.fronts[0]?.controller).toBe('boris');
    const motion = planMotion(previous, next, events, new Set());
    expect(motion.captured).toEqual(new Map([[0, 'ana']]));
  });

  it('shares the strength of a front, a half when it is empty', () => {
    expect(shareOf({ ana: 6, boris: 2 }, 'ana')).toBe(0.75);
    expect(shareOf({ ana: 0, boris: 0 }, 'ana')).toBe(0.5);
  });

  it('names the winner of a battle', () => {
    const names = { ana: 'Ana', boris: 'Boris' };
    const view = startWith({}).view('ana');
    const record = {
      battle: 2,
      first: 'ana',
      winner: 'boris',
      points: 3,
      how: 'withdrawal',
      fronts: [],
    } as const;
    expect(describeBattle(record, view, names)).toEqual({
      title: 'Battle 2: Boris wins 3 points',
      detail: 'You withdrew.',
      isMine: false,
    });
    expect(describeBattle({ ...record, winner: 'ana', how: 'fronts' }, view, names).title).toBe(
      'Battle 2: You win 3 points',
    );
    // Someone who watches is not one of them.
    const watching = describeBattle(record, { ...view, isWatching: true }, names);
    expect(watching.detail).toBe('Ana withdrew.');
  });
});
