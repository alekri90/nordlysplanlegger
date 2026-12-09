/**
 * The size of a picture in pixels, read from the start of the file (JPEG, PNG, WebP, AVIF/HEIC), without
 * decoding it. The iOS widget and the Live Activity draw nothing at all when their pictures together have
 * too many pixels (WidgetKit: «image being too large»), and the app can't scale a picture down itself, so
 * it checks each one before handing it over. null: not a format it knows.
 */
export function imageSize(b: Uint8Array): { width: number; height: number } | null {
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const u32 = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  const le16 = (i: number) => b[i] | (b[i + 1] << 8);
  const le24 = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  const ascii = (i: number, n: number) => String.fromCharCode(...b.slice(i, i + n));
  const ok = (width: number, height: number) => (width > 0 && height > 0 ? { width, height } : null);

  // JPEG: the frame header (SOFn) holds height then width.
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = b[i + 1];
      if (marker === 0xff) {
        i++;
        continue;
      }
      const sof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (sof) return ok(u16(i + 7), u16(i + 5));
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
        i += 2;
        continue;
      }
      i += 2 + u16(i + 2);
    }
    return null;
  }
  // PNG: IHDR right after the signature.
  if (b[0] === 0x89 && ascii(1, 3) === 'PNG') return ok(u32(16), u32(20));
  // WebP: lossy (VP8), lossless (VP8L) or extended (VP8X).
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    const kind = ascii(12, 4);
    if (kind === 'VP8 ') return ok(le16(26) & 0x3fff, le16(28) & 0x3fff);
    if (kind === 'VP8L') {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return ok((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
    }
    if (kind === 'VP8X') return ok(le24(24) + 1, le24(27) + 1);
    return null;
  }
  // AVIF/HEIC: the image's spatial extent ('ispe' box) in the header.
  if (ascii(4, 4) === 'ftyp') {
    const last = Math.min(b.length - 16, 4096);
    for (let i = 8; i <= last; i++) {
      if (b[i] === 0x69 && ascii(i, 4) === 'ispe') return ok(u32(i + 8), u32(i + 12));
    }
  }
  return null;
}
