import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { drawAssets } from '../src/art.js';

const ASSETS = path.join(import.meta.dirname, '../../assets');

function listFiles(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? listFiles(path.join(folder, entry.name)).map((file) => `${entry.name}/${file}`)
      : [entry.name],
  );
}

describe('the images', () => {
  // `UPDATE_ASSETS=1` draws them again after a change of the cards or the art.
  it('are up to date with the cards', () => {
    const assets = drawAssets();
    if (process.env.UPDATE_ASSETS) {
      for (const [file, content] of Object.entries(assets)) {
        mkdirSync(path.dirname(path.join(ASSETS, file)), { recursive: true });
        writeFileSync(path.join(ASSETS, file), content);
      }
    }
    // The music is in the same folder.
    const images = listFiles(ASSETS).filter((file) => file.endsWith('.svg'));
    expect(images.sort()).toEqual(Object.keys(assets).sort());
    for (const [file, content] of Object.entries(assets)) {
      expect(readFileSync(path.join(ASSETS, file), 'utf8'), file).toBe(content);
    }
  });
});
