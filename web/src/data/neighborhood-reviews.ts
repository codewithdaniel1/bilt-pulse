import { nearbyOffers } from './neighborhood-offers';
import type { Category } from './merchants';

// Local presentation records belong only to the restored neighborhood catalogue.
// Never apply these to Bilt directory businesses or attribute them to an external provider.
const comments: Record<Category, string[]> = {
  Coffee: ['Consistently great espresso and the staff remember your order.', 'Quiet in the afternoon, good seats by the window.', 'Lines move fast even at 8am.'],
  Bakery: ['Everything comes out warm before 9. Go early.', 'Flaky, buttery, not too sweet. Worth the walk.', 'Small space but they pack pastries well for the road.'],
  Lunch: ['Big portions and quick at lunch rush.', 'Fresh ingredients, I come here twice a week.', 'Fast counter service, a few tables in the back.'],
  Drinks: ['Thoughtful wine list and friendly staff.', 'Great spot for a first drink, not too loud.', 'Snacks are small but excellent.'],
  Dessert: ['Rich flavors and the selection rotates weekly.', 'The line moves quickly.', 'Generous portions for the price.'],
  Grocery: ['Good produce for the neighborhood.', 'Fresh juice made to order.', 'Small but well stocked, open late.'],
};
export function neighborhoodReviews(id: string) {
  const offer = nearbyOffers.find((offer) => offer.id === id);
  if (!offer) return [];
  return comments[offer.category].map((text, index) => ({ text, author: ['Maya R.', 'Jonah K.', 'Priya S.'][index], rating: index === 2 ? 4 : 5 }));
}
