import type { Command, Event, View } from 'tablic/rules';
import { createSound } from '@boardgame-studio/plugin-sound/audio';
import { cards, moments } from '@boardgame-studio/plugin-tabletop-sounds/audio';
import type { BrowserHost, RendererSession } from '@boardgame-studio/renderer-protocol';

/** The sounds of Tablić, the same in every client. */
export function playSounds(
  host: BrowserHost,
  session: Pick<RendererSession<View, Command, Event>, 'onMessage'>,
): { readonly stop: () => void } {
  const sound = createSound<Event['type']>(host, {
    effects: {
      CARD_PLAYED: cards.place,
      CARDS_TAKEN: cards.slide,
      REST_TAKEN: cards.shove,
      HANDS_DEALT: cards.fan,
      DEAL_STARTED: cards.shuffle,
    },
    moments,
    music: 'music/old-tower-inn',
  });
  sound.follow(session);
  return { stop: sound.stop };
}
