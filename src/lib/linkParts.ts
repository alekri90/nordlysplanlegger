/**
 * The words and the web addresses in something somebody has written. Only https, and a link shows the site it goes to
 * («arendalkulturhus.no/…»), so nobody is led somewhere else than it says. A full stop or a bracket after it isn't part of it.
 */
export function linkParts(text: string): { text: string; url?: string }[] {
  const out: { text: string; url?: string }[] = [];
  let from = 0;
  for (const m of text.matchAll(/https:\/\/[^\s<>"]+/gi)) {
    const url = m[0].replace(/[.,;:!?)\]]+$/, '');
    const site = /^https:\/\/(?:www\.)?([^/?#@:]+)([/?#].*)?$/i.exec(url);
    // Something odd in the address (a name and a password, a port): it stays as it was written.
    if (!site || !site[1].includes('.')) continue;
    if (m.index > from) out.push({ text: text.slice(from, m.index) });
    out.push({ text: site[2] && site[2].length > 1 ? `${site[1]}/…` : site[1], url });
    from = m.index + url.length;
  }
  if (from < text.length) out.push({ text: text.slice(from) });
  return out;
}
