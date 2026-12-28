import { cards, chips, moments, pieces } from '@boardgame-studio/plugin-tabletop-sounds/audio';
import { createSoundControl, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { expect, it } from 'vitest';
import { playSounds } from '../../src/index.js';

it('asks for the ready sounds and the music, and for no others', async () => {
  const asked = new Set<string>();
  const assets = new Proxy<Record<string, string>>(
    {},
    {
      get(_target, id) {
        asked.add(String(id));
        return 'data:audio/ogg;base64,';
      },
    },
  );
  const host: BrowserHost = {
    element: document.body,
    label: 'Gem Rivals',
    assets,
    sound: createSoundControl({ effects: 1, music: 1 }).sound,
    getAnimationSpeed: () => 1,
    reportNotice: () => undefined,
    reportError: () => undefined,
  };
  const sound = playSounds(host, { onMessage: () => () => undefined });
  await Promise.resolve();
  sound.stop();
  const wanted = [
    cards.fan,
    cards.place,
    cards.slide,
    chips.collide,
    chips.handle,
    chips.lay,
    pieces.place,
    ...Object.values(moments),
  ];
  const files = [...wanted.flatMap((effect) => effect.files), 'music/calm-track'];
  expect([...asked].toSorted()).toEqual(files.toSorted());
});
