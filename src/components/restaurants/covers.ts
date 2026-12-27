import { photoUrl } from '@/lib/categories';
import type { KitchenId, Restaurant } from '@/lib/restaurantCatalog';

/** One picture for each kitchen, from Unsplash, and each was looked at before it was added. Never the restaurant's own: its page says so. */
const PHOTOS: Record<KitchenId, string> = {
  nordic: '1414235077428-338989a2e8c0', // a plate on a laid table
  seafood: '1565680018434-b513d5e5fd47', // a bowl of shrimps
  grill: '1600891964092-4316c288032e', // steak and chips
  pizza: '1682655012950-e5fe252779ae', // a table full of pizzas
  italian: '1621996346565-e3dbc646d9a9', // pasta in tomato sauce
  burger: '1568901346375-23c9450c58cd', // a burger with cheese
  tapas: '1542904990-d60f68e9af4e', // a table of small dishes
  sushi: '1579871494447-9811cf80d66c', // rolls with salmon
  asian: '1569718212165-3a8278d5f624', // noodle soup with shrimps
  indian: '1585937421612-70a008356fbe', // two pots of curry
  middle_east: '1529006557810-274b9b2fc783', // kebab in flatbread
  mexican: '1711306723534-d94adf3c2199', // tacos on a dish
  european: '1504674900247-0877df9cc836', // three plates seen from above
  cafe: '1540914124281-342587941389', // open sandwiches
  bakery: '1530006261244-0ae043004358', // fresh cinnamon buns
  mixed: '1555396273-367ea4eb4db5', // a bright restaurant with high windows
};
export const kitchenCover = (id: KitchenId): string => photoUrl(PHOTOS[id]);
export const restaurantCover = (r: Pick<Restaurant, 'kitchens'>): string => kitchenCover(r.kitchens[0]);
