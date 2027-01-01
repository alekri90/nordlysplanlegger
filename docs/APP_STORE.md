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

App Store Connect → appen → **App Store** → versjon 1.5.6.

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
> • Gjestene trykker på dagene de ikke kan, rett i nettleseren
> • Se svarene komme inn live, med den beste datoen øverst
> • Lås datoen, og alle får beskjed og kan legge den rett i kalenderen
>
> MER ENN EN DATO
> • Ferie sammen: hvilke uker som passer, forslag med pris, og avstemning om hvor dere skal. Bli med hele turen eller noen dager
> • Vet dere ikke hva dere vil? La gjengen foreslå og stemme mens dere finner dagen
> • Sommerfest: program, påmelding med frist, og plass til dem folk tar med seg
> • Festival: stem på dag, og se hvem som er påmeldt og har betalt
> • Oppdag: ideer til noe nytt, og festivaler, konserter, turer og spisesteder på Sørlandet
> • Ferdige opplegg for bursdag, hyttetur, spillkveld og mer, eller bygg ditt eget med program, oppgaver og utlegg
> • Chat i hver plan og gjeng, samlet på ett sted
> • Oppgaver: alle velger hva de tar seg av, eller du spør en av dem
> • Hvem kjører, og hva folk ikke tåler
> • Utlegg: appen regner ut hvem som skylder hvem med færrest mulig betalinger, og dere gjør opp med Vipps
> • Trenger du alle i appen? Velg det når du deler lenken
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
> planlegge,dato,avtale,venner,ferie,tur,middag,fest,kalender,avstemning,invitasjon,arrangement,utlegg

**Kategori:** Sosiale nettverk (primær), Livsstil (sekundær)

**Nettadresser**
- Støtte: `https://samlegjengen.no/support`
- Personvernerklæring: `https://samlegjengen.no/personvern`

**Opphavsrett:** `2027 Alexander Kristensen`

## 3. Aldersgrense

App Store Connect → **App-informasjon** → Aldersgrense → Rediger. Svar **Nei/Ingen** på alle spørsmål om vold, sex, banning, skremmende innhold, dating, helse og gambling, men:

| Spørsmål | Svar |
|---|---|
| Brukergenerert innhold / meldinger mellom brukere | **Ja** – brukere kan dele bilder og tekst med venner og inviterte, og chatte i planer og gjenger de er med i |
| Moderering: kan brukere rapportere og blokkere? | **Ja** |
| Alkohol, tobakk eller rusmidler, bruk eller omtale | **Sjelden** – forslag på ta med-lista, som juleøl, akevitt og bobler |
| Ubegrenset nettilgang | **Nei** |

Aldersgrensen er **13+** overalt: vilkårene, personvernerklæringen, påloggingen i appen, nettsiden og butikkene sier det samme. «Sjelden» omtale av alkohol gir 13+ hos Apple. Viser App Store Connect noe lavere, velg **Overstyr til høyere aldersgrense** (Override to Higher Age Rating) → **13+**. Apple krever det når vilkårene har en høyere grense. Appen har ikke innkjøp. Chatten finnes bare i planer og gjenger man er med i (det kan være bare to personer), og man kan bare legge til venner og folk man allerede er med på noe med.

## 4. Personvern i App Store («App Privacy»)

Gått gjennom mot databasen 23. desember 2026. Endret siden forrige innsending: **telefonnummer**, **kontakter**, **helse**, **annen økonomisk informasjon** og **produktinteraksjon** er nye.

Trykk **Rediger** ved «Datatyper», kryss av for alt i tabellen, og svar slik på hver:

| Datatype | Hva det er hos oss | Formål | Knyttet til brukeren? | Sporing? |
|---|---|---|---|---|
| Kontaktinfo → Navn | visningsnavn, også navnet en gjest skriver | Appfunksjonalitet | Ja | Nei |
| Kontaktinfo → E-postadresse | innlogging | Appfunksjonalitet | Ja | Nei |
| Kontaktinfo → **Telefonnummer** | mobilnummeret, frivillig. Spurt om når man lager bruker, så venner finner hverandre, og brukt til Vipps | Appfunksjonalitet | Ja | Nei |
| Helse og trening → **Helse** | allergier, når arrangøren spør om mat. Bare arrangøren ser dem | Appfunksjonalitet | Ja | Nei |
| Økonomisk informasjon → **Annen økonomisk informasjon** | pris, utlegg og hvem som skylder hvem | Appfunksjonalitet | Ja | Nei |
| Kontakter → **Kontakter** | vennelisten i appen (Apple regner den som kontakter) | Appfunksjonalitet | Ja | Nei |
| Brukerinnhold → Bilder eller videoer | profil-, forside- og arrangementsbilder | Appfunksjonalitet | Ja | Nei |
| Brukerinnhold → **E-poster eller tekstmeldinger** | chatten i planer og gjenger | Appfunksjonalitet | Ja | Nei |
| Brukerinnhold → Annet brukerinnhold | arrangementer, svar, beskjeder, avstemninger, ferier, gjenger, rapporter (ikke chatten, som står under) | Appfunksjonalitet | Ja | Nei |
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

> Sign in: tap "Logg inn" → "Logg inn med passord" and use the account above. Regular users sign in with a one-time code sent by e-mail; guests can answer most invitations in the browser without an account (an organizer can require one for an event with payments or a program). The app may ask for a mobile number; it is optional ("Senere").
>
> User-generated content (guideline 1.2): users can report a person (tap the person → "Rapporter"), an event or its photos (event → "Mer" → "Rapporter arrangementet") and a group (group → "…" → "Rapporter gjengen") and a chat message (tap the message → "Rapporter"), and block a person (tap the person → "Blokker"; blocked users are listed under Meg → Innstillinger → Personvern). Reports are reviewed by the developer within 24 hours. Chat exists only inside an event or a group the user is part of (which can be as few as two people). Users can only add friends, or people they already share an event or a group with; anyone else has to open an invitation link themselves. Slurs and encouragement of self-harm are refused before they are sent, organizers and group admins can remove any message, and users who have blocked each other don't see each other's messages. The terms (/vilkar) state zero tolerance for objectionable content.
>
> Account deletion: Meg → Innstillinger → Personvern → "Slett kontoen".

## 6. Skjermbilder

Ti ferdige bilder ligger i `butikkbilder/1.5.6/App Store/` (ikke i git), i to størrelser: `iPhone 6,9` (1320 × 2868) og `iPhone 6,1` (1179 × 2556). Slett de gamle og last opp i nummerrekkefølgen. Begge størrelsene må byttes, ellers viser mindre telefoner de gamle.

De tre første er de som vises i søket: finn dagen, svar på lenken og festen.

## Versjon 1.5.6 (januar 2027)

Lim inn i App Store Connect → versjon 1.5.6. Bruk det nyeste 1.5.6-bygget:

- **Undertittel:** Finn en dag som passer alle
- **Hva er nytt i denne versjonen:**

> Nå er det enklere å arrangere, og enklere å være gjest:
>
> • Chat: skriv sammen i hver plan og gjeng. Alle samtalene ligger samlet under Chat.
> • Ferdige opplegg: velg bursdag, hyttetur, spillkveld og mer, og endre det du vil.
> • Bygg ditt eget: legg til program, oppgaver, utlegg, påmelding og egne bokser, også etter at planen er sendt.
> • Oppgaver: alle velger hva de tar seg av, eller du spør en av dem. Appen minner dem på det.
> • Alt som venter på svar fra deg, ligger samlet på Hjem. Tallet på ikonet viser hvor mange invitasjoner som venter.
> • Sommerfest: program, påmelding med frist, og plass til dem folk tar med seg.
> • Festival: stem på dag, meld på deg og dem du har med, og se hvem som har betalt.
> • Oppdag har fått festivaler, konserter, turer, aktiviteter og spisesteder på Sørlandet.
> • Utlegg: be alle legge inn sine, og gjør opp med færrest mulig betalinger.
> • Plan, oppgaver, folk og penger har hver sin fane.
> • Lag planen ferdig sammen med noen før du sender den ut.
> • Velg om gjestene kan svare rett på lenken, eller trenger appen.
> • Ny side for deg, med det du har gjort og økonomien din.
> • Svaret ditt følger med når du først svarte som gjest.
> • Mange små forbedringer og rettelser.

## 7. Send til vurdering

Versjonen → **Bygg** → velg siste bygg. Eksportspørsmålet er allerede besvart i appen (ingen kryptering ut over standard). Trykk **Legg til for vurdering** → **Send til vurdering**. Vanligvis 1–3 dager.

## Rapporter – slik følger du dem opp

Rapporter havner i Supabase → **Table Editor** → `content_reports` (nyeste øverst, `status = open`). Apple forventer at de håndteres innen 24 timer:

- Se på innholdet (`target_user_id`, `event_id`, `group_id`, eller `message_body` når det gjelder en melding i chatten).
- Fjern det som bryter vilkårene (slett raden for arrangementet/bildet/meldingen (`chat_messages`, `id` = `chat_message_id`), eller brukeren under Authentication → Users).
- Sett `status` til `handled`.

## Etter godkjenning

- Sett `APP_STORE_URL` i `src/lib/config.ts` til `https://apps.apple.com/app/id6819851126` (da vises nedlastingslenken for gjester).
