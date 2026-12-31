import { ACTIVITY_TYPES, type ActivityTypeId } from './activities.ts';
import { defaultCoverFor, suggestCategory } from './categories.ts';
import { inSeason, type MonthDay, type Window } from './ideas.ts';

/**
 * Every activity on «Oppdag»: what it is in one line, where it happens, what it costs and how many it takes.
 * Plain config, so a new activity is one line here (and a picture in activityPhotos.ts, if it needs its own).
 *
 * The rules (checked by the tests): a hook of at most 60 characters, with a full stop only when it is more than one sentence; nothing about drinking; no brands,
 * venues or prices; suitable from 13; and an activity tied to a time of year says when.
 */
export type IdeaPlace = 'home' | 'outside' | 'town' | 'trip';

export type Idea = {
  title: string;
  hook: string;
  theme: ThemeId;
  where: IdeaPlace[];
  /** 0 free · 1 a little · 2 a ticket or equipment to pay for. */
  cost: 0 | 1 | 2;
  /** The fewest and the most it works well for (null: no upper limit). */
  people: [min: number, max: number | null];
  /** Can happen the same evening, with what people already have. */
  tonight?: true;
  /** When in the year; without it, all year. */
  when?: Window;
  /** Opens the activity's own steps (sauna master, menu, distance …). */
  kit?: ActivityTypeId;
  /** Other words people search for. */
  also?: string;
  /** Only where you look for it: never the idea of the day or a suggestion. */
  quiet?: true;
};

export type ThemeId = 'food' | 'games' | 'make' | 'move' | 'nature' | 'town' | 'calm' | 'party' | 'weekend' | 'work';
export type Theme = { id: ThemeId; label: string; /** An activity whose picture stands for the theme. */ cover: string };

export const THEMES: Theme[] = [
  { id: 'food', label: 'Rundt bordet', cover: 'Tacokveld' },
  { id: 'games', label: 'Spill og konkurranse', cover: 'Femkamp' },
  { id: 'nature', label: 'Ut i naturen', cover: 'Bålkveld' },
  { id: 'move', label: 'Kom i bevegelse', cover: 'Buldring' },
  { id: 'make', label: 'Lag og fiks noe', cover: 'Malekveld' },
  { id: 'town', label: 'Rundt i byen', cover: 'Fototur' },
  { id: 'calm', label: 'Ta det rolig', cover: 'Seriekveld' },
  { id: 'party', label: 'Feiring og høytid', cover: 'Overraskelsesfest' },
  { id: 'weekend', label: 'Bort en helg', cover: 'Roadtrip' },
  { id: 'work', label: 'Med kollegaene', cover: 'Teambuilding' },
];

const LAST_DAY = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
/** Whole months, also across new year: months(9, 3) is September to March. */
const months = (from: number, to: number): Window => ({ from: [from, 1], to: [to, LAST_DAY[to - 1]] });
const days = (from: MonthDay, to: MonthDay): Window => ({ from, to });

export const CATALOG: Idea[] = [
  // Rundt bordet
  { title: 'Tacokveld', theme: 'food', hook: 'Alle bygger sin egen, og ingen trenger oppskrift', where: ['home'], cost: 1, people: [3, 12], tonight: true },
  { title: 'Pizzakveld', theme: 'food', hook: 'Kjevle, topping og en ovn som aldri får hvile', where: ['home'], cost: 1, people: [2, 10], tonight: true },
  { title: 'Middagsselskap', theme: 'food', hook: 'Dekk langbordet og sett en meny', where: ['home'], cost: 1, people: [4, 10], kit: 'dinner', also: 'middag hjemme' },
  { title: 'Knytteknute', theme: 'food', hook: 'Alle tar med én ting, så blir det et måltid', where: ['home', 'outside'], cost: 1, people: [4, null], kit: 'potluck', also: 'spleisemiddag koldtbord' },
  { title: 'Sushikveld', theme: 'food', hook: 'Rull selv. De skjeve smaker like godt.', where: ['home'], cost: 1, people: [2, 8] },
  { title: 'Dumplingkveld', theme: 'food', hook: 'Brett sammen, så er fatet fullt før du vet det', where: ['home'], cost: 1, people: [2, 8] },
  { title: 'Vaffelkveld', theme: 'food', hook: 'Ett jern, en bolle røre og alle rundt kjøkkenbenken', where: ['home'], cost: 1, people: [2, 12], tonight: true, also: 'vafler' },
  { title: 'Suppekveld', theme: 'food', hook: 'Én stor gryte, godt brød og mange skåler', where: ['home'], cost: 1, people: [3, 12], tonight: true, when: months(9, 4) },
  { title: 'Fonduekveld', theme: 'food', hook: 'Gryta midt på bordet, og ingen har det travelt', where: ['home'], cost: 1, people: [2, 8], when: months(10, 3) },
  { title: 'Tapaskveld', theme: 'food', hook: 'Mange små retter, og alle smaker på alt', where: ['home', 'town'], cost: 1, people: [2, 10] },
  { title: 'Matlagingskveld', theme: 'food', hook: 'Velg en rett ingen av dere har laget før', where: ['home'], cost: 1, people: [2, 8] },
  { title: 'Verdensmiddag', theme: 'food', hook: 'Trekk et land, og lag middag derfra', where: ['home'], cost: 1, people: [3, 8] },
  { title: 'Vandremiddag', theme: 'food', hook: 'Forrett hos én, hovedrett hos neste', where: ['home', 'town'], cost: 1, people: [6, 16] },
  { title: 'Middagsklubb', theme: 'food', hook: 'Én middag i måneden, og dere bytter på å være vert', where: ['home'], cost: 1, people: [4, 10] },
  { title: 'Bakekonkurranse', theme: 'food', hook: 'Samme kake, hver sin vri, og alle er dommere', where: ['home'], cost: 1, people: [3, 10], also: 'baking kake' },
  { title: 'Brunsj', theme: 'food', hook: 'En god grunn til å møtes midt på dagen', where: ['home', 'town'], cost: 1, people: [2, 10], also: 'frokost lunsj' },
  { title: 'Grillkveld', theme: 'food', hook: 'Tenn grillen, og la alle ta med sitt eget', where: ['home', 'outside'], cost: 1, people: [3, null], when: months(4, 9), also: 'grilling ute' },
  { title: 'Restaurantbesøk', theme: 'food', hook: 'Noen andre lager maten, og dere bare prater', where: ['town'], cost: 2, people: [2, 10], also: 'spise ute' },
  { title: 'Fastelavnsboller', theme: 'food', hook: 'Fyll dem med krem, og ta den første selv', where: ['home'], cost: 1, people: [2, 10], when: { easter: [60, -47] }, also: 'fastelavn baking' },

  // Spill og konkurranse
  { title: 'Spillkveld', theme: 'games', hook: 'Finn fram spillene, og avgjør hvem som tar oppvasken', where: ['home'], cost: 0, people: [3, 8], tonight: true, also: 'brettspill' },
  { title: 'Spillturnering', theme: 'games', hook: 'Tre spill, én tavle og en vandrepokal', where: ['home'], cost: 0, people: [4, 12], also: 'brettspill' },
  { title: 'Quizkveld', theme: 'games', hook: 'Del i lag, og finn ut hvem som egentlig kan noe', where: ['home', 'town'], cost: 0, people: [4, null] },
  { title: 'Musikkquiz', theme: 'games', hook: 'Fem sekunder av låta. Hvem tar den først?', where: ['home'], cost: 0, people: [3, 12], tonight: true },
  { title: 'Kortkveld', theme: 'games', hook: 'En kortstokk er alt dere trenger', where: ['home'], cost: 0, people: [2, 6], tonight: true, also: 'kortspill' },
  { title: 'Pokerkveld', theme: 'games', hook: 'Kort, sjetonger og ditt beste pokerfjes', where: ['home'], cost: 1, people: [4, 9], kit: 'poker', quiet: true },
  { title: 'Gamingkveld', theme: 'games', hook: 'Samme sofa, hver sin kontroller', where: ['home'], cost: 0, people: [2, 8], tonight: true, also: 'dataspill' },
  { title: 'Karaokekveld', theme: 'games', hook: 'Velg låta du egentlig kan utenat', where: ['home', 'town'], cost: 0, people: [3, 12], tonight: true, also: 'synge sang' },
  { title: 'Presentasjonskveld', theme: 'games', hook: 'Fem minutter hver om noe du kan altfor mye om', where: ['home'], cost: 0, people: [3, 10], also: 'powerpoint' },
  { title: 'Tegn og gjett', theme: 'games', hook: 'De dårligste tegnerne gir de beste kveldene', where: ['home'], cost: 0, people: [4, 10], tonight: true, also: 'tegne mime' },
  { title: 'Sjakkturnering', theme: 'games', hook: 'Korte partier, og alle møter alle', where: ['home'], cost: 0, people: [2, 8] },
  { title: 'Rollespillkveld', theme: 'games', hook: 'Én forteller historien, og resten er helter', where: ['home'], cost: 0, people: [3, 6] },
  { title: 'Femkamp', theme: 'games', hook: 'Fem øvelser, to lag og en premie ingen vil ha', where: ['outside', 'home'], cost: 0, people: [4, null], also: 'lek ute konkurranse' },
  { title: 'Rebusløp', theme: 'games', hook: 'Oppgaver rundt i byen, og første lag i mål vinner', where: ['town', 'outside'], cost: 0, people: [4, null] },
  { title: 'Bowling', theme: 'games', hook: 'Leide sko, høye rop og kanskje en strike', where: ['town'], cost: 2, people: [2, 12] },
  { title: 'Minigolf', theme: 'games', hook: 'Atten hull, og ingen er for god til å bomme', where: ['town', 'outside'], cost: 1, people: [2, 8], when: months(4, 10) },
  { title: 'Shuffleboard', theme: 'games', hook: 'Lett å lære, og vanskelig å gi seg', where: ['town'], cost: 1, people: [2, 8] },
  { title: 'Dartkveld', theme: 'games', hook: 'Tre piler hver, og poengene på tavla', where: ['town', 'home'], cost: 1, people: [2, 8] },
  { title: 'Biljard', theme: 'games', hook: 'Ett bord, to køer og god tid til å prate', where: ['town'], cost: 1, people: [2, 6] },
  { title: 'Curling', theme: 'games', hook: 'Skli, kost og rop. De fleste er like ferske.', where: ['town'], cost: 2, people: [4, 8], when: months(10, 3) },
  { title: 'Escape room', theme: 'games', hook: 'Hvem holder hodet kaldt når klokka går?', where: ['town'], cost: 2, people: [2, 6], also: 'rømningsrom' },
  { title: 'Gokart', theme: 'games', hook: 'Full gass, og en runde til for den som tapte', where: ['town'], cost: 2, people: [3, 12] },
  { title: 'Paintball', theme: 'games', hook: 'To lag, mye løping og noen blåmerker', where: ['outside'], cost: 2, people: [6, null], when: months(4, 10), also: 'lasertag' },
  { title: 'Kubb', theme: 'games', hook: 'Kast, velt og feir på plenen', where: ['outside'], cost: 0, people: [2, 12], when: months(5, 9) },
  { title: 'Boccia', theme: 'games', hook: 'Kula nærmest vinner, på gress eller grus', where: ['outside'], cost: 0, people: [2, 8], when: months(4, 10), also: 'petanque kuler' },

  // Ut i naturen
  { title: 'Søndagstur', theme: 'nature', hook: 'Lett sekk, god tid og samme sti som sist', where: ['outside'], cost: 0, people: [2, 12], also: 'tur i skogen skogstur' },
  { title: 'Gåtur', theme: 'nature', hook: 'Ingen plan. Bare gå, og snakk dere ferdige.', where: ['outside'], cost: 0, people: [2, 4], tonight: true, also: 'spasertur' },
  { title: 'Fjelltur', theme: 'nature', hook: 'Merket sti, matpakke og utsikt på toppen', where: ['trip'], cost: 0, people: [2, 10], when: months(5, 10), kit: 'hike' },
  { title: 'Dagsturhytte', theme: 'nature', hook: 'Fyr i ovnen, finn fram matpakka og bla i en bok', where: ['outside', 'trip'], cost: 0, people: [2, 8], also: 'dagsturhytta tur i skogen turhytte' },
  { title: 'Vaffeltur', theme: 'nature', hook: 'Gå til noen som steker, og spis vaflene ute', where: ['outside'], cost: 1, people: [2, 10], also: 'vaffelbu vafler turkafé søndagstur' },
  { title: 'Bålkveld', theme: 'nature', hook: 'Ved, pølser og en god stein å sitte på', where: ['outside'], cost: 0, people: [3, 12], when: days([9, 16], [4, 14]), also: 'bål bålkos' },
  { title: 'Kveldstur', theme: 'nature', hook: 'Hodelykt på, og en kjent sti i mørket', where: ['outside'], cost: 0, people: [2, 8], tonight: true, when: months(10, 3) },
  { title: 'Nordlysjakt', theme: 'nature', hook: 'Klar himmel, varme klær og kakao på termosen', where: ['outside', 'trip'], cost: 0, people: [2, 8], when: months(9, 3) },
  { title: 'Stjernekikking', theme: 'nature', hook: 'Kom dere vekk fra lyset, legg dere ned og se opp', where: ['outside'], cost: 0, people: [2, 8], when: months(9, 3) },
  { title: 'Skitur', theme: 'nature', hook: 'Oppkjørte spor, kakao og appelsin i sekken', where: ['outside'], cost: 0, people: [2, 10], when: months(12, 4), also: 'langrenn' },
  { title: 'Trugetur', theme: 'nature', hook: 'Truger på, og rett ut i skogen', where: ['outside'], cost: 1, people: [2, 8], when: months(12, 4) },
  { title: 'Akedag', theme: 'nature', hook: 'Finn en trygg bakke, og kjør om kapp til det mørkner', where: ['outside'], cost: 0, people: [2, 12], when: months(12, 3), also: 'aking akebrett' },
  { title: 'Snøballkrig', theme: 'nature', hook: 'To lag, to snøborger og våte votter', where: ['outside'], cost: 0, people: [4, null], when: months(12, 3), also: 'snø snømann' },
  { title: 'Isbading', theme: 'nature', hook: 'Aldri alene. Fort uti, fort opp og varme klær klare.', where: ['outside'], cost: 0, people: [2, 8], when: months(11, 3), also: 'vinterbading kaldbad' },
  { title: 'Telttur', theme: 'nature', hook: 'Ett telt, et stormkjøkken og morgenkaffe ute', where: ['trip'], cost: 0, people: [2, 8], when: months(5, 9), also: 'camping' },
  { title: 'Hengekøyetur', theme: 'nature', hook: 'Finn to trær, og bli der til det mørkner', where: ['trip', 'outside'], cost: 0, people: [2, 6], when: months(5, 9) },
  { title: 'Morgenbad', theme: 'nature', hook: 'Et dypp før dagen begynner, og kaffe på brygga', where: ['outside'], cost: 0, people: [2, 8], when: months(5, 9), also: 'bading' },
  { title: 'Stranddag', theme: 'nature', hook: 'Pledd, kortstokk og ingen klokke', where: ['outside'], cost: 0, people: [2, null], when: months(6, 8), also: 'bading strandtur' },
  { title: 'Piknik', theme: 'nature', hook: 'Pledd i parken, og alle tar med noe godt', where: ['outside'], cost: 1, people: [2, null], when: months(5, 9) },
  { title: 'Padletur', theme: 'nature', hook: 'Rolig vann, redningsvest og niste', where: ['outside', 'trip'], cost: 2, people: [2, 8], when: months(5, 9), also: 'kajakk kano sup padling' },
  { title: 'Båttur', theme: 'nature', hook: 'Vestene på, og legg til der det er fint', where: ['trip'], cost: 1, people: [2, 10], when: months(5, 9) },
  { title: 'Krabbefiske', theme: 'nature', hook: 'Klesklype, snor og et blåskjell, så er dere i gang', where: ['outside'], cost: 0, people: [2, 10], when: months(6, 9) },
  { title: 'Fisketur', theme: 'nature', hook: 'Kast ut, sett dere ned og vent sammen', where: ['outside', 'trip'], cost: 1, people: [2, 6], when: months(4, 10) },
  { title: 'Bærtur', theme: 'nature', hook: 'Ta med spann, og spis halvparten på veien', where: ['outside'], cost: 0, people: [2, 8], when: months(7, 9), also: 'blåbær bærplukking' },
  { title: 'Sopptur', theme: 'nature', hook: 'Kurv, kniv og en tur innom soppkontrollen', where: ['outside'], cost: 0, people: [2, 6], when: months(8, 10), also: 'kantarell' },
  { title: 'Solnedgangstur', theme: 'nature', hook: 'Gå når lyset er best, og bli til det er borte', where: ['outside'], cost: 0, people: [2, 6], when: months(3, 10) },
  { title: 'Strandrydding', theme: 'nature', hook: 'En time, noen sekker og en penere fjære', where: ['outside'], cost: 0, people: [2, null], when: months(3, 10), also: 'plukke søppel' },
  { title: 'Skattejakt', theme: 'nature', hook: 'Følg kartet på mobilen til det noen har gjemt', where: ['outside', 'town'], cost: 0, people: [2, 8], also: 'geocaching' },

  // Kom i bevegelse
  { title: 'Padel', theme: 'move', hook: 'Fire stykker, én bane og latter fra første serve', where: ['town'], cost: 2, people: [4, 8], kit: 'racket', also: 'tennis padelturnering' },
  { title: 'Løpetur', theme: 'move', hook: 'Rolig nok til at dere kan prate hele veien', where: ['outside'], cost: 0, people: [2, null], tonight: true, kit: 'run', also: 'jogging løpegruppe' },
  { title: 'Buldring', theme: 'move', hook: 'Lave vegger, tykke matter og mye heiing', where: ['town'], cost: 2, people: [2, 8], also: 'klatring' },
  { title: 'Frisbeegolf', theme: 'move', hook: 'Kast disken i kurven på så få kast du klarer', where: ['outside'], cost: 0, people: [2, 6], when: months(4, 10), also: 'diskgolf discgolf' },
  { title: 'Badminton', theme: 'move', hook: 'Lett å komme i gang, og svett etter ti minutter', where: ['town'], cost: 1, people: [2, 8] },
  { title: 'Bordtennis', theme: 'move', hook: 'Spill rundt bordet, så får alle være med', where: ['town', 'home'], cost: 0, people: [2, 8], also: 'pingpong' },
  { title: 'Pickleball', theme: 'move', hook: 'Som tennis, bare lettere å få til', where: ['town'], cost: 1, people: [2, 8] },
  { title: 'Fotballkveld', theme: 'move', hook: 'Møt opp på løkka, og del i to lag', where: ['outside'], cost: 0, people: [6, null], also: 'fotball løkkefotball' },
  { title: 'Basket', theme: 'move', hook: 'Tre mot tre på nærmeste bane', where: ['outside'], cost: 0, people: [2, 10], when: months(4, 10) },
  { title: 'Sandvolley', theme: 'move', hook: 'Et nett, en ball og bare bein', where: ['outside'], cost: 0, people: [4, 12], when: months(5, 9), also: 'volleyball beachvolley' },
  { title: 'Sykkeltur', theme: 'move', hook: 'Velg et sted med iskrem, og sykle dit', where: ['outside'], cost: 0, people: [2, 10], when: months(4, 10) },
  { title: 'Skøyter', theme: 'move', hook: 'Islagt bane, varme votter og kakao etterpå', where: ['outside', 'town'], cost: 0, people: [2, 10], when: months(11, 3), also: 'skøytetur isbane' },
  { title: 'Rulleskøyter', theme: 'move', hook: 'Finn fin asfalt, og hold i hverandre', where: ['outside'], cost: 1, people: [2, 8], when: months(4, 10) },
  { title: 'Dansekurs', theme: 'move', hook: 'Lær ti trinn, glem fire og dans likevel', where: ['town'], cost: 2, people: [2, 12], also: 'swing salsa' },
  { title: 'Trampolinepark', theme: 'move', hook: 'En time i lufta, og alle er ti år igjen', where: ['town'], cost: 2, people: [3, 12] },
  { title: 'Svømmehall', theme: 'move', hook: 'Noen lengder først, så varmebassenget', where: ['town'], cost: 1, people: [2, 8], also: 'svømming basseng bading' },
  { title: 'Klatrepark', theme: 'move', hook: 'Sele på, og videre fra tre til tre', where: ['outside'], cost: 2, people: [2, 10], when: months(5, 9), also: 'klatring zipline' },
  { title: 'Via ferrata', theme: 'move', hook: 'Klatresti med stålvaier, jerntrinn og luft under føttene', where: ['trip'], cost: 2, people: [2, 8], when: months(4, 10), also: 'klatring klatresti' },
  { title: 'Golftur', theme: 'move', hook: 'Frisk luft, grønn plen og noen baller mindre', where: ['outside'], cost: 2, people: [2, 4], when: months(4, 10) },
  { title: 'Yogakveld', theme: 'move', hook: 'Rull ut mattene, og senk skuldrene', where: ['home', 'town'], cost: 0, people: [2, 10], tonight: true },
  { title: 'Trening sammen', theme: 'move', hook: 'Har dere en avtale, så møter dere opp', where: ['town', 'outside'], cost: 0, people: [2, 6], tonight: true, also: 'styrke treningsøkt' },

  // Lag og fiks noe
  { title: 'Malekveld', theme: 'make', hook: 'Samme motiv, hvert sitt lerret, og så utstilling', where: ['home'], cost: 1, people: [2, 8], also: 'tegne maling' },
  { title: 'Strikkekveld', theme: 'make', hook: 'Ta med det du holder på med, eller lær å legge opp', where: ['home', 'town'], cost: 0, people: [2, 10], tonight: true, also: 'hekle garn' },
  { title: 'Keramikkurs', theme: 'make', hook: 'Leire på fingrene og en skål du har laget selv', where: ['town'], cost: 2, people: [2, 8], also: 'dreie leire' },
  { title: 'Klesbytte', theme: 'make', hook: 'Ta med fem plagg, og gå hjem med fem andre', where: ['home'], cost: 0, people: [4, 15], also: 'klesbyttefest brukt' },
  { title: 'Plantebytte', theme: 'make', hook: 'Ta med en stikling, og gå hjem med en ny plante', where: ['home', 'outside'], cost: 0, people: [3, 15], when: months(4, 9), also: 'stiklinger' },
  { title: 'Kortfilm', theme: 'make', hook: 'Skriv, spill inn og ha premiere samme kveld', where: ['home', 'outside'], cost: 0, people: [3, 8], also: 'lage film' },
  { title: 'Jamkveld', theme: 'make', hook: 'Ta med et instrument, eller hold takten på bordet', where: ['home'], cost: 0, people: [2, 8], also: 'spille gitar musikk' },
  { title: 'Gresskarkveld', theme: 'make', hook: 'Skjær ut, tenn lys og sett dem på trappa', where: ['home'], cost: 1, people: [2, 10], when: months(10, 10) },
  { title: 'Kransekveld', theme: 'make', hook: 'Bar, kongler og ståltråd til døra di', where: ['home'], cost: 1, people: [2, 10], when: days([11, 10], [12, 20]), also: 'julekrans' },
  { title: 'Pepperkakebaking', theme: 'make', hook: 'Kjevle, former og altfor mye melis', where: ['home'], cost: 1, people: [2, 10], when: days([11, 15], [12, 23]) },
  { title: 'Juleverksted', theme: 'make', hook: 'Saks, lim og pynt som henger der neste år også', where: ['home'], cost: 1, people: [2, 12], when: days([11, 15], [12, 23]) },
  { title: 'Dugnad', theme: 'make', hook: 'Fiks noe sammen i dag, og spis sammen i kveld', where: ['home', 'outside'], cost: 0, people: [3, null], when: months(4, 10), also: 'hage male rydde', quiet: true },
  { title: 'Flyttehjelp', theme: 'make', hook: 'Mange hender, én lørdag og pizza etterpå', where: ['home'], cost: 0, people: [3, 10], quiet: true },

  // Rundt i byen
  { title: 'Konsert', theme: 'town', hook: 'Finn en artist alle kan minst én låt av', where: ['town'], cost: 2, people: [2, 10] },
  { title: 'Kinotur', theme: 'town', hook: 'Dere velger filmen, og én ordner billettene', where: ['town'], cost: 2, people: [2, 12], kit: 'cinema', also: 'kino film' },
  { title: 'Teaterkveld', theme: 'town', hook: 'Pen jakke, god plass og noe å snakke om etterpå', where: ['town'], cost: 2, people: [2, 8], also: 'revy musikal' },
  { title: 'Standup', theme: 'town', hook: 'La noen andre stå for moroa i kveld', where: ['town'], cost: 2, people: [2, 10] },
  { title: 'Museumsdag', theme: 'town', hook: 'Velg ett rom hver, og vis de andre hvorfor', where: ['town'], cost: 1, people: [2, 6], also: 'kunst utstilling galleri' },
  { title: 'Loppemarked', theme: 'town', hook: 'Hvem gjør det beste kuppet for femtilappen?', where: ['town'], cost: 1, people: [2, 6], when: months(3, 11), also: 'bruktbutikk vintage' },
  { title: 'Shoppingtur', theme: 'town', hook: 'Gode sko og venner som sier hva de mener', where: ['town'], cost: 2, people: [2, 5] },
  { title: 'Fototur', theme: 'town', hook: 'Ett tema, én time og bare ett bilde hver', where: ['town', 'outside'], cost: 0, people: [2, 8], also: 'fotografere bilder' },
  { title: 'Bollejakt', theme: 'town', hook: 'Tre bakerier, én vinner og strenge dommere', where: ['town'], cost: 1, people: [2, 6], also: 'kafé bakeri kanelbolle' },
  { title: 'Morgenkaffe', theme: 'town', hook: 'En halvtime sammen før dagen begynner', where: ['town', 'home'], cost: 1, people: [2, 4], also: 'kafé kaffe' },
  { title: 'Kamp på stadion', theme: 'town', hook: 'Skjerf på, og syng så godt dere kan', where: ['town'], cost: 2, people: [2, 12], also: 'fotballkamp håndballkamp' },
  { title: 'Dyrepark', theme: 'town', hook: 'Velg et favorittdyr hver, og forsvar valget', where: ['trip', 'town'], cost: 2, people: [2, 10], when: months(4, 10), also: 'dyrehage' },
  { title: 'Julemarked', theme: 'town', hook: 'Lys, brente mandler og kalde fingre', where: ['town'], cost: 1, people: [2, 8], when: days([11, 15], [12, 23]) },

  // Ta det rolig
  { title: 'Filmkveld', theme: 'calm', hook: 'Pledd, popkorn og én som får bestemme', where: ['home'], cost: 0, people: [2, 8], tonight: true },
  { title: 'Seriekveld', theme: 'calm', hook: 'Ny episode, faste plasser i sofaen', where: ['home'], cost: 0, people: [2, 8], tonight: true, also: 'tv reality' },
  { title: 'Badstu og kaldkulp', theme: 'calm', hook: 'Varmen først, så det kalde. Gjenta.', where: ['outside', 'home'], cost: 0, people: [2, 10], kit: 'sauna', also: 'badstue sauna bading' },
  { title: 'Aufguss', theme: 'calm', hook: 'Badstumester, gode dufter og håndkle i lufta', where: ['town', 'outside'], cost: 2, people: [4, 12], kit: 'aufguss', also: 'badstu badstue sauna' },
  { title: 'Spa og velvære', theme: 'calm', hook: 'En hel dag der ingen skal rekke noe', where: ['town', 'trip'], cost: 2, people: [2, 6], also: 'spaweekend' },
  { title: 'Hjemmespa', theme: 'calm', hook: 'Ansiktsmaske, te og null planer', where: ['home'], cost: 0, people: [2, 6], tonight: true, also: 'spa' },
  { title: 'Bokklubb', theme: 'calm', hook: 'Én bok, én kveld og lov å ikke bli ferdig', where: ['home', 'town'], cost: 0, people: [3, 10], also: 'lesesirkel' },
  { title: 'Lesekveld', theme: 'calm', hook: 'Hver sin bok, hvert sitt pledd og helt stille', where: ['home'], cost: 0, people: [2, 6], tonight: true, also: 'lese bok' },
  { title: 'Bildekveld', theme: 'calm', hook: 'Finn fram de gamle bildene, og le av frisyrene', where: ['home'], cost: 0, people: [2, 8], tonight: true, also: 'fotoalbum minner' },
  { title: 'Studiekveld', theme: 'calm', hook: 'En time med telefonene bort, så pause sammen', where: ['home', 'town'], cost: 0, people: [2, 6], tonight: true, also: 'lekser eksamen jobbe' },
  { title: 'Date night', theme: 'calm', hook: 'Sett av kvelden. Bare dere to.', where: ['home', 'town'], cost: 1, people: [2, 2], also: 'kjæreste datekveld', quiet: true },

  // Feiring og høytid
  { title: 'Bursdagsfest', theme: 'party', hook: 'Kake, sang og alle du er glad i', where: ['home'], cost: 1, people: [4, null], also: 'bursdagsfeiring', quiet: true },
  { title: 'Overraskelsesfest', theme: 'party', hook: 'Hysj. Alle må være på plass før klokka sju.', where: ['home'], cost: 1, people: [5, null], also: 'bursdag', quiet: true },
  { title: 'Innflyttingsfest', theme: 'party', hook: 'Vis fram rommene før alt er på plass', where: ['home'], cost: 1, people: [4, null], quiet: true },
  { title: 'Gjenforening', theme: 'party', hook: 'Samme folk som før, og like mye å le av', where: ['home', 'town'], cost: 1, people: [4, null], also: 'gamle venner klassefest' },
  { title: 'Grand Prix-kveld', theme: 'party', hook: 'Poengkort, flagg og sterke meninger', where: ['home'], cost: 0, people: [3, 12], when: days([4, 25], [5, 20]), also: 'musikk tv' },
  { title: 'Sommerfest', theme: 'party', hook: 'Lys kveld, lang dag og maten ute', where: ['home', 'outside'], cost: 1, people: [6, null], when: months(6, 8), kit: 'summer_party' },
  { title: 'Hagefest', theme: 'party', hook: 'Lyslenker i trærne og musikk på lavt volum', where: ['home', 'outside'], cost: 1, people: [5, null], when: months(5, 9) },
  { title: 'Halloweenfest', theme: 'party', hook: 'Kostyme er påbudt, og det dårligste får pris', where: ['home'], cost: 1, people: [4, null], when: days([10, 10], [10, 31]) },
  { title: 'Julebord', theme: 'party', hook: 'Ribbe eller pinnekjøtt? Ta det over bordet.', where: ['home', 'town'], cost: 1, people: [4, null], when: days([11, 1], [12, 21]) },
  { title: 'Adventskveld', theme: 'party', hook: 'Tenn et lys til, og sett på kakaoen', where: ['home'], cost: 0, people: [2, 10], when: days([11, 27], [12, 23]) },
  { title: 'Julaften', theme: 'party', hook: 'Hvem tar med hva, og når spiser dere?', where: ['home'], cost: 1, people: [2, null], when: days([11, 15], [12, 24]), kit: 'christmas_eve', quiet: true },
  { title: 'Romjulstreff', theme: 'party', hook: 'Alle er hjemme på én gang. Bruk det.', where: ['home', 'town'], cost: 0, people: [3, null], when: days([12, 26], [12, 31]) },
  { title: 'Nyttårsaften', theme: 'party', hook: 'Bestem det nå, så slipper dere å lure i romjula', where: ['home'], cost: 1, people: [4, null], when: days([12, 1], [12, 31]), kit: 'new_year' },
  { title: 'Påskeeggjakt', theme: 'party', hook: 'Gjem eggene, tegn et kart og slipp dem løs', where: ['home', 'outside'], cost: 1, people: [3, null], when: { easter: [21, 1] } },
  { title: 'Påskelunsj', theme: 'party', hook: 'Gult bord, egg og god tid', where: ['home'], cost: 1, people: [3, 12], when: { easter: [28, 1] } },
  { title: '17. mai-frokost', theme: 'party', hook: 'Flagg, eggerøre og plass til én til ved bordet', where: ['home'], cost: 1, people: [4, null], when: days([4, 25], [5, 17]), also: 'nasjonaldagen' },
  { title: 'St. Hans', theme: 'party', hook: 'Samles ved vannet den lyseste kvelden', where: ['outside'], cost: 0, people: [3, null], when: days([6, 1], [6, 23]), also: 'sankthans' },

  // Bort en helg
  { title: 'Hyttetur', theme: 'weekend', hook: 'Ved, kortspill og ingen steder dere må være', where: ['trip'], cost: 1, people: [3, 10], also: 'hyttehelg' },
  { title: 'Skihelg', theme: 'weekend', hook: 'Bakken på dagen, spill på kvelden', where: ['trip'], cost: 2, people: [3, 10], when: months(12, 4), also: 'slalåm alpint snowboard' },
  { title: 'Påskefjellet', theme: 'weekend', hook: 'Solvegg, kakao og ski som står i snøen', where: ['trip'], cost: 1, people: [3, 10], when: { easter: [35, 1] } },
  { title: 'Ferie', theme: 'weekend', hook: 'Alle foreslår, dere stemmer, og hver familie bestiller sitt', where: ['trip'], cost: 2, people: [2, null], kit: 'trip', also: 'sommerferie syden charter leie hus utlandet' },
  { title: 'Byferie', theme: 'weekend', hook: 'Tre dager, gode sko og ingen timeplan', where: ['trip'], cost: 2, people: [2, 8], also: 'storby weekendtur hotell' },
  { title: 'Roadtrip', theme: 'weekend', hook: 'Full tank, god musikk og ingen fast rute', where: ['trip'], cost: 2, people: [2, 5], also: 'biltur' },
  { title: 'Togtur', theme: 'weekend', hook: 'Vindusplass, niste og en by dere ikke kjenner', where: ['trip'], cost: 1, people: [2, 6] },
  { title: 'Festival', theme: 'weekend', hook: 'Finn dagen alle kan, og fyll et bord sammen', where: ['trip'], cost: 2, people: [2, null], when: months(6, 8), kit: 'festival', also: 'festivalbord sommerbris' },

  // Med kollegaene
  { title: 'Afterwork', theme: 'work', hook: 'Rett fra jobb, én time og ingen møteleder', where: ['town'], cost: 1, people: [3, null] },
  { title: 'Felles lunsj', theme: 'work', hook: 'Ut av kantina, og snakk om noe annet enn jobb', where: ['town'], cost: 1, people: [3, 12] },
  { title: 'Teambuilding', theme: 'work', hook: 'Gjør noe sammen som ingen er best i', where: ['town', 'outside'], cost: 1, people: [4, null] },
  { title: 'Kickoff', theme: 'work', hook: 'Start noe nytt med alle i samme rom', where: ['town'], cost: 2, people: [5, null] },
  { title: 'Faglig samling', theme: 'work', hook: 'Én lærer bort noe, og alle andre spør', where: ['town'], cost: 0, people: [4, null], also: 'workshop seminar' },
];

const BY_TITLE = new Map(CATALOG.map((i) => [i.title.toLowerCase(), i]));
export const ideaByTitle = (title: string): Idea | undefined => BY_TITLE.get(title.trim().toLowerCase());

export const ideaCover = (i: Idea) => defaultCoverFor(i.title, i.kit ? ACTIVITY_TYPES[i.kit].category : suggestCategory(i.title), i.kit);

// --- The time of year --------------------------------------------------------

const DAY = 86_400_000;
/** A plan made today is usually for the coming weeks. */
const AHEAD = [0, 7, 14, 21];

/** Fits now or in the coming three weeks. Always true for what works all year. */
export function fitsNow(i: Idea, today: Date): boolean {
  const { when } = i;
  if (!when) return true;
  return AHEAD.some((n) => inSeason(when, new Date(today.getFullYear(), today.getMonth(), today.getDate() + n)));
}

/** How long its season is, in days: the short ones are the ones to hurry with. */
function seasonLength(when: Window): number {
  if ('easter' in when) return when.easter[0] + when.easter[1];
  const at = ([m, d]: MonthDay, year: number) => new Date(year, m - 1, d).getTime();
  const wraps = when.to[0] * 100 + when.to[1] < when.from[0] * 100 + when.from[1];
  return (at(when.to, wraps ? 2002 : 2001) - at(when.from, 2001)) / DAY;
}

const MONTHS = ['januar', 'februar', 'mars', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'desember'];

/** «Mai–september», «Desember», «Til påske». Null when it works all year. */
export function whenLabel(i: Idea): string | null {
  if (!i.when) return null;
  if ('easter' in i.when) return i.when.easter[1] < 0 ? 'Til fastelavn' : 'Til påske';
  const [a, b] = [MONTHS[i.when.from[0] - 1], MONTHS[i.when.to[0] - 1]];
  const text = a === b ? a : `${a}–${b}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// --- What to show ------------------------------------------------------------

/** What fits now first, in the order the list was written. */
export const seasonFirst = (list: Idea[], today: Date): Idea[] => [...list.filter((i) => fitsNow(i, today)), ...list.filter((i) => !fitsNow(i, today))];

/** «Passer nå»: tied to this time of year, the shortest season first. */
export function rightNow(today: Date, limit = 10): Idea[] {
  return CATALOG.filter((i) => i.when && !i.quiet && fitsNow(i, today))
    .sort((a, b) => seasonLength(a.when!) - seasonLength(b.when!))
    .slice(0, limit);
}

/** The same order for everyone on the same day, another one the next. */
function shuffled(list: Idea[], seed: number): Idea[] {
  const score = (s: string) => {
    let h = Math.imul(2166136261 ^ seed, 16777619);
    for (let n = 0; n < s.length; n++) h = Math.imul(h ^ s.charCodeAt(n), 16777619);
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    return (h ^ (h >>> 13)) >>> 0;
  };
  return [...list].sort((a, b) => score(a.title) - score(b.title));
}
const dayNumber = (d: Date) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);

/** «Lett å få til i kveld»: a new handful every day. */
export const tonight = (today: Date, limit = 8): Idea[] => shuffled(CATALOG.filter((i) => i.tonight && !i.quiet && fitsNow(i, today)), dayNumber(today)).slice(0, limit);

/** «Dagens idé», and the ones after it for «En annen»: every idea that fits now, each once. */
export function ideasOfTheDay(today: Date): Idea[] {
  return shuffled(CATALOG.filter((i) => !i.quiet && i.theme !== 'work' && fitsNow(i, today)), dayNumber(today));
}

// --- Finding ------------------------------------------------------------------

export type FilterId = 'tonight' | 'free' | 'home' | 'outside' | 'town' | 'two' | 'many' | 'new';
export const FILTERS: { id: FilterId; label: string }[] = [
  { id: 'new', label: 'Bare nytt for meg' },
  { id: 'tonight', label: 'I kveld' },
  { id: 'free', label: 'Gratis' },
  { id: 'home', label: 'Hjemme' },
  { id: 'outside', label: 'Ute' },
  { id: 'town', label: 'I byen' },
  { id: 'two', label: 'Bare to' },
  { id: 'many', label: 'Mange' },
];
/** The places say «or» (at home or in town); the rest say «and» (free and tonight). */
const PLACES: FilterId[] = ['home', 'outside', 'town'];

const passes: Record<FilterId, (i: Idea) => boolean> = {
  tonight: (i) => !!i.tonight,
  free: (i) => i.cost === 0,
  home: (i) => i.where.includes('home'),
  outside: (i) => i.where.includes('outside') || i.where.includes('trip'),
  town: (i) => i.where.includes('town'),
  two: (i) => i.people[0] <= 2,
  many: (i) => i.people[1] === null || i.people[1] >= 12,
  // Depends on who is looking: findIdeas is told what they have done.
  new: () => true,
};

const plain = (s: string) => s.toLowerCase().trim();

/** Search and filters together. Titles that start with the words first, then what fits now. `isDone`: for «Bare nytt for meg». */
export function findIdeas({ query = '', filters = [], theme, today, isDone }: { query?: string; filters?: FilterId[]; theme?: ThemeId | null; today: Date; isDone?: (i: Idea) => boolean }): Idea[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const places = filters.filter((f) => PLACES.includes(f));
  const others = filters.filter((f) => !PLACES.includes(f));
  const list = CATALOG.filter((i) => {
    if (theme && i.theme !== theme) return false;
    if (places.length && !places.some((f) => passes[f](i))) return false;
    if (!others.every((f) => passes[f](i))) return false;
    if (filters.includes('new') && isDone?.(i)) return false;
    // «I kveld» is about now; the rest of the year only when it isn't asked for.
    if (filters.includes('tonight') && !fitsNow(i, today)) return false;
    if (!words.length) return true;
    const text = plain(`${i.title} ${i.hook} ${i.also ?? ''} ${THEMES.find((t) => t.id === i.theme)!.label}`);
    return words.every((w) => text.includes(w));
  });
  if (!words.length) return seasonFirst(list, today);
  const rank = (i: Idea) => (plain(i.title).startsWith(words[0]) ? 0 : words.every((w) => plain(`${i.title} ${i.also ?? ''}`).includes(w)) ? 1 : 2);
  return seasonFirst(list, today).sort((a, b) => rank(a) - rank(b));
}

// --- Words --------------------------------------------------------------------

const PLACE_LABEL: Record<IdeaPlace, string> = { home: 'Hjemme', outside: 'Ute', town: 'I byen', trip: 'På tur' };
export const placeLabel = (i: Idea) => i.where.map((w, n) => (n ? PLACE_LABEL[w].toLowerCase() : PLACE_LABEL[w])).join(' eller ');
export const costLabel = (i: Idea) => ['Gratis', 'Rimelig', 'Koster litt'][i.cost];
export function peopleLabel(i: Idea): string {
  const [min, max] = i.people;
  if (max === null) return min <= 2 ? 'Så mange dere vil' : `Fra ${min} og oppover`;
  return min === max ? `${min} stykker` : `${min}–${max} stykker`;
}
/** One quiet line on a card: «Hjemme · gratis». */
export const shortLine = (i: Idea) => `${PLACE_LABEL[i.where[0]]} · ${costLabel(i).toLowerCase()}`;
