import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { BACKGROUNDS } from '../utils/backgrounds.js';

// The panoramas are the biggest thing a player downloads: Story 1-1's alone was
// a 21 MB float32 EXR. They are stored as RGB half-float with DWAA compression
// (scripts/encode-environment.py, docs/ASSET_CREDITS.md), which loses nothing
// the game draws, since the loader converts every map to half-float anyway.
// This keeps a new or re-exported map from quietly bringing the weight back.

const ENV = join(process.cwd(), 'public/environments');
const COMPRESSION = ['NONE', 'RLE', 'ZIPS', 'ZIP', 'PIZ', 'PXR24', 'B44', 'B44A', 'DWAA', 'DWAB'];
const PIXEL = ['uint', 'half', 'float'];

function exrHeader(file) {
  const data = readFileSync(file);
  expect(data.readUInt32LE(0), `${file} is an OpenEXR file`).toBe(20000630);
  const attrs = {};
  let i = 8;
  for (;;) {
    const nameEnd = data.indexOf(0, i);
    const name = data.toString('latin1', i, nameEnd);
    i = nameEnd + 1;
    if (!name) break;
    const typeEnd = data.indexOf(0, i);
    i = typeEnd + 1;
    const size = data.readInt32LE(i);
    attrs[name] = data.subarray(i + 4, i + 4 + size);
    i += 4 + size;
  }
  const channels = [];
  for (let c = 0; attrs.channels[c] !== 0;) {
    const end = attrs.channels.indexOf(0, c);
    channels.push({ name: attrs.channels.toString('latin1', c, end), type: PIXEL[attrs.channels.readInt32LE(end + 1)] });
    c = end + 17;
  }
  return { compression: COMPRESSION[attrs.compression[0]], channels };
}

const maps = readdirSync(ENV).filter(f => f.endsWith('.exr') && statSync(join(ENV, f)).size > 64);

describe('environment maps', () => {
  it.each(maps)('%s is RGB half-float, DWAA-compressed, and under 8 MB', file => {
    const path = join(ENV, file);
    const { compression, channels } = exrHeader(path);
    expect(compression).toBe('DWAA');
    expect(channels.map(c => c.name).sort()).toEqual(['B', 'G', 'R']);
    expect(channels.every(c => c.type === 'half')).toBe(true);
    expect(statSync(path).size).toBeLessThan(8 * 1024 * 1024);
  });

  it('shows every scene with a small WebP thumbnail that exists', () => {
    for (const bg of BACKGROUNDS.filter(b => b.thumbnail)) {
      const path = join(ENV, bg.thumbnail);
      expect(bg.thumbnail, bg.id).toMatch(/\.webp$/);
      expect(existsSync(path), path).toBe(true);
      expect(statSync(path).size, path).toBeLessThan(150 * 1024);
    }
  });
});
