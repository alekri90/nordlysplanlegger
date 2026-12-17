import type { BringSuggestion } from './activities.ts';

/**
 * What usually goes into a dish, so «Taco vant!» can become «hvem ordner kjøttdeig, hvem tar
 * avocado …». Only a start: the organizer ticks off what they don't need and adds their own.
 * Keys are lower case; `also` are other ways people write it.
 */
const DISHES: { name: string; also?: string[]; items: string[] }[] = [
  {
    name: 'taco',
    also: ['tacos', 'tacokveld', 'fredagstaco'],
    items: ['Kjøttdeig', 'Tacokrydder', 'Tortillalefser', 'Tacoskjell', 'Avocado / guacamole', 'Salsa', 'Rømme', 'Revet ost', 'Mais', 'Salat', 'Tomat', 'Agurk', 'Rødløk', 'Nachochips'],
  },
  { name: 'pizza', also: ['pizzakveld', 'hjemmelaget pizza'], items: ['Pizzadeig', 'Tomatsaus', 'Revet ost', 'Skinke', 'Pepperoni', 'Sopp', 'Paprika', 'Løk', 'Ruccola'] },
  { name: 'lasagne', also: ['lasagna'], items: ['Lasagne', 'Hvitløksbrød', 'Salat', 'Parmesan'] },
  { name: 'tapas', items: ['Spekeskinke', 'Chorizo', 'Oliven', 'Manchego', 'Aioli', 'Patatas bravas', 'Kjøttboller', 'Brød', 'Scampi'] },
  { name: 'raclette', items: ['Racletteost', 'Småpoteter', 'Spekemat', 'Sylteagurk', 'Perleløk', 'Brød'] },
  { name: 'fondue', also: ['ostefondue'], items: ['Fondueost', 'Hvitvin', 'Brød', 'Grønnsaker', 'Poteter'] },
  { name: 'grill', also: ['grillmat', 'grilling', 'bbq'], items: ['Grillpølser', 'Burgere', 'Kyllingspyd', 'Pølsebrød', 'Hamburgerbrød', 'Potetsalat', 'Salat', 'Grillkull', 'Dressinger'] },
  { name: 'burger', also: ['burgere', 'hamburger', 'hamburgere'], items: ['Burgere', 'Hamburgerbrød', 'Cheddar', 'Bacon', 'Salat', 'Tomat', 'Rødløk', 'Dressing', 'Pommes frites'] },
  { name: 'sushi', items: ['Sushiris', 'Laks', 'Nori', 'Avocado', 'Agurk', 'Soyasaus', 'Wasabi', 'Ingefær'] },
  { name: 'chili', also: ['chili con carne', 'chili sin carne'], items: ['Kjøttdeig', 'Bønner', 'Hakkede tomater', 'Rømme', 'Revet ost', 'Ris', 'Nachochips'] },
  { name: 'pasta', also: ['pastakveld', 'carbonara', 'bolognese'], items: ['Pasta', 'Saus', 'Parmesan', 'Salat', 'Hvitløksbrød'] },
  { name: 'curry', also: ['indisk', 'indisk mat', 'butter chicken', 'tikka masala'], items: ['Kylling', 'Currysaus', 'Ris', 'Naanbrød', 'Raita', 'Mango chutney'] },
  { name: 'fiskesuppe', items: ['Fisk', 'Reker', 'Fløte', 'Grønnsaker', 'Brød'] },
  { name: 'pinnekjøtt', items: ['Pinnekjøtt', 'Kålrabistappe', 'Poteter', 'Bjørkepinner'] },
  { name: 'ribbe', items: ['Ribbe', 'Medisterkaker', 'Pølser', 'Surkål', 'Rødkål', 'Poteter', 'Saus'] },
  { name: 'kalkun', items: ['Kalkun', 'Fyll', 'Saus', 'Rosenkål', 'Poteter', 'Tyttebær'] },
  { name: 'koldtbord', also: ['buffet', 'snitter'], items: ['Spekemat', 'Røkelaks', 'Reker', 'Egg', 'Ost', 'Brød', 'Salater', 'Kaker'] },
  { name: 'vafler', also: ['vaffel'], items: ['Vaffelrøre', 'Syltetøy', 'Rømme', 'Brunost'] },
  { name: 'pavlova', items: ['Marengsbunn', 'Krem', 'Bær', 'Pasjonsfrukt'] },
  { name: 'is og bær', also: ['is'], items: ['Is', 'Bær', 'Sjokoladesaus', 'Strøssel'] },
];

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** What goes into a dish people know («Taco», «tacos»): empty for one we don't. */
export function dishItems(dish: string): BringSuggestion[] {
  const n = norm(dish);
  if (!n) return [];
  const hit = DISHES.find((d) => d.name === n || d.also?.includes(n)) ?? DISHES.find((d) => n.split(/[\s,/&+-]+/).includes(d.name));
  return (hit?.items ?? []).map((label) => ({ label, category: 'food' }));
}

/** A question about food («Hva skal vi ha til middag?»), so its winner gets «hvem lager hva». */
export function isFoodQuestion(question: string): boolean {
  return /middag|mat\b|spise|dessert|meny|rett|forrett|lunsj|frokost|grill|kake|bake|lage/i.test(question);
}
