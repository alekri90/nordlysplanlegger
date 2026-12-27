import { ideaByTitle, ideaCover } from '@/lib/catalog';
import { defaultCoverFor, photoUrl, suggestCategory } from '@/lib/categories';
import { placeActivity, type PlaceActivityId } from '@/lib/placeCatalog';

/** For what isn't an activity of its own in catalog.ts. Unsplash, and each was looked at before it was added. */
const PHOTOS: Partial<Record<PlaceActivityId, string>> = {
  rafting: '1760904652241-36ad6b4e752f', // a raft in a rapid
  zipline: '1637511077877-3c6a00eb32ba', // on a line over the trees
  atv: '1701602078164-89eaa64496db', // on a gravel road in the hills
  archery: '1776847651583-1d804b5cc339', // targets in a row
  amusement: '1759179125042-98534a3d47bf', // a roller coaster against a blue sky
  playland: '1759330203240-b89ccee8840f', // slides into a ball pit
  waterpark: '1781914745792-bb52a85fc3e2', // slides and a pool
  watersport: '1528569449293-fdc35b48952d', // a wakeboarder in the air
  dogsled: '1647591413270-469a0393da0c', // a team of dogs on the plateau
  riding: '1779454199925-c0af273cefe3', // two riders on a forest path
  science: '1764253340521-c920fd89a66e', // a globe in a dark hall
  forest: '1752230446597-a5b08f8647e4', // a path through the forest
  waterfall: '1661367978113-e7b939e4e04d', // a waterfall between the rocks
  waffles: '1565011723615-24fb1ac908f8', // waffles with cream and jam
  trail_cafe: '1578633701951-3a2a5318e2f0', // coffee and a bun
};

/** Our own pictures of the activity, never the place's: the same one as in the plan that is made from it. */
export function activityCover(id: PlaceActivityId): string {
  const photo = PHOTOS[id];
  if (photo) return photoUrl(photo);
  const { plan, ideas } = placeActivity(id)!;
  const idea = ideaByTitle(plan) ?? (ideas?.[0] ? ideaByTitle(ideas[0]) : undefined);
  return idea ? ideaCover(idea) : defaultCoverFor(plan, suggestCategory(plan));
}
