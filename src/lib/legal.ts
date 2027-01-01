/**
 * Privacy policy, terms, support and child safety standards (Norwegian). Served at /personvern, /vilkar, /support and
 * /barnesikkerhet — the App Store listing
 * and the sign-in screen link here. Keep in sync with what the app actually stores.
 */
export const LEGAL = {
  /** Shown as the contact address on both pages. Empty → the line is hidden. */
  contactEmail: 'alekri90@gmail.com',
  owner: 'Alexander Kristensen',
  updated: '1. januar 2027',
};

export type LegalSection = { title: string; paragraphs: string[] };

export const PRIVACY: LegalSection[] = [
  {
    title: 'Kort fortalt',
    paragraphs: [
      'Samle gjengen hjelper vennegjenger å finne en dato som passer. Vi lagrer bare det som trengs for å gjøre det, vi viser ingen reklame, vi sporer deg ikke og vi selger aldri opplysninger om deg.',
    ],
  },
  {
    title: 'Hvem er ansvarlig',
    paragraphs: [`${LEGAL.owner} er behandlingsansvarlig for opplysningene i Samle gjengen.`],
  },
  {
    title: 'Hva vi lagrer',
    paragraphs: [
      'Profil: e-postadresse (privat – brukes bare til innlogging og vises aldri for andre), visningsnavn, brukernavn, og eventuelt profilbilde og kort beskrivelse.',
      'Arrangementer: tittel, datoforslag, sted, beskrivelse, bilde, hvem som er invitert og hvilke dager hver enkelt ikke kan, og bilder som deles fra arrangementet.',
      'Utkast: velger du «Lagre og send senere», lagrer vi planen og hvem du vil invitere, til du sender eller sletter den. Bare du og dem du velger som medarrangører, ser den. Et utkast ingen har rørt på 180 dager, slettes.',
      'Gjester uten profil: navnet du skriver inn og svarene dine. Telefonen din husker en tilfeldig nøkkel slik at du kan endre svaret senere – vi kobler aldri svar til en profil basert på navn.',
      'Venner og gjenger: hvem du er venn med, venneforespørsler og hvilke gjenger du er med i.',
      'Det som skjer i Oppdag (festivaler, konserter, forestillinger og kamper): om du har trykket «Interessert» eller «Jeg skal». Bare vennene dine i appen ser det, og du kan ta det bort når du vil. Vi sletter det senest etter 18 måneder.',
      'Gjort: når en plan er ferdig, viser appen det dere gjorde som gjort i Oppdag. Det regner telefonen din ut fra planene dine. Huker du selv av noe som gjort, eller tar bort en hake, lagrer vi det. Bare du ser det, og det slettes sammen med profilen.',
      'Forslag til gjengen: telefonen din lager dem av planene du ser og listene i Oppdag. For å ta hensyn til været spør appen serveren vår om værmeldingen for en by, og den spør MET Norge. De får bare vite byen, aldri hvem som spør. Velger du by selv, lagres den bare på enheten din.',
      'Varsler: en anonym push-nøkkel for telefonen din og hvilke varsler du vil ha. Slår du på varsler i nettleseren på Android, lagrer vi adressen og nøklene nettleseren gir oss for å sende dem. Innholdet låses, så bare nettleseren din kan lese det. Slår du dem av eller logger ut, slettes de.',
      'Mobilnummer: du kan legge det inn når du lager bruker, eller senere på profilen. Det er frivillig, og er Vipps-nummeret ditt i appen. Skylder noen deg penger for et arrangement (pris, utlegg eller kinobilletter), ser de nummeret, så de kan betale deg. Ellers vises det ikke for andre. Kommer du på noe der arrangøren legger ut, og appen ikke kan varsle deg, ber vi om mobilnummeret når du svarer. Bare arrangøren ser det, og bruker det til å be deg om pengene. Du kan endre det på invitasjonen. Det slettes 30 dager etter at alt er gjort opp, og senest etter ett år. «Finn meg via nummeret» er på når du legger det inn. Da kan folk som har nummeret ditt, finne deg i appen. Du kan slå det av, og endre eller slette nummeret, under Profil.',
      'Chat: det du skriver i chatten til en plan eller en gjeng, reaksjonene dine, når du sist leste, og om du har dempet eller festet den. Varselet om en ny melding viser starten av den. Meldingene ligger der til du sletter dem eller profilen din, eller til planen eller gjengen slettes. De sendes kryptert, men er ikke ende-til-ende-kryptert.',
      'Ferier: hvor mange dere er, uker som ikke passer, hva dere har lyst på, hva dere kan bruke per person, forslag og stemmer, og når den er bestemt, hvilke dager dere er med og om dere har bestilt. De som er med, ser navn, antall, forslag, stemmer og dager. Hvem som ikke kan en uke, ser bare arrangørene. Hva du svarer om budsjett, ser ingen andre: når dere stemmer, sier appen bare om et forslag er innenfor det alle kan bruke, og bare når minst tre familier har svart. Den som har lenken, ser forslagene med fornavn, hvor dere skal og når.',
      'Festival: hvilke dager du kan, om du vil ha plass ved bord, om du blir med på vorspiel, og navnene du skriver på dem du svarer for eller melder på bord. De som er med på planen, ser det. Arrangøren kan også skrive inn hvem du kommer med, og du kan endre det. Navnene brukes bare til å telle og fordele plassene, og kobles aldri til en profil. Spør gjerne dem det gjelder først. Hvor vorspielet er, vises bare til dem som er med på planen.',
      'Mat og allergier: det du skriver når en arrangør spør hva du ikke tåler eller spiser. Bare arrangørene ser det. Det er frivillig, og du kan endre eller slette det på arrangementet.',
      'Penger: pris, utlegg og hvem som skylder hvem på et arrangement, og om det er markert som betalt. Selve betalingen skjer i Vipps, og den ser vi ikke.',
      'Kontaktlisten: hvis du trykker «Finn venner fra kontaktene», leser appen telefonnumrene i kontaktlisten din og sjekker dem mot mobilnumrene på profilene. Vi lagrer ikke kontaktlisten, navn eller numre fra den – du får bare se hvem som allerede bruker appen. Vi teller hvor mange numre du sjekker per dag, så ingen kan prøve seg fram til andres numre.',
      'Kalendersynk (valgfritt): slår du det på, legger appen arrangementene dine i kalenderen du velger, og endrer eller fjerner dem igjen. Det skjer bare på telefonen din, og ingenting fra kalenderen sendes til oss.',
      'Vis kollisjoner (valgfritt): slår du det på, leser appen tidspunkt, tittel og kalendernavn i kalenderne du har valgt, for å vise det i kalenderen og si fra hvis du allerede er opptatt. Det leses bare på telefonen din, når det trengs. Det lagres ikke, sendes ikke til oss, og bare du ser det.',
      'Telling av invitasjoner: vi teller anonymt hvor mange invitasjoner som deles, åpnes og besvares gjennom hver kanal (for eksempel Snapchat eller Melding), per dag. Tellingen inneholder ikke navn, nummer, lenke, arrangement eller noe annet som kan knyttes til deg eller til en bestemt invitasjon, og brukes bare til å se hvilke kanaler som fungerer. Lenkene som deles får et lite merke (?c=kanal) som viser hvilken app de ble delt fra.',
      'Telling av planlegging: vi teller anonymt hvor mange som begynner på en plan, og hvor langt de kommer før den blir sendt, per dag og for appen og nettsiden hver for seg. Tellingen inneholder ikke navn, konto, plan eller noe annet som kan knyttes til deg, og vi lagrer ingenting på telefonen din for å telle.',
      'Statistikk: den som driver appen, ser samlede tall for hvordan den brukes, for eksempel hvor mange planer som lages, hvor mange som svarer, og hvor mange som er aktive. Tallene viser bare antall, aldri navn eller hvem som har gjort hva, og deles ikke med andre.',
      'Blokkeringer og rapporter: hvem du har blokkert, og rapporter du sender om personer, arrangementer, gjenger eller meldinger. Rapporterer du en melding, får vi en kopi av den. Den som blir rapportert eller blokkert får ikke vite hvem det var.',
    ],
  },
  {
    title: 'Hvem som ser hva',
    paragraphs: [
      'Visningsnavn, brukernavn, profilbilde og kort beskrivelse kan sees av andre etter innstillingen du velger under Meg → Innstillinger → Personvern (Meg heter Profil i eldre versjoner av appen): «Alle», «Venner av venner» eller «Ingen». Til du velger noe annet, står den på «Alle». Da kan alle som bruker appen finne profilen din, og alle som får en lenke med brukernavnet ditt, kan åpne den. Vennene dine og de du deler et arrangement eller en gjeng med, ser profilen din uansett. E-postadressen din vises aldri. Mobilnummeret på profilen ser bare de som skylder deg penger for et arrangement. Et nummer du legger inn når du svarer på en invitasjon, ser bare arrangøren.',
      'Svarene dine på et arrangement, og hvem som inviterte deg, kan sees av arrangøren og de andre som er invitert til det samme arrangementet. Det samme gjelder bildene som deles der, inne i appen.',
      'Chatten i en plan ser alle med profil som står på planen og ikke har sagt nei. Chatten i en gjeng ser alle medlemmene som har profil. Den som kommer med senere, ser også det som er skrevet før. Gjester uten profil ser den ikke. Sier du nei eller går ut av gjengen, ser du den ikke lenger. Du og en du har blokkert, ser ikke hverandres meldinger.',
      'Selve bildefilene (profilbilder, forsidebilder og bilder fra arrangementer) ligger på lange adresser som ikke krever innlogging. Adressen vises i appen til dem som får se bildet, i forhåndsvisningen når en invitasjon deles som lenke (forsidebildet), og på en offentlig profillenke (profilbildet, når innstillingen din er «Alle»). Den som har adressen kan åpne bildet, også uten å være invitert. Del derfor ikke bilder du ikke vil at andre skal kunne videresende.',
      'Når noen deler en invitasjon som lenke, viser forhåndsvisningen i meldingsappen navnet ditt som arrangør, tittelen, datoen når den er satt og forsidebildet til arrangementet (for en gjeng: navnet og bildet til gjengen). Det ser alle som får lenken, også de som ikke bruker appen. Svar og deltakerliste vises ikke der.',
      'Arrangøren og medarrangørene ser om du har åpnet invitasjonen, om du er med uten konto, og om varsler fra appen når deg, så de vet hvem de må si fra til selv. Har du appen med varsler slått av, ser de det også. Det vet vi fordi appen din har vært logget inn de siste 60 dagene uten at telefonen tar imot varsler.',
    ],
  },
  {
    title: 'Leverandører',
    paragraphs: [
      'Vi bruker noen få leverandører for å drive tjenesten: Supabase (database, innlogging og bildelagring), Vercel (nettsiden), Resend (e-post med innloggingskoder) og Expo, Apple, Google og Mozilla (push-varsler). De behandler opplysningene bare på våre vegne.',
      'Velger du en annen valuta i et utlegg, henter appen dagens kurs fra Norges Bank. Vi sender ikke med noe om deg eller utlegget.',
    ],
  },
  {
    title: 'Hvor lenge',
    paragraphs: [
      'Opplysningene lagres så lenge du har profil. Sletter du profilen, slettes profilen, arrangementene og gjengene du har laget, bildene du har lastet opp (også bilder du har delt i andres arrangementer), vennskapene, blokkeringene, varslene, meldingene dine i chatten og push-nøklene dine. Svar du har gitt på andres arrangementer blir stående som «En gjest», uten navn. Arrangøren kan når som helst slette et arrangement med alle svar.',
      'Ber du om en kode og aldri bruker den, slettes e-postadressen etter en uke.',
    ],
  },
  {
    title: 'Dine rettigheter',
    paragraphs: [
      'Du kan se, endre og slette opplysningene dine i appen under Meg → Innstillinger → Personvern, og der kan du også slette hele profilen. Du har rett til innsyn, retting, sletting og dataportabilitet etter personvernforordningen (GDPR).',
      'Mener du at vi behandler opplysninger i strid med regelverket, kan du klage til Datatilsynet.',
    ],
  },
];

export const TERMS: LegalSection[] = [
  {
    title: 'Tjenesten',
    paragraphs: [
      'Samle gjengen er en gratis tjeneste for å planlegge sosiale arrangementer med venner. Tjenesten leveres som den er, og vi kan endre eller avslutte funksjoner.',
    ],
  },
  {
    title: 'Din bruk',
    paragraphs: [
      'Du er ansvarlig for det du skriver og laster opp, og for at du har lov til å dele bildene du bruker. Ikke bruk tjenesten til å trakassere andre, sende søppelpost eller dele ulovlig innhold.',
      'Vi kan fjerne innhold eller stenge profiler som bryter disse vilkårene.',
    ],
  },
  {
    title: 'Null toleranse for støtende innhold',
    paragraphs: [
      'Det er ikke lov å dele støtende, seksuelt, voldelig, hatefullt eller trakasserende innhold eller bilder, eller å plage andre. Vi har null toleranse for dette.',
      'Du kan rapportere en person, et arrangement eller en gjeng fra menyen «Mer» eller ved å trykke på personen, og en melding i chatten ved å trykke på den. Appen stopper noen grove hatord før meldingen sendes. Du kan blokkere personer du ikke vil ha kontakt med. Vi går gjennom rapporter innen 24 timer, fjerner innhold som bryter vilkårene og stenger profilen til den som la det ut.',
    ],
  },
  {
    title: 'Profil',
    paragraphs: [
      'Du må være minst 13 år for å opprette profil. Du kan slette profilen din når som helst i appen.',
    ],
  },
  {
    title: 'Ansvar',
    paragraphs: [
      'Vi gjør vårt beste for at tjenesten er tilgjengelig og at varsler kommer fram, men kan ikke garantere det. Vi er ikke ansvarlige for arrangementer som planlegges med tjenesten.',
    ],
  },
  {
    title: 'Personvern',
    paragraphs: ['Hvordan vi behandler opplysninger om deg står i personvernerklæringen.'],
  },
];

/** Child safety standards (Google Play CSAE policy). Public, at /barnesikkerhet. */
export const CHILD_SAFETY: LegalSection[] = [
  {
    title: 'Null toleranse for seksuell utnyttelse av barn',
    paragraphs: [
      'Samle gjengen har null toleranse for seksuelt misbruk og seksuell utnyttelse av barn (CSAE), inkludert overgrepsmateriale (CSAM), grooming, seksualisering av mindreårige og all annen kontakt eller innhold som utsetter barn for fare.',
      'Slikt innhold og slik oppførsel er forbudt i vilkårene våre. Profiler som bryter dette stenges permanent.',
    ],
  },
  {
    title: 'Aldersgrense',
    paragraphs: ['Du må være minst 13 år for å opprette profil. Appen er laget for å planlegge arrangementer med folk du kjenner, og har ingen åpen feed, ingen søk etter fremmede ut fra alder eller sted, og ingen meldinger utenom planer og gjenger. Chatten er for dem som er med på den samme planen eller i den samme gjengen, og det kan være bare to. Man kan bare legge til venner og folk man allerede er med på en plan eller i en gjeng med. Andre må selv åpne en lenke de har fått.'],
  },
  {
    title: 'Slik melder du fra i appen',
    paragraphs: [
      'Trykk på en person og velg «Rapporter», eller velg «Rapporter» fra menyen «Mer» på et arrangement eller en gjeng. En melding i chatten trykker du på, og velger «Rapporter». Velg «Bekymring for barns sikkerhet». Du kan også blokkere personen med en gang.',
      'Du kan også sende e-post til oss (se kontakt øverst) – også uten å ha profil.',
    ],
  },
  {
    title: 'Slik håndterer vi rapporter',
    paragraphs: [
      'Rapporter om barns sikkerhet behandles før alle andre, og alltid innen 24 timer. Innhold som kan være overgrepsmateriale fjernes med en gang, og profilen stenges.',
      'Vi tar vare på nødvendig informasjon og melder fra til politiet (Kripos, tips.kripos.no) og, der det er aktuelt, til NCMEC. Vi samarbeider med myndighetene i etterforskningen.',
    ],
  },
  {
    title: 'Lover vi følger',
    paragraphs: ['Vi følger norsk lov og relevante internasjonale lover om beskyttelse av barn, og Google Plays og Apples retningslinjer for barns sikkerhet.'],
  },
  {
    title: 'In English',
    paragraphs: [
      'Samle gjengen has zero tolerance for child sexual abuse and exploitation (CSAE), including child sexual abuse material (CSAM) and grooming. Users must be at least 13. Anyone can report a person, an event, a group or a chat message in the app (reason: "Bekymring for barns sikkerhet" – child safety concern) or by e-mail. Child safety reports are handled first, always within 24 hours: the content is removed, the account is banned and the case is reported to the Norwegian police (Kripos) and, where applicable, NCMEC. Contact: the e-mail address at the top of this page.',
    ],
  },
];

export const SUPPORT: LegalSection[] = [
  {
    title: 'Hvordan svarer gjestene?',
    paragraphs: [
      'Del lenken til arrangementet i gruppechatten. Gjestene åpner den i nettleseren og trykker på dagene de ikke kan – de trenger verken app eller konto.',
      'Har du valgt «Med appen» når du laget planen, lager de en bruker før de kan si ja. Den er gratis, og de trenger bare navn og e-post. «Kan ikke» kan alle svare uten.',
    ],
  },
  {
    title: 'Hvordan inviterer jeg folk til en gjeng?',
    paragraphs: ['Åpne gjengen og trykk «Inviter på Snapchat» eller «Send på andre måter». Den som åpner lenken lager en konto med e-post og er med.'],
  },
  {
    title: 'Hvordan virker chatten?',
    paragraphs: [
      'Hver plan og hver gjeng har sin egen chat. Du finner alle samlet under Chat, og øverst på planen eller gjengen. Alle med profil som er med, kan lese og skrive. Gjester uten profil ser den ikke.',
      'Trykk på en melding for å reagere, kopiere, rapportere den eller slette din egen. Vil du ikke ha varsler fra én chat, demper du den med bjella øverst.',
    ],
  },
  {
    title: 'Rapportere eller blokkere',
    paragraphs: [
      'Trykk på en person og velg «Rapporter» eller «Blokker». En melding i chatten trykker du på og rapporterer der. Arrangementer og gjenger rapporterer du fra menyen «Mer». Vi går gjennom alle rapporter innen 24 timer. Blokkerte personer fjerner du under Meg → Innstillinger → Personvern.',
    ],
  },
  {
    title: 'Logge inn',
    paragraphs: ['Skriv e-postadressen din, så sender vi en engangskode. Får du ikke koden, sjekk søppelpost-mappen eller be om en ny.'],
  },
  {
    title: 'Slette profilen',
    paragraphs: [
      'Gå til Meg (Profil i eldre versjoner) → Innstillinger → Personvern → Slett kontoen. Profilen, arrangementene og gjengene du har laget slettes med en gang. Du kan også eksportere dataene dine samme sted.',
      'Uten appen: logg inn på samlegjengen.no og gjør det samme, eller send oss en e-post fra adressen du bruker i appen (se kontakt øverst), så sletter vi kontoen innen 30 dager.',
      'Dette slettes: profil, e-postadresse, profilbilde, arrangementer og gjenger du har laget, bilder du har delt, meldinger du har skrevet i chatten, og push-nøkler. Svar du har gitt i andres arrangementer blir stående uten navn, så deres oversikt fortsatt stemmer.',
    ],
  },
];
