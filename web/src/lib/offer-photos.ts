import { hasPhoto } from '@/components/ui/photo';
import cafePhotos from '@/data/cafe-photos.json';
import foodPhotos from '@/data/food-photos.json';

export type PhotoTarget = { id: string; headline: string; category: string; menu?: { name: string; photo?: string | null }[] };
type FoodBucket = keyof typeof foodPhotos.byBucket;

const cafeKeys = Object.keys(cafePhotos.credits);
const cafeGroup = (prefix: string) => cafeKeys.filter((k) => k.startsWith(`cafe-photo-${prefix}-`));
const bucket = (name: FoodBucket) => foodPhotos.byBucket[name] ?? [];

const BAGEL_FOOD = ['food-bakery-c4238802', 'food-bakery-f1444112'];
const BREAD_FOOD = ['food-bakery-30744c8c', 'food-bakery-34ef307b'];
const PASTRY_FOOD = bucket('bakery').filter((k) => !BAGEL_FOOD.includes(k) && !BREAD_FOOD.includes(k));

const uniqueAvailable = (keys: string[]) => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const key of keys) {
    if (!seen.has(key) && hasPhoto(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  return out;
};

// Ordered dish rules: exact sub-dish matches precede broader cuisine pools so every match makes sense.
const DISH_POOLS: [RegExp, () => string[]][] = [
  // Asian & dumplings / sushi / ramen
  [/gyoza|dumpling|wonton|dim sum|bao\b|fried rice/, () => ['item-dumplings', ...bucket('dumplings')]],
  [/edamame/, () => ['item-edamame', ...bucket('dumplings'), ...bucket('sushi')]],
  [/ramen|udon|soba|dan dan|noodle/, () => ['lune-noodle', ...bucket('ramen'), ...bucket('dumplings')]],
  [/sashimi/, () => ['item-sashimi', 'food-sushi-3a093be8', 'food-sushi-f3cb48e1', ...bucket('sushi')]],
  [/lobster/, () => ['food-seafood-cd804e88', 'food-seafood-a256076d', ...bucket('seafood')]],
  [/poke\b/, () => ['food-sushi-b76f9ddf', 'food-sushi-0193e155', 'item-salad', ...bucket('sushi')]],
  [/sushi|maki|nigiri|\broll\b/, () => ['item-maki', ...bucket('sushi'), 'item-sashimi']],

  // Seafood
  [/moules|mussel/, () => ['food-seafood-b097bcdc', 'food-seafood-71c083fa', ...bucket('seafood')]],
  [/shrimp/, () => ['food-seafood-567456ee', ...bucket('seafood')]],
  [/fish\s*(?:&|and)\s*chips/, () => ['food-seafood-dd6ff3b5', 'food-seafood-e7ee9f12', ...bucket('seafood')]],
  [/oyster|crab|seafood|ceviche|grilled salmon/, () => ['food-seafood-75c459fb', ...bucket('seafood')]],

  // Burgers & steaks
  [/burger/, () => ['item-burger', ...bucket('burger')]],
  [/steak|ribeye|roast chicken|lamb chop|frites/, () => [...bucket('steak'), 'item-burger', ...bucket('burger')]],

  // Mexican
  [/guacamole|nachos|chips/, () => ['food-tacos-fba680ec', 'food-tacos-6075a2f2', ...bucket('tacos')]],
  [/quesadilla/, () => ['food-tacos-7a42b706', ...bucket('tacos')]],
  [/burrito/, () => ['food-tacos-5a464816', ...cafeGroup('breakfast-wrap'), ...bucket('tacos')]],
  [/taco|carnitas|al pastor|fajita|enchilada/, () => [...bucket('tacos')]],

  // Italian & pizza
  [/carbonara/, () => ['food-pasta-9e99d72a', 'food-pasta-d58f0f94', 'food-pasta-918b734f', 'item-pasta', ...bucket('pasta')]],
  [/bolognese|tagliatelle/, () => ['food-pasta-77235b33', 'food-pasta-4cc0b3e0', 'item-pasta', ...bucket('pasta')]],
  [/lasagn/, () => ['food-pasta-133c1464', 'food-pasta-d2f865bf', 'item-pasta', ...bucket('pasta')]],
  [/ravioli/, () => ['food-pasta-d760b98e', 'food-pasta-b7b48562', 'item-pasta', ...bucket('pasta')]],
  [/gnocchi/, () => ['food-pasta-fc748385', 'food-pasta-918b734f', 'item-pasta', ...bucket('pasta')]],
  [/pasta|spaghetti|rigatoni|vermicelli|devozione|penne|cacio|ziti|pappardelle|orecchiette/, () => ['item-pasta', ...bucket('pasta')]],
  [/pizza|margherita|pepperoni|sicilian|grandma slice|two slices/, () => ['mercer-slice', ...bucket('pizza')]],

  // Salads & soups
  [/caesar/, () => ['food-salad-ea760cfc', 'food-salad-ccc46718', 'item-salad', ...bucket('salad'), ...cafeGroup('salad')]],
  [/burrata|caprese|mozzarella/, () => ['food-salad-9089ad86', 'food-salad-75fba3a5', 'cafe-photo-mozzarella-bfa19ad7', 'item-salad', ...bucket('salad')]],
  [/salad|insalata|grain bowl/, () => ['item-salad', ...bucket('salad'), ...cafeGroup('salad')]],
  [/soup|chowder|matzo/, () => [...bucket('soup'), ...cafeGroup('soup')]],

  // Breakfast & sandwiches
  [/avocado toast/, () => ['food-breakfast-d77125e3', 'food-breakfast-b38c27dc', ...cafeGroup('avocado-toast')]],
  [/french toast/, () => ['food-breakfast-cf545288', 'food-breakfast-fe19c3ff', ...bucket('breakfast')]],
  [/waffle/, () => ['food-breakfast-1355611e', ...bucket('breakfast')]],
  [/shakshuka/, () => ['food-breakfast-bcca30e5', 'food-breakfast-89170d7b', ...bucket('breakfast')]],
  [/benedict/, () => ['food-breakfast-f9035031', ...bucket('breakfast')]],
  [/pancake/, () => ['cat-breakfast', ...cafeGroup('pancakes'), 'food-breakfast-2fbe7147', 'food-breakfast-f03177b8']],
  [/omelette|frittata/, () => ['cat-omelette', ...cafeGroup('omelette')]],
  [/egg.*sandwich|breakfast.*wrap|bacon.*egg/, () => [...cafeGroup('egg-sandwich'), ...cafeGroup('breakfast-wrap'), ...bucket('breakfast')]],
  [/\begg|scramble/, () => ['cat-eggs', ...cafeGroup('scramble'), ...cafeGroup('side-egg'), 'food-breakfast-f9035031']],
  [/pastrami|reuben/, () => ['marrow-deli', 'food-sandwich-c241605b', 'food-sandwich-2fd12cdb', ...bucket('sandwich')]],
  [/banh mi/, () => ['food-sandwich-65b22f35', 'food-sandwich-e544034a', ...bucket('sandwich')]],
  [/panini/, () => ['food-sandwich-f8ffe652', 'food-sandwich-4672d2d0', ...bucket('sandwich')]],
  [/grilled cheese/, () => ['cafe-photo-grilled-cheese-55194c80', 'food-sandwich-cd6caa23', ...bucket('sandwich')]],
  [/club/, () => ['food-sandwich-54866b91', 'food-sandwich-f529008a', 'cat-lunch', ...bucket('sandwich')]],
  [/chicken.*sandwich|chicken.*wrap/, () => ['cafe-photo-chicken-sandwich-38253eec', 'food-sandwich-00e14b49', 'cat-lunch', ...bucket('sandwich')]],
  [/deli|cubano|wrap|sandwich|toast|brioche/, () => [
    'cat-lunch', ...bucket('sandwich'), 'marrow-deli', ...cafeGroup('chicken-sandwich'),
    ...cafeGroup('ham-sandwich'), ...cafeGroup('grilled-cheese'), ...cafeGroup('cubano'), ...cafeGroup('mozzarella'),
  ]],

  // Bagels, bread, pastries
  [/bagel/, () => ['cat-bagel', ...BAGEL_FOOD, ...cafeGroup('bagel'), ...cafeGroup('salmon-bagel')]],
  [/sourdough|baguette|seeded loaf|bread/, () => [...BREAD_FOOD, 'cafe-photo-banana-bread-adfe62bb', ...PASTRY_FOOD]],
  [/croissant/, () => ['item-croissant', ...cafeGroup('croissant'), 'food-bakery-89a423b3', 'food-bakery-1d8848b9', ...PASTRY_FOOD]],
  [/pain au chocolat/, () => ['food-bakery-e22f80bc', 'food-bakery-a5595a49', ...PASTRY_FOOD]],
  [/cinnamon|cardamom|morning bun|muffin|\bbun\b|pastry|scone|macaron|donut|doughnut|biscuit|madeleine|danish/, () => [
    'cat-pastries', 'field-flour', 'oat-ember', ...PASTRY_FOOD,
    ...cafeGroup('blueberry-muffin'), ...cafeGroup('scone'), ...cafeGroup('biscuit'),
    ...cafeGroup('madeleine'), ...cafeGroup('pain-raisins'),
  ]],

  // Desserts
  [/cheesecake/, () => ['cafe-photo-cheesecake-6e1acd01', 'food-dessert-f3bde7ff', 'food-dessert-35ad161b', ...bucket('dessert')]],
  [/tiramisu/, () => ['food-dessert-03f7e511', 'food-dessert-30b280bd', ...bucket('dessert')]],
  [/cannoli/, () => ['food-dessert-7ce863a7', 'food-dessert-80c29c64', ...bucket('dessert')]],
  [/gelato|ice cream/, () => ['cold-hands', 'food-dessert-d95872f2', 'food-dessert-e3d294e5', ...bucket('dessert')]],
  [/apple.*pie|pie\b/, () => ['gramercy-pie', 'food-dessert-5a24f642', 'food-dessert-a68a8828', ...bucket('dessert')]],
  [/tart\b/, () => ['food-dessert-ee003942', 'food-dessert-c0794e0c', ...bucket('dessert')]],
  [/cake|brownie|cookie|dessert|sweet/, () => [
    'food-dessert-474c7226', ...bucket('dessert'), 'cold-hands', 'gramercy-pie',
    ...cafeGroup('cookie'), ...cafeGroup('apple-cake'),
  ]],

  // Smoothies, juice, fruit
  [/acai|açaí|smoothie|juice|fruit/, () => [
    'cat-smoothie', ...bucket('juice'), ...cafeGroup('smoothie'),
    ...cafeGroup('orange-juice'), ...cafeGroup('fruit'), ...cafeGroup('granola'),
  ]],

  // Bar drinks & cocktails (check espresso martini before espresso!)
  [/espresso martini|martini/, () => ['food-drinks-72abe44c', ...bucket('drinks')]],
  [/negroni/, () => ['food-drinks-e59a1020', 'food-drinks-2b41df42', ...bucket('drinks')]],
  [/old fashioned/, () => ['food-drinks-55407f53', 'food-drinks-30e63d60', ...bucket('drinks')]],
  [/spritz/, () => ['food-drinks-e0df3111', 'food-drinks-1583b447', ...bucket('drinks')]],
  [/margarita/, () => ['food-drinks-b430695e', ...bucket('drinks')]],
  [/wine|pét-nat|pet-nat|cocktail|beer/, () => ['second-pour', 'food-drinks-904cc414', 'food-drinks-25616714', ...bucket('drinks')]],
];

const CATEGORY_POOLS: Record<string, () => string[]> = {
  Coffee: () => [
    'cat-espresso', 'kettle-room', 'night-owl', 'item-espresso', 'cat-brewed',
    'cat-iced-espresso', 'cat-iced-coffee', ...bucket('coffee'),
    ...cafeGroup('latte'), ...cafeGroup('iced-latte'), ...cafeGroup('coffee'), ...cafeGroup('chai'),
  ],
  Bakery: () => [
    'cat-pastries', 'field-flour', 'oat-ember', 'item-croissant', 'cat-bagel',
    ...PASTRY_FOOD, ...BAGEL_FOOD, ...BREAD_FOOD, ...cafeGroup('croissant'), ...cafeGroup('bagel'),
    ...cafeGroup('blueberry-muffin'), ...cafeGroup('scone'),
  ],
  Lunch: () => [
    'item-pasta', 'cat-lunch', ...bucket('pasta'), ...bucket('pizza'), ...bucket('burger'),
    ...bucket('sandwich'), ...bucket('salad'), ...bucket('tacos'), ...bucket('ramen'),
    ...bucket('seafood'), ...bucket('steak'), ...bucket('dumplings'), ...bucket('sushi'), ...bucket('soup'),
  ],
  Drinks: () => ['second-pour', ...bucket('drinks'), ...cafeGroup('iced-tea'), ...cafeGroup('lemonade')],
  Dessert: () => [
    'cold-hands', 'gramercy-pie', ...bucket('dessert'),
    ...cafeGroup('cheesecake'), ...cafeGroup('cookie'), ...cafeGroup('madeleine'), ...cafeGroup('apple-cake'),
  ],
  Grocery: () => [
    'bodega-verde', ...bucket('juice'), ...BREAD_FOOD, ...BAGEL_FOOD,
    ...cafeGroup('fruit'), ...cafeGroup('granola'), ...cafeGroup('smoothie'), ...cafeGroup('orange-juice'),
  ],
};

function hashText(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function rotate<T>(items: T[], offset: number): T[] {
  if (items.length <= 1) return items;
  const shift = ((offset % items.length) + items.length) % items.length;
  return shift === 0 ? items : [...items.slice(shift), ...items.slice(0, shift)];
}

/** Return ordered candidate photo keys matching this offer's shop, dish, and category. */
export function offerPhotoCandidates(row: PhotoTarget): string[] {
  const direct: string[] = [];
  if (hasPhoto(row.id)) direct.push(row.id);
  const dishPhoto = row.menu?.[0]?.photo;
  if (dishPhoto && hasPhoto(dishPhoto)) direct.push(dishPhoto);

  const dish = `${row.headline} ${row.menu?.[0]?.name ?? ''}`.toLowerCase();
  let matched: string[] = [];
  if (/matcha/.test(dish)) {
    matched = ['food-coffee-73ce1e3e', 'food-coffee-a7d8f07a', ...cafeGroup('iced-latte'), ...bucket('coffee')];
  } else if (/cold brew/.test(dish)) {
    matched = ['food-coffee-91c8bc72', 'food-coffee-b73c92a6', 'night-owl', 'cat-iced-coffee', ...cafeGroup('iced-latte')];
  } else if (/iced/.test(dish) && row.category === 'Coffee') {
    matched = ['cat-iced-espresso', 'night-owl', 'food-coffee-3c60238c', 'food-coffee-9680c4a8', ...cafeGroup('iced-latte'), ...cafeGroup('iced-tea')];
  } else {
    for (const [pattern, getPool] of DISH_POOLS) {
      if (pattern.test(dish)) {
        matched = getPool();
        break;
      }
    }
    if (!matched.length && /cortado/.test(dish)) {
      matched = ['kettle-room', 'food-coffee-943f3eaa', 'food-coffee-166b37f6', ...bucket('coffee')];
    } else if (!matched.length && /coffee|latte|espresso|cappuccino|mocha|\btea\b|chai/.test(dish)) {
      matched = ['cat-espresso', 'kettle-room', 'item-espresso', 'cat-brewed', ...bucket('coffee'), ...cafeGroup('latte'), ...cafeGroup('coffee'), ...cafeGroup('chai')];
    }
  }

  const categoryPool = (CATEGORY_POOLS[row.category] ?? CATEGORY_POOLS.Lunch)();
  const isFixedId = row.id === 'unknown' || row.id === 'server:cafe';
  const primaryPool = uniqueAvailable(matched);
  const variedPrimary = !isFixedId && primaryPool.length > 1 ? rotate(primaryPool, hashText(row.id)) : primaryPool;
  const variedCategory = !isFixedId && categoryPool.length > 1 ? rotate(uniqueAvailable(categoryPool), hashText(row.id)) : uniqueAvailable(categoryPool);

  return uniqueAvailable([...direct, ...variedPrimary, ...variedCategory, 'cat-lunch']);
}

export function offerPhoto(row: PhotoTarget): string {
  return offerPhotoCandidates(row)[0];
}

/** Assign a photo to every row in display order so adjacent rows never share a photo and repeats are minimized. */
export function assignOfferPhotos<T extends PhotoTarget>(rows: readonly T[]): Map<string, string> {
  const assigned = new Map<string, string>();
  const usedCounts = new Map<string, number>();
  let previousPhoto: string | null = null;

  for (const row of rows) {
    const candidates = offerPhotoCandidates(row);
    const nonAdjacent = candidates.filter((key) => key !== previousPhoto);
    const pool = nonAdjacent.length ? nonAdjacent : candidates;

    let best = pool[0];
    let bestCount = usedCounts.get(best) ?? 0;
    for (let i = 1; i < pool.length && bestCount > 0; i++) {
      const candidate = pool[i];
      const count = usedCounts.get(candidate) ?? 0;
      if (count < bestCount) {
        best = candidate;
        bestCount = count;
      }
    }

    assigned.set(row.id, best);
    usedCounts.set(best, (usedCounts.get(best) ?? 0) + 1);
    previousPhoto = best;
  }

  return assigned;
}
