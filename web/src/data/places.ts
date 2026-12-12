// Store profiles in the shape of a Places lookup plus a Yelp business match. `photo` fields are
// same-origin URLs (the server's image policy only allows its own origin); leave them empty and
// the panel draws a neutral tile instead.
import type { Category } from '@/data/merchants';

export type Review = { author: string; rating: number; when: string; text: string; source: 'Google' | 'Yelp' };
export type PlaceDetails = {
  photo?: string; priceLevel: 1 | 2 | 3; phone: string; website: string;
  hours: string; closes: string; google: { rating: number; count: number }; yelp: { rating: number; count: number };
  highlights: string[]; reviews: Review[]; itemPhotos?: Record<string, string>;
};

const reviewPool: Record<Category, string[]> = {
  Coffee: ['Consistently great espresso and the staff remember your order.', 'Quiet in the afternoon, good seats by the window.', 'The oat cortado is the best on this side of Union Square.', 'Lines move fast even at 8am.'],
  Bakery: ['Everything comes out warm before 9. Go early.', 'Flaky, buttery, not too sweet. Worth the walk.', 'The seasonal bun sells out by noon most days.', 'Small space but they pack pastries well for the road.'],
  Lunch: ['Big portions and quick at lunch rush.', 'Reliable weekday lunch, spicy level is real.', 'Fresh ingredients, I come here twice a week.', 'Fast counter service, a few tables in the back.'],
  Drinks: ['Thoughtful natural wine list and friendly staff.', 'Great spot for a first drink, not too loud.', 'The bartender walked us through three pours before we picked.', 'Snacks are small but excellent.'],
  Dessert: ['Rich, dense and the flavors rotate weekly.', 'Line out the door on warm nights but it moves.', 'Pistachio is the move.', 'Generous scoops for the price.'],
  Grocery: ['Good produce for the neighborhood and fair prices.', 'Fresh juice made to order.', 'Small but well stocked, open late.', 'Friendly owners, they set aside fruit if you ask.'],
};
const authors = ['Maya R.', 'Jonah K.', 'Priya S.', 'Leo M.', 'Ana P.', 'Sam T.', 'Grace L.', 'Omar B.'];
const highlightPool: Record<Category, string[]> = {
  Coffee: ['Laptop friendly', 'Oat milk at no charge', 'Single-origin pour-over'],
  Bakery: ['Baked on site', 'Sells out by noon', 'Vegan options'],
  Lunch: ['Quick lunch', 'Vegetarian friendly', 'Counter service'],
  Drinks: ['Natural wine', 'Happy hour 4 to 6pm', 'Small plates'],
  Dessert: ['Made in house', 'Dairy-free flavors', 'Open late'],
  Grocery: ['Fresh juice bar', 'Local produce', 'Open until 11pm'],
};

function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function placeDetails(id: string, name: string, category: Category, rating: number): PlaceDetails {
  const h = hash(id);
  const pool = reviewPool[category];
  const domain = name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');
  const reviews: Review[] = [0, 1, 2].map((i) => ({
    author: authors[(h + i * 3) % authors.length],
    rating: Math.min(5, Math.max(3, Math.round(rating) - (i === 2 ? 1 : 0))),
    when: ['2 days ago', 'last week', '3 weeks ago'][i],
    text: pool[(h + i) % pool.length],
    source: i === 1 ? 'Yelp' : 'Google',
  }));
  return {
    priceLevel: ((h % 2) + 1) as 1 | 2,
    phone: `(212) ${String(200 + (h % 700)).padStart(3, '0')}-${String(1000 + (h % 9000)).slice(0, 4)}`,
    website: `${domain}.com`,
    hours: category === 'Drinks' ? '4pm to 12am' : category === 'Coffee' || category === 'Bakery' ? '7am to 7pm' : '11am to 10pm',
    closes: category === 'Drinks' ? '12am' : category === 'Coffee' || category === 'Bakery' ? '7pm' : '10pm',
    google: { rating, count: 180 + (h % 1400) },
    yelp: { rating: Math.max(3.5, Math.round((rating - 0.2) * 2) / 2), count: 60 + (h % 600) },
    highlights: highlightPool[category],
    reviews,
  };
}

const itemLines = [
  'The {item} was worth the walk, and it was still warm.',
  'Grabbed the {item} on the way home. Same as full price, half the guilt.',
  'Good {item}. Portion was generous for the discount.',
  'The {item} sold out fast, so reserve it early.',
  'Honestly the best {item} I have had around here.',
  'The {item} was fine, nothing special, but a great deal.',
];

/** Reviews of one discounted item at a place, in the same shape as place reviews. */
export function itemReviews(placeId: string, item: string, rating: number): { rating: number; count: number; reviews: Review[] } {
  const h = hash(`${placeId}:${item}`);
  // "Two morning buns" reads as "morning buns" inside a sentence.
  const name = item.toLowerCase().replace(/^(two|three|double|a|an|\d+)\s+/, '');
  const reviews: Review[] = [0, 1, 2].map((i) => ({
    author: authors[(h + i * 5) % authors.length],
    rating: Math.min(5, Math.max(3, Math.round(rating) - (i === 2 && h % 3 === 0 ? 1 : 0))),
    when: ['yesterday', '4 days ago', '2 weeks ago'][i],
    text: itemLines[(h + i * 2) % itemLines.length].replace('{item}', name),
    source: i === 1 ? 'Yelp' : 'Google',
  }));
  const itemRating = Math.round(Math.min(5, Math.max(3.8, rating - 0.3 + (h % 7) / 10)) * 10) / 10;
  return { rating: itemRating, count: 12 + (h % 90), reviews };
}
