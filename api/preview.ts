/**
 * Link previews for invite links (Vercel function). The web app is a single-page app with one
 * static index.html, so Snapchat, Messenger, iMessage and WhatsApp would all show the same generic
 * card. Link-preview bots are routed here instead (see vercel.json) and get a card that says who
 * invites to what, with the picture. People always get the app itself.
 */

const SITE = 'Samle gjengen';
/** The one tagline (P-26): the same under the logo in the app, on the web and in the stores. */
export const TAGLINE = 'Finn en dag som passer alle.';
const OWN = 'https://samlegjengen.no/covers/';
/** The card for anything without a picture of its own: people round a table, cut to 1200×630. */
const FALLBACK_IMAGE = `${OWN}samle-og.jpg`;
/** Our own photos moved from the old address, which no longer answers; events still store it. */
const moved = (url: string | null | undefined) => url?.replace('https://nordlysplanlegger.vercel.app/', 'https://samlegjengen.no/');
/** Our own photos that have a 1200×630 cut for link previews next to them (public/covers/<name>-og.jpg). */
const OWN_WITH_CARD = ['aufguss', 'badstu-sjobad', 'pizzakveld', 'samle', 'sondagstur'];

/** The size a link preview wants. Only said when it is certain; a wrong size is worse than none. */
type Size = { width: number; height: number };
const CARD_SIZE: Size = { width: 1200, height: 630 };

/**
 * The picture for a link preview, at 1200×630 when we can be sure of it: our own photos have a cut made
 * for it, and Unsplash crops to any size asked for. A photo someone uploaded is used as it is, with no size.
 */
export function shareImage(url: string | null | undefined): { url: string; size: Size | null } {
  const src = moved(url);
  if (!src) return { url: FALLBACK_IMAGE, size: CARD_SIZE };
  const own = src.startsWith(OWN) ? src.slice(OWN.length).match(/^([a-z0-9-]+?)(?:-480|-og)?\.jpg$/) : null;
  if (own && OWN_WITH_CARD.includes(own[1])) return { url: `${OWN}${own[1]}-og.jpg`, size: CARD_SIZE };
  try {
    const u = new URL(src);
    if (u.hostname === 'images.unsplash.com') {
      for (const [k, v] of Object.entries({ auto: 'format', fit: 'crop', crop: 'entropy', w: '1200', h: '630', q: '80' })) u.searchParams.set(k, v);
      return { url: u.toString(), size: CARD_SIZE };
    }
  } catch {
    // Not a URL we understand: use it as it is.
  }
  return { url: src, size: null };
}

/** How many have answered, on the card only from three: a preview is kept as it was when first shared. */
export function answeredLine(count: number): string | null {
  return count >= 3 ? `${count} har svart.` : null;
}

type Card = { title: string; description: string; image: string };

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

async function rpc(name: string, args: Record<string, unknown>) {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  const res = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  return res.ok ? res.json() : null;
}

async function groupCard(token: string): Promise<Card | null> {
  const v = await rpc('get_group_invite', { p_token: token });
  if (!v?.group) return null;
  const name = `${v.group.emoji ? `${v.group.emoji} ` : ''}${v.group.name}`;
  const others = Math.max(0, (v.member_count ?? 1) - 1);
  return {
    title: `${v.inviter?.name ?? 'Noen'} inviterer deg til ${name}`,
    description: others ? `${v.inviter?.name ?? 'Noen'} og ${others} ${others === 1 ? 'annen' : 'andre'} er med. Trykk for å bli med i gjengen.` : 'Trykk for å bli med i gjengen.',
    image: moved(v.group.image_url) || FALLBACK_IMAGE,
  };
}

async function eventCard(token: string): Promise<Card | null> {
  const v = await rpc('get_invite', { p_token: token, p_guest_secret: null });
  if (!v?.event) return null;
  const activity = await rpc('get_invite_activity', { p_token: token }).catch(() => null);
  const theme: string | null = activity?.theme ?? null;
  // «Med appen»: an account before a yes. Not with a link of one's own.
  const strict = !!v.event.app_required && !v.personal;
  const ease = strict ? 'Lag en bruker i appen og bli med.' : 'Du trenger ikke appen.';
  if (activity?.activity_type === 'trip') {
    const org = v.organizer?.name ?? 'Noen';
    return {
      title: v.event.selected_date ? `${org} inviterer deg til ${v.event.title}` : `Bli med å planlegge ${v.event.title}`,
      description: v.event.selected_date
        ? `${sentence(day(v.event.selected_date))} ${strict ? '' : 'Trykk og si om dere er med hele turen eller noen dager. '}${ease}`
        : `${org} inviterer deg. ${strict ? '' : 'Si hvem dere er, når dere kan og hva dere har lyst på. '}${ease}`,
      image: moved(v.event.cover_image_url) || FALLBACK_IMAGE,
    };
  }
  if (activity?.activity_type === 'festival' && v.event.selected_date) {
    // Asked with a price and a time limit: that is what it is about now.
    const signup = (await rpc('get_festival', { p_event_id: null, p_token: token, p_secret: null }).catch(() => null))?.signup;
    if (signup) {
      const days: string[] = signup.days;
      const open = !signup.booked_at && new Date(signup.deadline) > new Date();
      return {
        title: `${v.organizer?.name ?? 'Noen'} inviterer deg til ${v.event.title}`,
        description: `${sentence(days.map(day).join(' og '))} ${kroner(signup.price_ore)} per person. ${signup.booked_at ? 'Billettene er bestilt. Trykk og se planen.' : `Trykk, svar og betal${open ? ` innen ${sentence(day(osloDate(signup.deadline)))}` : '.'} ${ease}`}`,
        image: moved(v.event.cover_image_url) || FALLBACK_IMAGE,
      };
    }
    return {
      title: `${v.organizer?.name ?? 'Noen'} inviterer deg til ${v.event.title}`,
      description: `${v.event.end_date && v.event.end_date > v.event.selected_date ? `${day(v.event.selected_date)} til ${sentence(day(v.event.end_date))}` : sentence(day(v.event.selected_date))} ${strict ? '' : 'Trykk og si hvilke dager du kan. '}${ease}`,
      image: moved(v.event.cover_image_url) || FALLBACK_IMAGE,
    };
  }
  return {
    title: `${v.organizer?.name ?? 'Noen'} inviterer deg til ${v.event.title}`,
    description: [
      theme ? `Tema: ${theme}.` : null,
      v.event.status === 'polling' ? null : v.event.selected_date ? sentence(day(v.event.selected_date)) : null,
      answeredLine((v.respondents ?? []).length),
      strict ? ease : v.event.status === 'polling' ? 'Trykk og marker dagene du ikke kan – du trenger ikke appen.' : 'Trykk og si om du kommer – du trenger ikke appen.',
    ]
      .filter(Boolean)
      .join(' '),
    image: moved(v.event.cover_image_url) || FALLBACK_IMAGE,
  };
}

const MONTHS = ['jan.', 'feb.', 'mars', 'april', 'mai', 'juni', 'juli', 'aug.', 'sep.', 'okt.', 'nov.', 'des.'];
const day = (iso: string) => { const [, m, d] = iso.split('-').map(Number); return `${d}. ${MONTHS[m - 1]}`; };
/** «17. jan.» is already a sentence; «17. mars» gets its full stop. */
const sentence = (t: string) => (t.endsWith('.') ? t : `${t}.`);
const kroner = (ore: number) => `${Math.round(ore / 100).toString().replace(/\B(?=(\d{3})+$)/g, '\u00a0')} kr`;
/** A time in the database, as the day it is in Norway. */
const osloDate = (at: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo' }).format(new Date(at));
const daysLine = (dates: string[]) => (dates.length <= 3 ? dates.map(day).join(', ') : `${dates.length} datoer fra ${day(dates[0])}`);

/** «Emma spør om du vil være badstumester på Aufguss» – the sauna master link. */
async function roleCard(token: string): Promise<Card | null> {
  const v = await rpc('get_role_request', { p_token: token });
  if (!v?.title) return null;
  const org = v.organizer?.name ?? 'Noen';
  const dates: string[] = (v.dates ?? []).filter((d: { cancelled?: boolean }) => !d.cancelled).map((d: { date: string }) => d.date);
  return {
    title: `${org} spør om du vil være ${v.role_label ?? 'med'} på ${v.title}`,
    description: `${[dates.length ? daysLine(dates) : '', v.place_name ?? ''].filter(Boolean).map((x, i, all) => (i === all.length - 1 ? sentence(x) : x)).join(' · ')} Trykk og svar på hver dato – du trenger ikke appen.`.trimStart(),
    image: FALLBACK_IMAGE,
  };
}

/** «Emma lurer på hvilke dager som passer for Middag» – the check-with-someone-first link. */
async function clearanceCard(token: string): Promise<Card | null> {
  const v = await rpc('get_date_clearance', { p_token: token });
  if (!v?.title) return null;
  const org = v.organizer?.name ?? 'Noen';
  const dates: string[] = (v.days ?? []).map((d: { date: string }) => d.date);
  return {
    title: `${org} lurer på hvilke dager som passer for ${v.title}`,
    description: `${dates.length ? `${sentence(daysLine(dates))} ` : ''}Kryss av dagene som passer – du trenger ikke appen.`,
    image: moved(v.cover_image_url) || FALLBACK_IMAGE,
  };
}

const CARDS: Record<string, (token: string) => Promise<Card | null>> = { g: groupCard, i: eventCard, r: roleCard, a: clearanceCard };

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const kind = params.get('kind');
  const token = params.get('token') ?? '';
  const make = CARDS[kind ?? ''] ?? eventCard;
  const path = `/${kind && CARDS[kind] ? kind : 'i'}/${encodeURIComponent(token)}`;

  let card: Card | null = null;
  if (/^[A-Za-z0-9-]{8,64}$/.test(token)) {
    try {
      card = await make(token);
    } catch {
      card = null;
    }
  }
  card ??= { title: SITE, description: `${TAGLINE} Gjestene svarer uten app eller konto.`, image: FALLBACK_IMAGE };
  const image = shareImage(card.image);

  const pageUrl = `${new URL(request.url).origin}${path}`;
  const html = `<!DOCTYPE html>
<html lang="nb">
<head>
<meta charset="utf-8" />
<title>${escape(card.title)}</title>
<meta name="robots" content="noindex" />
<meta name="description" content="${escape(card.description)}" />
<meta property="og:site_name" content="${SITE}" />
<meta property="og:type" content="website" />
<meta property="og:locale" content="nb_NO" />
<meta property="og:url" content="${escape(pageUrl)}" />
<meta property="og:title" content="${escape(card.title)}" />
<meta property="og:description" content="${escape(card.description)}" />
<meta property="og:image" content="${escape(image.url)}" />
${image.size ? `<meta property="og:image:width" content="${image.size.width}" />\n<meta property="og:image:height" content="${image.size.height}" />\n` : ''}<meta property="og:image:alt" content="${escape(card.title)}" />
<meta name="twitter:card" content="summary_large_image" />
</head>
<body><a href="${escape(path)}?web=1">${escape(card.title)}</a></body>
</html>`;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=3600', 'X-Robots-Tag': 'noindex' },
  });
}
