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

/**
 * How much of a thing people eat, so «Kjøttdeig» becomes «7 pk à 400 g» for 10 adults and 12
 * children: per adult, per child, in the size it is bought in. Only what really scales; the rest
 * (tacokrydder, salat) stays one thing for one person.
 */
const QUANTITIES: Record<string, { adult: number; child: number; pack: number; unit: string }> = {
  kjøttdeig: { adult: 150, child: 80, pack: 400, unit: 'pk à 400 g' },
  tortillalefser: { adult: 3, child: 2, pack: 8, unit: 'pk à 8' },
  tacoskjell: { adult: 3, child: 2, pack: 12, unit: 'pk à 12' },
  'avocado / guacamole': { adult: 0.5, child: 0.25, pack: 1, unit: 'avocadoer' },
  avocado: { adult: 0.5, child: 0.25, pack: 1, unit: 'stk' },
  rømme: { adult: 1 / 8, child: 1 / 12, pack: 1, unit: 'beger' },
  'revet ost': { adult: 50, child: 30, pack: 400, unit: 'pk à 400 g' },
  salsa: { adult: 1 / 6, child: 1 / 10, pack: 1, unit: 'glass' },
  nachochips: { adult: 1 / 5, child: 1 / 6, pack: 1, unit: 'poser' },
  mais: { adult: 1 / 6, child: 1 / 6, pack: 1, unit: 'bokser' },
  pizzadeig: { adult: 0.5, child: 0.3, pack: 1, unit: 'stk' },
  racletteost: { adult: 200, child: 100, pack: 400, unit: 'pk à 400 g' },
  småpoteter: { adult: 250, child: 150, pack: 1000, unit: 'kg' },
  poteter: { adult: 250, child: 150, pack: 1000, unit: 'kg' },
  'ovnsbakte poteter': { adult: 250, child: 150, pack: 1000, unit: 'kg' },
  burgere: { adult: 1.5, child: 1, pack: 1, unit: 'stk' },
  hamburgerbrød: { adult: 1.5, child: 1, pack: 6, unit: 'pk à 6' },
  grillpølser: { adult: 2, child: 2, pack: 10, unit: 'pk à 10' },
  pølsebrød: { adult: 2, child: 2, pack: 10, unit: 'pk à 10' },
  pasta: { adult: 125, child: 70, pack: 500, unit: 'pk à 500 g' },
  ris: { adult: 75, child: 50, pack: 1000, unit: 'kg' },
  sushiris: { adult: 100, child: 60, pack: 1000, unit: 'kg' },
  kylling: { adult: 175, child: 100, pack: 1000, unit: 'kg' },
  naanbrød: { adult: 1, child: 0.5, pack: 4, unit: 'pk à 4' },
  ribbe: { adult: 450, child: 250, pack: 1000, unit: 'kg' },
  pinnekjøtt: { adult: 450, child: 250, pack: 1000, unit: 'kg' },
  medisterkaker: { adult: 2, child: 1, pack: 10, unit: 'pk à 10' },
  kalkun: { adult: 400, child: 200, pack: 1000, unit: 'kg' },
  indrefilet: { adult: 200, child: 100, pack: 500, unit: 'pk à 500 g' },
  lammecarré: { adult: 250, child: 150, pack: 500, unit: 'pk à 500 g' },
  is: { adult: 0.2, child: 0.2, pack: 1, unit: 'liter' },
  krem: { adult: 1 / 6, child: 1 / 8, pack: 1, unit: 'beger' },
  vaffelrøre: { adult: 0.25, child: 0.2, pack: 1, unit: 'liter' },
};

/** «Kjøttdeig» for 10 adults and 12 children: 7 pk à 400 g (never more than 50, never 0). */
export function withAmounts(items: BringSuggestion[], people: { adults: number; children: number }): BringSuggestion[] {
  if (people.adults + people.children <= 0) return items;
  return items.map((item) => {
    const q = QUANTITIES[norm(item.label)];
    if (!q || item.open) return item;
    const amount = Math.min(50, Math.max(1, Math.ceil((people.adults * q.adult + people.children * q.child) / q.pack - 1e-9)));
    return amount > 1 ? { ...item, amount, unit: q.unit } : item;
  });
}
