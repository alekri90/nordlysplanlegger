# Festivalplanleggeren: plan for neste runde

Status 26. desember 2026: **ingenting av dette er bygget ennå.** Grenen `claude/festival-planlegger` er laget fra `main` (7bce5a0).
Forslagene under er ikke godkjent av eieren enkeltvis; ønskene er eierens.

## Det eieren har bedt om

1. Avstemning om hvilken dag, som det første man gjør. Også hele helga eller flere dager.
2. Velge bordkategori, så folk vet prisen.
3. Vorspiel følger dagen som velges. Mange sier hele helgen.
4. Oppgjør tidlig, når man er enig, med automatisk innkreving.
5. Se hvilke venner som er interessert eller skal på en festival.
6. Annet som gjør det enkelt å planlegge og få med flere. Det skal være superenkelt.
7. Dagsplan på Live Activity: hvem spiller nå og neste. Flere scener: hovedscenen.
8. Kartlegge konserter også.
9. Filtrere på by/sted og tidsperiode.
10. Antall bord følger hvor mange som blir med, med mindre man begrenser.
11. Velge det meste, også bord, før planen publiseres.

Fra første runde gjelder fortsatt: man må vite både hvilke dager folk **ønsker** og hvilke de **kan**.

## Slik er det i dag

- Hver dag har «Vil helst / Kan / Kan ikke» (`event_festival_answers.wish`), men ingen avgjørelse, frist eller «Hele helga».
  Kortet vises først etter «Kommer» (`KitFestival.tsx`, `DaysCard`).
- Bord legges ut per dag etterpå (`festival_open`), med kategori, pris og frist. Ingenting av det kan velges i `create/festival.tsx`.
- Penger skyldes først når eieren trykker «Jeg har bestilt» (`festival_book` → `festival_settle` → `festival_charge`).
  Påminnelser etter 2 og 5 dager og så hver uke finnes i `run_event_payments`.
- `event_festival_days_booked` krever at `booked_at`, `tables` og `seats` settes sammen, så innkreving før bestilling trenger egen kolonne.
- `fillTables` regner alt ut antall bord etter antall påmeldte. Det finnes ingen øvre grense å sette.
- `get_festival` lager dagene fra `selected_date` til `end_date`. Ikke krymp dem når dagen er valgt: da forsvinner dagene til dem som skal hele helgen.
- Venner: `is_friend`, `is_blocked_between` og `list_friends` finnes. Ingenting om interesse for festivaler.

## Forslag til løsning

**Database** (én ny migrering, før klienten legges ut):
- Festivaloppsett per plan: valgte dager, frist for dagvalget, ønsket kategori, høyst antall bord, innkreving tidlig eller ved bestilling, vorspiel ja/nei.
- `festival_decide`: eieren velger én eller flere dager. Alle får beskjed, bord legges ut med kategorien som er valgt, og vorspiel opprettes for dagene.
- Fristen går ut: velg dagen flest kan, ellers spør eieren ved likt. Eget steg i `send_event_reminders_with_series`, med egen feilfangst som de andre.
- Tidlig innkreving: de som har plass ved et fullt bord, skylder med en gang. Blir det ikke noe av, må pengene vises som til gode.
- `festival_interest` (bruker, festival, «interessert» eller «skal»). Bare venner ser den, aldri blokkerte. Man velger det selv: å bli med på en plan
  skal ikke vises for andre uten videre.
- Apper som er installert, kaller dagens funksjoner. De må virke som før.

**Appen:**
- Opprett: dager (gjengen stemmer / bestemt), bordkategori, antall bord, innkreving og vorspiel på samme side.
- Svar: dagene øverst, med «Hele helga» som ett trykk, og prisen synlig før man melder seg på.
- Oppdag: filter på sted og periode, «Interessert» / «Jeg skal», venner som skal, og «Lag plan med dem».

**Live Activity:**
- Den kan i dag bare oppdateres mens appen er åpen. `staleDate` gir ett bytte til uten appen, så «nå» og «neste» kan stemme fram til neste
  artist, men ikke hele kvelden. Vis alltid klokkeslettene, så den aldri sier noe feil.
- Helt riktig hele kvelden krever push til Live Activity: `enablePushNotifications` i `expo-widgets`, en Apple-nøkkel (APNs) og en ny butikkversjon.
  Sjekk Expo-dokumentasjonen for SDK 57 først.
- Hjemskjerm-widgeten har tidslinje og kan vise nå/neste hele kvelden uten push.
- Den slutter i dag tre timer etter start (`LIVE_UNTIL`), og iOS stopper den etter åtte timer. En festivaldag er lengre.
- Få festivaler har lagt ut klokkeslett. Sommerbris har ett av tolv.

**Konserter:** egen fil, `public/data/concerts-v1.json`, etter samme regler som festivalfilen, og et tillegg i `docs/FESTIVALER.md` så den månedlige
sjekken tar dem med.

## Rekkefølge

1. Dagvalg, bordkategori, antall bord og alt i opprettingen (1, 2, 3, 10, 11).
2. Tidlig oppgjør (4).
3. Venner, interesse og filter (5, 9).
4. Live Activity og widget (7).
5. Konserter (8).

Demoen (`src/data/demo/demoFestival.ts`) har de samme reglene som databasen og må følge med. Nye regler trenger tester i
`supabase/tests/db.test.mjs`. Database, `main` og appoppdatering krever hver gang et ja fra eieren.
