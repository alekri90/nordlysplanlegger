/**
 * What the front page of samlegjengen.no says, as plain text: for search engines and browsers that don't run the app.
 * scripts/open-pages.mjs puts it in the page itself. The same words as Landing.web.tsx (a test holds them together).
 */
export const FRONT = {
  title: 'Samle gjengen – finn en dag som passer alle',
  description: 'Velg noen dager og del lenken med gjengen. De trykker på dagene de ikke kan, og du ser hvilken dag som passer best. Gratis, uten app for gjestene.',
  heading: 'Finn en dag som passer alle',
  intro: [
    'Velg noen dager og del lenken med gjengen. De trykker på dagene de ikke kan, og du ser hvilken dag som passer best.',
    'Gratis. Du trenger ikke konto før du sender invitasjonen, og vennene dine trenger ikke appen for å svare.',
  ],
  steps: [
    ['Velg noen dager', 'Alle fredager, hele helger eller akkurat de dagene du vil.'],
    ['Del lenken', 'Snapchat, Messenger, WhatsApp eller SMS. Den åpnes rett i nettleseren.'],
    ['Lås dagen', 'Den beste ligger øverst. Når du låser den, får alle med appen beskjed.'],
  ],
  inside: [
    ['Hvem som kommer', 'Alle ser hvem som er med, og hvem som ikke har svart'],
    ['Ferie', 'Finn uke, sted og pris sammen, og se hvem som er der når'],
    ['Beskjeder', '«Vi møtes ved inngangen» – og alle med appen får varsel'],
    ['Avstemninger', 'Taco eller pizza? La gjengen bestemme'],
    ['Kalender', 'Legg planen rett i din egen kalender'],
    ['Utlegg', 'Se hvem som skylder hva, og gjør opp med Vipps'],
    ['Bilder', 'Alle kan dele sine bilder fra kvelden'],
  ],
} as const;

/** The pages anyone can read, and search engines may show. Everything else on the website is somebody's own. */
export const OPEN_PAGES = [
  { path: '/personvern', title: 'Personvern', description: 'Hva Samle gjengen lagrer, hvorfor, og hvordan du får det slettet. Ingen reklame, ingen sporing.' },
  { path: '/vilkar', title: 'Vilkår', description: 'Vilkårene for å bruke Samle gjengen.' },
  { path: '/support', title: 'Hjelp og kontakt', description: 'Hjelp med Samle gjengen: invitasjoner, svar, varsler og konto. Slik kontakter du oss.' },
  { path: '/barnesikkerhet', title: 'Barns sikkerhet', description: 'Slik beskytter Samle gjengen barn, og slik melder du fra.' },
] as const;
