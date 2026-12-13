import { hasPhoto } from '@/components/ui/photo';

export function offerPhoto(row: { id: string; headline: string; category: string; menu?: { name: string }[] }): string {
  if (hasPhoto(row.id)) return row.id;
  const dish = `${row.headline} ${row.menu?.[0]?.name ?? ''}`.toLowerCase();
  if (/dumpling|wonton|gyoza/.test(dish)) return 'item-dumplings';
  if (/burger/.test(dish)) return 'item-burger';
  if (/salad|insalata/.test(dish)) return 'item-salad';
  if (/pasta|spaghetti|rigatoni|tagliatelle|vermicelli|devozione|carbonara/.test(dish)) return 'item-pasta';
  if (/croissant/.test(dish)) return 'item-croissant';
  if (/wrap|sandwich|toast|brioche/.test(dish)) return 'cat-lunch';
  if (/omelette/.test(dish)) return 'cat-omelette';
  if (/\begg/.test(dish)) return 'cat-eggs';
  if (/bagel/.test(dish)) return 'cat-bagel';
  if (/smoothie|juice/.test(dish)) return 'cat-smoothie';
  if (/muffin|\bbun\b|pastry|scone/.test(dish)) return 'cat-pastries';
  if (/pancake/.test(dish)) return 'cat-breakfast';
  if (/sashimi/.test(dish)) return 'item-sashimi';
  if (/roll|maki|sushi/.test(dish)) return 'item-maki';
  if (/edamame/.test(dish)) return 'item-edamame';
  if (/iced|cold brew/.test(dish) && row.category === 'Coffee') return 'cat-iced-espresso';
  if (/coffee|latte|espresso|cortado|cappuccino|mocha|\btea\b/.test(dish)) return 'cat-espresso';
  return ({ Coffee: 'cat-espresso', Bakery: 'cat-pastries', Lunch: 'item-pasta', Drinks: 'second-pour', Dessert: 'cold-hands', Grocery: 'bodega-verde' } as Record<string, string>)[row.category] ?? 'cat-lunch';
}
