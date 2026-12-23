# App Store – innsending

Alt som skal limes inn i App Store Connect, og stegene i riktig rekkefølge.

## Allerede gjort

- Apple Developer Program og Expo-konto (`nordlys-kapital`).
- Prosjektet er koblet til EAS. ID-en `623cc93d-c24b-46f6-aac0-0fa470305919` står som standardverdi i `app.config.ts` (offentlig, ikke hemmelig).
- Miljøvariabler i EAS (miljø *production*, *Plain text*): `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_WEB_URL` = `https://samlegjengen.no`.
- Appen finnes i App Store Connect (ASC App ID `6819851126`, pakke-ID `no.nordlys.planlegger`), og bygg sendes til TestFlight.
- Universal links: Team ID `9795ZWN3D3` ligger i `public/.well-known/apple-app-site-association`.
- Rapportering og blokkering (retningslinje 1.2), støtteside, kontoslett i appen, personvernmanifest.

## 1. Nytt bygg til TestFlight

```bash
npx eas-cli@latest build --platform ios --profile production --auto-submit --non-interactive
```

Sertifikater og App Store Connect-nøkkel ligger hos EAS, så det går uten spørsmål. Bygget dukker opp i TestFlight 10–30 minutter etter at det er ferdig. Navnet under ikonet er «Samle»; i App Store heter appen «Samle gjengen» (App Store Connect → App-informasjon → Navn). Bundle-ID-en er fortsatt `no.nordlys.planlegger`.

## 2. App Store-oppføring

App Store Connect → appen → **App Store** → versjon 1.0.

**Undertittel** (maks 30 tegn)
> Finn en dag som passer alle

**Reklametekst** (maks 170 tegn)
> Finn en dag som passer alle – uten endeløse meldingstråder. Gjestene trykker på dagene de ikke kan, og du ser med en gang hvilken dag som fungerer.

**Beskrivelse**
> Det er alltid noen som ikke kan. Samle gjengen finner dagen der flest kan – på sekunder.
>
> SLIK FUNGERER DET
> • Lag et arrangement på under et halvt minutt og velg noen datoer
> • Del lenken på Snapchat, Messenger eller i gruppechatten
> • Gjestene trykker på dagene de ikke kan – ingen app eller konto nødvendig
> • Se svarene komme inn live, med den beste datoen øverst
> • Lås datoen, og alle får beskjed og kan legge den rett i kalenderen
>
> MER ENN EN DATO
> • Ferie sammen: hvilke uker som passer, forslag med pris, og avstemning om hvor dere skal. Bli med hele turen eller noen dager
> • Vet dere ikke hva dere vil? La gjengen foreslå og stemme mens dere finner dagen
> • Oppdag: ideer til noe nytt å gjøre sammen
> • Hvem tar med hva, hvem kjører, og hva folk ikke tåler
> • Utlegg og pris: appen regner ut hvem som skylder hvem, og dere gjør opp med Vipps
>
> LAGET FOR GJENGEN
> • Lagre faste gjenger, så inviterer du alle med ett trykk
> • Inviter nye inn i gjengen med en lenke
> • Legg til venner med brukernavn eller QR-kode
> • Del bilder fra kvelden med de som var der
> • Få varsel når noen svarer og når datoen er satt
>
> ENKELT OG PRIVAT
> • Ingen reklame, ingen feed, ingen følgere
> • E-postadressen din vises aldri for andre
> • Du bestemmer selv hvem som kan finne deg, og kan blokkere og rapportere

**Nøkkelord** (maks 100 tegn, kommaseparert)
> planlegge,dato,avtale,venner,gjeng,middag,fest,kalender,doodle,avstemning,invitasjon,arrangement

**Kategori:** Sosiale nettverk (primær), Livsstil (sekundær)

**Nettadresser**
- Støtte: `https://samlegjengen.no/support`
- Personvernerklæring: `https://samlegjengen.no/personvern`

**Opphavsrett:** `2026 Alexander Kristensen`

## 3. Aldersgrense

App Store Connect → **App-informasjon** → Aldersgrense → Rediger. Svar **Nei/Ingen** på alle spørsmål om vold, sex, rus, gambling osv., men:

| Spørsmål | Svar |
|---|---|
| Brukergenerert innhold / meldinger mellom brukere | **Ja** – brukere kan dele bilder og tekst med venner og inviterte |
| Moderering: kan brukere rapportere og blokkere? | **Ja** |
| Ubegrenset nettilgang | **Nei** |

Aldersgrensen er **13+** overalt: vilkårene, personvernerklæringen, påloggingen i appen, nettsiden og butikkene sier det samme. Etter svarene over skal App Store Connect vise 13+. Viser den noe annet (for eksempel 12+ fra en eldre vurdering), åpne Aldersgrense igjen, svar på alle spørsmålene på nytt og lagre, så utgaven som sendes inn har 13+. Appen har ikke innkjøp eller åpne meldinger mellom fremmede.

## 4. Personvern i App Store («App Privacy»)

Gått gjennom mot databasen 23. desember 2026. Endret siden forrige innsending: **telefonnummer**, **kontakter**, **helse**, **annen økonomisk informasjon** og **produktinteraksjon** er nye.

Trykk **Rediger** ved «Datatyper», kryss av for alt i tabellen, og svar slik på hver:

| Datatype | Hva det er hos oss | Formål | Knyttet til brukeren? | Sporing? |
|---|---|---|---|---|
| Kontaktinfo → Navn | visningsnavn, også navnet en gjest skriver | Appfunksjonalitet | Ja | Nei |
| Kontaktinfo → E-postadresse | innlogging | Appfunksjonalitet | Ja | Nei |
| Kontaktinfo → **Telefonnummer** | Vipps-nummeret, frivillig | Appfunksjonalitet | Ja | Nei |
| Helse og trening → **Helse** | allergier, når arrangøren spør om mat. Bare arrangøren ser dem | Appfunksjonalitet | Ja | Nei |
| Økonomisk informasjon → **Annen økonomisk informasjon** | pris, utlegg og hvem som skylder hvem | Appfunksjonalitet | Ja | Nei |
| Kontakter → **Kontakter** | vennelisten i appen (Apple regner den som kontakter) | Appfunksjonalitet | Ja | Nei |
| Brukerinnhold → Bilder eller videoer | profil-, forside- og arrangementsbilder | Appfunksjonalitet | Ja | Nei |
| Brukerinnhold → Annet brukerinnhold | arrangementer, svar, beskjeder, avstemninger, ferier, gjenger, rapporter | Appfunksjonalitet | Ja | Nei |
| Identifikatorer → Bruker-ID | profil-ID og brukernavn | Appfunksjonalitet | Ja | Nei |
| Identifikatorer → Enhets-ID | push-nøkkelen | Appfunksjonalitet | Ja | Nei |
| Bruksdata → **Produktinteraksjon** | anonym telling per dag: hvor langt folk kommer når de lager en plan, og hvilke kanaler invitasjoner deles i | Analyse | **Nei** | Nei |

Ikke samlet inn: plassering (steder skrives inn for hånd), betalingsinformasjon (betalingen skjer i Vipps), kjøpshistorikk, nettleser- og søkehistorikk, diagnostikk.

Telefonens egen kontaktliste lagres ikke: numrene sjekkes mot profilene når brukeren trykker «Finn venner fra kontaktene», og glemmes. Allergier står for seg fordi Apple vil ha det slik når appen spør om akkurat det.

## 5. Testbruker for Apple

Apple kan ikke motta e-postkoder. Lag en egen testbruker **med passord**:

1. Supabase → **Authentication** → **Users** → *Add user* → *Create new user*: f.eks. `appreview.planlegger@gmail.com` og et sterkt passord, **Auto Confirm User** på.
2. Logg inn i appen med «Logg inn med passord». Sett visningsnavn «App Review», lag en gjeng og ett arrangement, så Apple ser noe innhold.
3. App Store Connect → versjonen → **App Review Information**: kryss av for innlogging, fyll inn e-post og passord, kontaktinfo (navn, telefon, `alekri90@gmail.com`) og dette notatet:

> Sign in: tap "Logg inn" → "Logg inn med passord" and use the account above. Regular users sign in with a one-time code sent by e-mail; guests can answer an invitation in the browser without an account.
>
> User-generated content (guideline 1.2): users can report a person (tap the person → "Rapporter"), an event or its photos (event → "Mer" → "Rapporter arrangementet") and a group (group → "…" → "Rapporter gjengen"), and block a person (tap the person → "Blokker"; blocked users are listed under Profil → Innstillinger → Personvern). Reports are reviewed by the developer within 24 hours. The terms (/vilkar) state zero tolerance for objectionable content.
>
> Account deletion: Meg (the tab is called Profil until the first update has loaded) → Innstillinger → Personvern → "Slett kontoen".

## 6. Skjermbilder

Påkrevd: iPhone 6,9" (1320 × 2868), 3–10 bilder. Ta dem på en iPhone 15/16/17 Pro Max eller Plus (sideknapp + volum opp) fra TestFlight-appen. Forslag:

1. Forsiden med arrangementer
2. «Når passer det?» / velg datoer
3. Resultater med beste dato øverst
4. Invitasjonen slik gjestene ser den
5. En gjeng med «Inviter på Snapchat»

Har du ikke en så stor iPhone, si fra, så lager jeg dem fra simulator/nettversjonen.

## Versjon 1.5.5 (desember 2026)

Lim inn i App Store Connect → versjon 1.5.5. Bruk siste bygg (34 eller nyere). Bygg 33 og eldre mangler ferie, Oppdag og den nye vennesiden når appen åpnes første gang:

- **Undertittel:** Finn en dag som passer alle
- **Hva er nytt i denne versjonen:**

> Hva er nytt:
> - Planlegg ferie sammen: hvem som blir med, hvilke uker som passer, forslag med pris, avstemning og hvem som er der når. Eller si hvor du skal, så kan andre bli med hele turen eller noen dager.
> - Oppdag: finn på noe nytt å gjøre sammen, og planlegg det med en gang.
> - Ny profil og venneside. Marker vennene du vil finne på noe med, og planlegg med alle på én gang.
> - Utlegg på ferie deles per natt, også i andre valutaer.
> - Ledige plasser? Si fra til dem som kommer, eller be en av dem invitere flere.
> - Vet dere ikke hva dere skal gjøre? La gjengen foreslå og stemme mens dere finner en dag.
> - Appen åpner som vanlig også uten nett, og sier fra når noe ikke gikk.
> - Arrangøren ser hvem som ikke får varsler, og kan dele lenken med dem på nytt.
> - Gjester svarer på invitasjonen rett i nettleseren. Henter de appen fra invitasjonen, kan de lime den inn når appen åpnes første gang.
> - Velg selv hva du vil få varsel om, i innstillingene.
> - Ingen kan svare på en plan som er avlyst.
> - Appen er for alle fra 13 år.
> - Mange små forbedringer og rettelser.

## 7. Send til vurdering

Versjonen → **Bygg** → velg siste bygg. Eksportspørsmålet er allerede besvart i appen (ingen kryptering ut over standard). Trykk **Legg til for vurdering** → **Send til vurdering**. Vanligvis 1–3 dager.

## Rapporter – slik følger du dem opp

Rapporter havner i Supabase → **Table Editor** → `content_reports` (nyeste øverst, `status = open`). Apple forventer at de håndteres innen 24 timer:

- Se på innholdet (`target_user_id`, `event_id` eller `group_id`).
- Fjern det som bryter vilkårene (slett raden for arrangementet/bildet, eller brukeren under Authentication → Users).
- Sett `status` til `handled`.

## Etter godkjenning

- Sett `APP_STORE_URL` i `src/lib/config.ts` til `https://apps.apple.com/app/id6819851126` (da vises nedlastingslenken for gjester).
