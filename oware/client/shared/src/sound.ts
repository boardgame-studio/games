import type { Command, Event, View } from 'oware/rules';
import { createSound } from '@boardgame-studio/plugin-sound/audio';
import { chips, moments } from '@boardgame-studio/plugin-tabletop-sounds/audio';
import type { BrowserHost, RendererSession } from '@boardgame-studio/renderer-protocol';

export interface GameSound {
  /** A seed falls into a house. */
  readonly land: () => void;
  /** Captured seeds go to a store. */
  readonly capture: () => void;
  readonly stop: () => void;
}

/**
 * The sounds of Oware, the same in every client. The board says when a move is seen, because it
 * is shown step by step.
 */
export function playSounds(
  host: BrowserHost,
  session: Pick<RendererSession<View, Command, Event>, 'onMessage'>,
): GameSound {
  const sound = createSound<Event['type'] | 'LAND' | 'CAPTURE'>(host, {
    effects: {
      LAND: chips.lay,
      CAPTURE: chips.handle,
    },
    moments,
    music: 'music/calm-track',
  });
  sound.follow(session);
  return {
    land: () => {
      sound.play('LAND');
    },
    capture: () => {
      sound.play('CAPTURE');
    },
    stop: sound.stop,
  };
}
