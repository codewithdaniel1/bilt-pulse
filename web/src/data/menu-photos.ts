// Menu block photos: keys of bundled photos in web/src/assets/photos (credited in photo-credits.ts).
// An item's own photo wins, then its category's; items with neither show a category icon.
export const itemPhotos: Record<string, string> = {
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
