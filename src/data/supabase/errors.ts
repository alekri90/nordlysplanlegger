import { isNetworkMessage, NO_NETWORK } from '../../lib/network.ts';

/** Database errors as short Norwegian messages. */
export function fail(error: { message: string } | null): asserts error is null {
  if (error) throw new Error(friendlyError(error.message));
}

export function friendlyError(message: string) {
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
  if (isNetworkMessage(message)) return NO_NETWORK;
  return message;
}
