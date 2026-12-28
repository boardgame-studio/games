import type { Command, Event, View } from 'hearts/rules';
import { createSound } from '@boardgame-studio/plugin-sound/audio';
import { cards, moments } from '@boardgame-studio/plugin-tabletop-sounds/audio';
import type { BrowserHost, RendererSession } from '@boardgame-studio/renderer-protocol';

export interface HeartsSound {
  /** The full trick leaves the table. It waits for its animation, so the table says when. */
  readonly sweep: () => void;
  readonly stop: () => void;
}

/** The sounds of Hearts, the same in both clients. */
export function playSounds(
  host: BrowserHost,
  session: Pick<RendererSession<View, Command, Event>, 'onMessage'>,
): HeartsSound {
  const sound = createSound<Event['type'] | 'SWEEP'>(host, {
    effects: {
      PASS_CHOSEN: cards.slide,
      CARDS_PASSED: cards.shove,
      CARD_PLAYED: cards.place,
      ROUND_STARTED: cards.shuffle,
      SWEEP: cards.shove,
    },
    moments,
    music: 'music/bossa-nova',
  });
  sound.follow(session);
  return {
    sweep: () => {
      sound.play('SWEEP');
    },
    stop: sound.stop,
  };
}
