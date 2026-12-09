import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { imageSize } from '../imageSize.ts';

const cover = (name: string) => new Uint8Array(readFileSync(new URL(`../../../public/covers/${name}`, import.meta.url)));

/** Bytes from a mix of text and numbers. */
const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe('picture sizes for the widget', () => {
  it('reads JPEG', () => {
    assert.deepEqual(imageSize(cover('aufguss.jpg')), { width: 1600, height: 900 });
    assert.deepEqual(imageSize(cover('aufguss-480.jpg')), { width: 480, height: 270 });
    assert.deepEqual(imageSize(cover('gjeng-480.jpg')), { width: 480, height: 480 });
  });

  it('reads PNG', () => {
    const png = bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13], 'IHDR', [0, 0, 0x02, 0x80, 0, 0, 0x01, 0xe0]);
    assert.deepEqual(imageSize(png), { width: 640, height: 480 });
  });

  it('reads WebP (lossy, lossless, extended)', () => {
    const lossy = bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8 ', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x58, 0x02, 0x90, 0x01]);
    assert.deepEqual(imageSize(lossy), { width: 600, height: 400 });
    // 600 × 400: (width-1) in 14 bits, then (height-1).
    const bits = (600 - 1) | ((400 - 1) << 14);
    const lossless = bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8L', [0, 0, 0, 0, 0x2f], [bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >> 24) & 255]);
    assert.deepEqual(imageSize(lossless), { width: 600, height: 400 });
    const extended = bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8X', [0, 0, 0, 0, 0, 0, 0, 0], [0x57, 0x02, 0], [0x8f, 0x01, 0]);
    assert.deepEqual(imageSize(extended), { width: 600, height: 400 });
  });

  it('reads AVIF', () => {
    const avif = bytes([0, 0, 0, 20], 'ftypavif', [0, 0, 0, 0], 'mif1', [0, 0, 0, 20], 'ispe', [0, 0, 0, 0, 0, 0, 0x04, 0xb0, 0, 0, 0x03, 0x20]);
    assert.deepEqual(imageSize(avif), { width: 1200, height: 800 });
  });

  it('nothing for what it doesn’t know', () => {
    assert.equal(imageSize(bytes('<html>not a picture</html>')), null);
    assert.equal(imageSize(new Uint8Array()), null);
  });
});
