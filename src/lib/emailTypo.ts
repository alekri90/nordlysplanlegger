/** The ones most people here have. A code sent to a mistyped address never arrives, and nobody is told. */
const DOMAINS = ['gmail.com', 'hotmail.com', 'hotmail.no', 'outlook.com', 'icloud.com', 'live.no', 'live.com', 'yahoo.no', 'yahoo.com', 'online.no', 'me.com', 'msn.com', 'proton.me', 'broadpark.no', 'getmail.no', 'lyse.net'];
/** Real ones that look like a slip of one of the others. */
const ALSO_REAL = new Set(['mail.com', 'gmx.com', 'ymail.com', 'mac.com', 'live.se', 'live.dk', 'yahoo.se', 'yahoo.dk', 'hotmail.se', 'hotmail.dk', 'outlook.no', 'hotmail.co.uk', 'yahoo.co.uk', 'pm.me', 'email.com']);

/** How many letters apart two words are; two that have changed places count as one. */
function apart(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i ? (j ? 0 : i) : j)));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

/** «navn@gmial.com» → «navn@gmail.com». Null when it looks right, or when there is no telling. */
export function likelyEmail(email: string): string | null {
  const m = email.trim().toLowerCase().match(/^([^\s@]+)@([^\s@]+)$/);
  if (!m) return null;
  const domain = m[2].replace(/\.+$/, '');
  if (DOMAINS.includes(domain) || ALSO_REAL.has(domain)) return null;
  // One slip in a short name, two in a long one; «gmail» or «gmail.co» without the end counts as well.
  const near = DOMAINS.filter((d) => apart(domain, d) <= (d.length > 8 ? 2 : 1) || d.startsWith(`${domain}.`)).sort((a, b) => apart(domain, a) - apart(domain, b));
  return near[0] ? `${m[1]}@${near[0]}` : null;
}
