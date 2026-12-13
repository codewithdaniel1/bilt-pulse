import cafePhotos from './cafe-photos.json';
import foodPhotos from './food-photos.json';
import { hasPhoto } from '@/components/ui/photo';

const cafeKeys = Object.keys(cafePhotos.credits);
const cafeGroup = (prefix: string) => cafeKeys.filter((k) => k.startsWith(`cafe-photo-${prefix}-`));
type FoodBucket = keyof typeof foodPhotos.byBucket;
const bucket = (name: FoodBucket) => foodPhotos.byBucket[name] ?? [];
const BAGEL_FOOD = ['food-bakery-c4238802', 'food-bakery-f1444112'];
const BREAD_FOOD = ['food-bakery-30744c8c', 'food-bakery-34ef307b'];
const PASTRY_FOOD = bucket('bakery').filter((k) => !BAGEL_FOOD.includes(k) && !BREAD_FOOD.includes(k));

// Menu block photos: keys of bundled photos in web/src/assets/photos (credited in photo-credits.ts).
// An item's own photo wins, then its category's; items with neither show a category icon.
export const itemPhotos: Record<string, string> = {
  ...cafePhotos.bySku,
  'kobrick-espresso': 'item-espresso',
  'kobrick-latte': 'cat-espresso',
  'kobrick-iced-latte': 'cat-iced-espresso',
  'kobrick-croissant': 'item-croissant',
  'catch-edamame': 'item-edamame',
  'catch-roll': 'item-maki',
  'catch-truffle-sashimi': 'item-sashimi',
};
export const categoryPhotos: Record<string, string> = {
  'Breakfast Specials': 'cat-breakfast',
  'Scrambled Eggs': 'cat-eggs',
  Omelettes: 'cat-omelette',
  Bagels: 'cat-bagel',
  Lunch: 'cat-lunch',
  Sides: 'cat-sides',
  'Brewed Coffee & Tea': 'cat-brewed',
  'Iced Coffee and Tea': 'cat-iced-coffee',
  'Espresso Drinks': 'cat-espresso',
  'Iced Espresso Drinks': 'cat-iced-espresso',
  'Seasonal drink menu': 'cat-seasonal',
  'Smoothies & Juices': 'cat-smoothie',
  'Bottled Drinks': 'cat-bottled',
  'Pastries + Sweets': 'cat-pastries',
  'Hot Beverages': 'cat-brewed',
  'Cold Beverages': 'cat-iced-coffee',
  Pastries: 'cat-pastries',
};

const categoryPools: Record<string, () => string[]> = {
  'Breakfast Specials': () => [...cafeGroup('pancakes'), ...cafeGroup('avocado-toast'), ...cafeGroup('egg-sandwich'), ...cafeGroup('breakfast-wrap'), ...bucket('breakfast')],
  'Scrambled Eggs': () => ['cat-eggs', ...cafeGroup('scramble'), ...bucket('breakfast')],
  Omelettes: () => ['cat-omelette', ...cafeGroup('omelette')],
  Bagels: () => ['cat-bagel', ...BAGEL_FOOD, ...cafeGroup('bagel'), ...cafeGroup('salmon-bagel')],
  Lunch: () => ['cat-lunch', ...bucket('sandwich'), ...bucket('salad'), ...bucket('soup'), ...cafeGroup('salad'), ...cafeGroup('soup')],
  Sides: () => ['cat-sides', ...cafeGroup('side-egg'), ...cafeGroup('granola'), ...cafeGroup('fruit'), ...bucket('juice')],
  'Brewed Coffee & Tea': () => ['cat-brewed', ...cafeGroup('coffee'), ...cafeGroup('chai'), ...bucket('coffee')],
  'Iced Coffee and Tea': () => ['cat-iced-coffee', ...cafeGroup('iced-tea'), ...cafeGroup('iced-latte'), ...bucket('coffee')],
  'Espresso Drinks': () => ['cat-espresso', 'item-espresso', ...cafeGroup('latte'), ...bucket('coffee')],
  'Iced Espresso Drinks': () => ['cat-iced-espresso', ...cafeGroup('iced-latte'), ...bucket('coffee')],
  'Seasonal drink menu': () => ['cat-seasonal', ...cafeGroup('latte'), ...cafeGroup('chai'), ...bucket('coffee')],
  'Smoothies & Juices': () => ['cat-smoothie', ...cafeGroup('smoothie'), ...cafeGroup('orange-juice'), ...bucket('juice')],
  'Bottled Drinks': () => ['cat-bottled', ...cafeGroup('lemonade'), ...cafeGroup('iced-tea'), ...bucket('juice')],
  'Pastries + Sweets': () => ['cat-pastries', ...PASTRY_FOOD, ...BREAD_FOOD, ...bucket('dessert'), ...cafeGroup('croissant'), ...cafeGroup('blueberry-muffin'), ...cafeGroup('madeleine'), ...cafeGroup('scone'), ...cafeGroup('cookie')],
  'Hot Beverages': () => ['cat-brewed', 'cat-espresso', ...cafeGroup('coffee'), ...cafeGroup('latte'), ...bucket('coffee')],
  'Cold Beverages': () => ['cat-iced-coffee', 'cat-iced-espresso', ...cafeGroup('iced-latte'), ...cafeGroup('iced-tea'), ...bucket('coffee')],
  Pastries: () => ['cat-pastries', 'item-croissant', ...cafeGroup('croissant'), ...PASTRY_FOOD],
};

export const menuPhoto = (item: { sku: string; category: string; name?: string }): string | undefined => {
  if (itemPhotos[item.sku]) return itemPhotos[item.sku];
  const name = item.name?.toLowerCase() ?? '';
  if (/pancake/.test(name)) return 'cat-breakfast';
  if (/croissant/.test(name) && !/sandwich/.test(name)) return 'item-croissant';
  if (/\biced\b.*(?:latte|cappuccino|espresso)|cold.*latte/.test(name)) return 'cat-iced-espresso';
  if (/\b(?:espresso|americano|macchiato)\b/.test(name) && !/iced/.test(name)) return 'item-espresso';
  if (/\biced coffee\b|cold brew/.test(name)) return 'cat-iced-coffee';
  // A pancake photo is misleading on a wrap or avocado toast, even in the same category.
  if (['Breakfast Specials', 'Sides'].includes(item.category)) return undefined;
  return categoryPhotos[item.category];
};

/** Ordered candidate photo keys for a menu item, starting with its exact match then category/dish peers. */
export const menuPhotoCandidates = (item: { sku: string; category: string; name?: string }): string[] => {
  const primary = menuPhoto(item);
  // Respect the Breakfast Specials / Sides guard so wraps and avocado toast do not fall back to pancakes.
  if (!primary) return [];
  const pool = categoryPools[item.category]?.() ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const key of [primary, ...pool]) {
    if (key && !seen.has(key) && hasPhoto(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  return out;
};
