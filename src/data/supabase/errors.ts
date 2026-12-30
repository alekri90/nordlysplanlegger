import { isNetworkMessage, NO_NETWORK } from '../../lib/network.ts';

/** Database errors as short Norwegian messages. */
export function fail(error: { message: string } | null): asserts error is null {
  if (error) throw new Error(friendlyError(error.message));
}

/** The short codes, each exactly as the database raises it. */
const CODES: Record<string, string> = {
  taken: 'Noen andre har tatt den allerede',
  seats_taken: 'Flere sitter allerede på enn det',
  below_taken: 'Det er allerede tatt mer enn det – be noen angre først',
  full: 'Bilen er full',
  not_coming: 'Du har sagt at du ikke kommer. Endre svaret først.',
  nothing_free: 'Alt på lista er tatt',
  is_driver: 'Du kjører selv – avlys turen din først',
  own_ride: 'Du kjører selv – avlys turen din først',
  bad_seats: 'Velg mellom 1 og 8 seter',
  not_asked: 'Spørsmålet gjelder ikke lenger',
  bad_label: 'Skriv hva det er',
  label_used: 'Det står allerede på lista',
  no_one: 'Velg noen som er med på arrangementet',
  nobody_to_ask: 'Det er ingen andre å spørre ennå',
  too_many: 'Listen er full',
  several: 'Flere tar med denne – be dem angre først, så bare én har den',
  bad_count: 'Velg mellom 1 og 30 voksne og opptil 30 barn',
  bad_amount: 'Velg mellom 1 og 50',
  already_done: 'Det er allerede gjort',
  plan_sent: 'Invitasjonen er sendt, så utkastet kan ikke endres lenger',
  plan_sending: 'Invitasjonen sendes akkurat nå. Vent litt, og se igjen.',
  event_closed: 'Arrangementet er avsluttet',
  date_in_past: 'Velg en dag som ikke har vært',
  no_dates: 'Velg minst én dag',
  not_friend: 'Dere er ikke venner i appen ennå',
  nothing_to_answer: 'Det er ingenting å svare på nå',
  spontaneous_is_today_or_tomorrow: 'Spontant er i dag eller i morgen',
};
for (const what of ['not_found', 'member_not_found', 'option_not_found', 'poll_not_found', 'request_not_found', 'group_not_found']) CODES[what] = 'Den finnes ikke lenger. Åpne siden på nytt.';

/** Something only we understand: a code we have no words for, or English from the database. */
const technical = (m: string) =>
  /^[a-z0-9]+(_[a-z0-9]+)*$/.test(m) || /violates|constraint|permission denied|syntax error|does not exist|invalid input|null value|could not find|schema cache|\bJ(SON|WT)\b|coerce|database error|unexpected|canceling statement/i.test(m);

export function friendlyError(message: string) {
  if (message in CODES) return CODES[message];
  if (message.includes('festival_bound')) return 'Du er påmeldt til bord. Kan du ikke likevel, snakk med arrangøren.';
  if (message.includes('festival_full')) return 'Planen har en plassgrense, og det er ikke plass til flere. Spør arrangøren.';
  if (message.includes('festival_no_room')) return 'Det er ikke nok ledige plasser. Spør arrangøren om bordet kan utvides.';
  if (message.includes('festival_party_at_table')) return 'Du har meldt på den personen til bord. Ta vekk navnet der først, eller snakk med arrangøren.';
  if (message.includes('companion_at_table')) return 'Den personen er påmeldt til bord, og må meldes av der først.';
  if (message.includes('companion_no_room')) return 'Planen har en plassgrense, og det er ikke plass til flere.';
  if (message.includes('companion_not_coming')) return 'Sett svaret til «Kommer» først';
  if (message.includes('festival_too_many')) return 'Du kan melde på opptil 9 andre';
  if (message.includes('festival_price_changed')) return 'Prisen er endret siden du åpnet siden. Se over, og meld deg på igjen.';
  if (message.includes('festival_deadline')) return 'Fristen for bordet er ute. Spør arrangøren om det er plass.';
  if (message.includes('festival_not_open')) return 'Det er ikke åpent for påmelding til bord den dagen';
  if (message.includes('festival_booked')) return 'Bordet er bestilt. Angre bestillingen først.';
  if (message.includes('done_too_many')) return 'Du har huket av så mange som det går an. Ta bort noen først.';
  if (message.includes('interest_too_many')) return 'Du har merket så mange som det går an. Ta bort noen først.';
  if (message.includes('festival_day_taken')) return 'Noen har meldt seg på bord en av dagene du tar bort. Ta bort bordene den dagen først.';
  if (message.includes('festival_bad_seats')) return 'Antall plasser stemmer ikke med antall bord';
  if (message.includes('festival_seats_taken')) return 'Flere har allerede fått plass. Meld av noen først.';
  if (message.includes('festival_bad_price')) return 'Skriv hva en plass koster';
  if (message.includes('festival_bad_deadline')) return 'Velg en frist som er før festivaldagen';
  if (message.includes('festival_bad_days')) return 'Sjekk dagene. En festival kan vare i opptil 7 dager.';
  if (message.includes('festival_pre_gone')) return 'Det er ikke vorspiel den dagen lenger';
  if (message.includes('festival_pre_decided')) return 'Stedet er allerede bestemt';
  if (message.includes('festival_past')) return 'Velg dager som ikke har vært';
  if (message.includes('festival_')) return 'Noe er endret i festivalen. Åpne den på nytt.';
  if (message.includes('phone_required')) return 'Legg inn mobilnummeret ditt først, så de andre kan Vippse deg';
  if (message.includes('rsvp_first')) return 'Si at du kommer først';
  if (message.includes('trip_decided')) return 'Ferien er allerede bestemt. Åpne den på nytt.';
  if (message.includes('trip_three_votes')) return 'Du kan velge opptil tre';
  if (message.includes('trip_vote_closed')) return 'Avstemningen er ikke åpen nå';
  if (message.includes('trip_suggestions_closed')) return 'Fristen for forslag er ute';
  if (message.includes('trip_two_options')) return 'Det må være minst to forslag å stemme over';
  if (message.includes('trip_title_required')) return 'Skriv et sted eller et navn først';
  if (message.includes('trip_bad_link')) return 'Lenken ser ikke riktig ut. Kopier den på nytt.';
  if (message.includes('trip_too_many')) return 'Det er ikke plass til flere';
  if (message.includes('trip_bad_days')) return 'Sjekk dagene. Hjemreisen må være etter at dere drar.';
  if (message.includes('trip_past')) return 'Velg dager som ikke har vært';
  if (message.includes('trip_no_place')) return 'Skriv hvor dere skal';
  if (message.includes('trip_no_weeks')) return 'Velg minst én uke';
  if (message.includes('not_organizer') && !message.includes('not_event_organizer')) return 'Bare arrangøren kan gjøre dette';
  if (message.includes('not_a_trip')) return 'Fant ikke ferien';
  if (message.includes('trip_wrong_phase')) return 'Ferien har gått videre. Åpne den på nytt.';
  if (message.includes('poll_closed')) return 'Datoen er allerede bestemt';
  if (message.includes('poll_ended')) return 'Avstemningen er avsluttet';
  if (message.includes('poll_single_choice')) return 'Du kan bare velge ett svar';
  if (message.includes('poll_needs_options')) return 'Legg til minst to alternativer';
  if (message.includes('poll_question_empty')) return 'Skriv et spørsmål først';
  if (message.includes('poll_option_empty')) return 'Skriv et alternativ først';
  if (message.includes('poll_full')) return 'Det er ikke plass til flere alternativer';
  if (message.includes('tickets_booked')) return 'Billettene er bestilt, så påmeldingen er bindende. Snakk med arrangøren.';
  if (message.includes('price_missing')) return 'Legg inn billettprisen først';
  if (message.includes('bad_phone')) return 'Skriv et gyldig mobilnummer';
  if (message.includes('already_confirmed')) return 'Arrangøren har allerede bekreftet betalingen';
  if (message.includes('not_booked')) return 'Billettene er ikke bestilt ennå';
  if (message.includes('not_member')) return 'Du er ikke med på dette';
  if (message.includes('not_allowed')) return 'Det har du ikke lov til';
  if (message.includes('invite_not_found')) return 'Invitasjonen finnes ikke lenger';
  if (message.includes('guest_claimed')) return 'Denne invitasjonen hører til en konto. Logg inn for å svare.';
  if (message.includes('invite_expired')) return 'Invitasjonen er utløpt';
  if (message.includes('event_cancelled')) return 'Arrangementet er avlyst';
  if (message.includes('name_required')) return 'Skriv navnet ditt først';
  if (message.includes('not_authenticated')) return 'Du må logge inn først';
  if (message.includes('username_') || message.includes('profiles_username_normalized_key')) return 'Brukernavnet er ikke tilgjengelig';
  if (message.includes('profile_not_found')) return 'Fant ikke personen';
  if (message.includes('not_group_admin')) return 'Bare admin kan gjøre dette';
  if (message.includes('not_group_member')) return 'Du er ikke med i gjengen';
  if (message.includes('blocked')) return 'Det går ikke akkurat nå';
  if (message.includes('not_event_organizer')) return 'Bare arrangøren kan sende beskjeder';
  if (message.includes('message_empty')) return 'Skriv en beskjed først';
  if (message.includes('announced_recently')) return 'Du har sagt fra de siste to dagene. Vent litt før du gjør det igjen.';
  if (message.includes('asked_recently')) return 'Du har spurt de siste tre dagene. Vent litt før du spør igjen.';
  if (message.includes('no_free_places')) return 'Det er ingen ledige plasser nå';
  if (message.includes('nobody_to_tell')) return 'Ingen som kommer har konto ennå';
  if (message.includes('event_not_ahead')) return 'Det går bare før arrangementet har startet';
  if (message.includes('guests_cannot_invite')) return 'Slå på «Alle som kommer kan invitere» først';
  if (message.includes('cannot_ask')) return 'Du kan bare spørre noen som kommer og får varsler';
  if (message.toLowerCase().includes('already registered')) return 'Det finnes allerede en konto med denne e-posten';
  if (message.toLowerCase().includes('invalid login credentials')) return 'Feil e-post eller passord';
  if (message.toLowerCase().includes('password should be')) return 'Passordet må ha minst 8 tegn';
  const wait = /only request this (?:after|once every) (\d+) second/i.exec(message);
  if (wait) return `Vent ${wait[1]} sekunder før du ber om en ny kode`;
  if (/rate limit/i.test(message)) return 'Det er sendt mange koder nå. Prøv igjen om litt.';
  if (/expired or is invalid|otp_expired/i.test(message)) return 'Koden stemmer ikke eller er utløpt. Prøv igjen, eller få en ny.';
  if (/validate email|email address .*invalid|invalid format/i.test(message)) return 'E-postadressen ser ikke riktig ut';
  if (isNetworkMessage(message)) return NO_NETWORK;
  // Whole sentences come from the database as they should be read.
  return technical(message) ? 'Noe gikk galt. Prøv igjen.' : message;
}
