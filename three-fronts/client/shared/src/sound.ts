import type { Command, Event, View } from 'three-fronts/rules';
import { createSound } from '@boardgame-studio/plugin-sound/audio';
import { cards, chips, moments } from '@boardgame-studio/plugin-tabletop-sounds/audio';
import type { BrowserHost, RendererSession } from '@boardgame-studio/renderer-protocol';

/** The sounds of Three Fronts, the same in every client. */
export function playSounds(
  host: BrowserHost,
  session: Pick<RendererSession<View, Command, Event>, 'onMessage'>,
): { readonly stop: () => void } {
  const sound = createSound<Event['type']>(host, {
    effects: {
      BATTLE_STARTED: cards.shuffle,
      PLAYED: cards.place,
      FLIPPED: cards.slide,
      DESTROYED: cards.shove,
      MOVED: cards.slide,
      RETURNED: cards.slide,
      REVEALED: cards.fan,
      DREW: cards.slide,
      GAVE: cards.slide,
      SUPPLIED: chips.lay,
      WITHDREW: cards.shove,
      BATTLE_ENDED: chips.stack,
    },
    moments,
    music: 'music/old-tower-inn',
  });
  sound.follow(session);
  return { stop: sound.stop };
}
