// The menu items worth comparing with nearby shops, with the search term to scrape for each.
// Built from the workspace menu, so skus and prices always match the repo's menu file.
// Drinks sold in sizes are compared at 12 oz, or the middle size.

// [pattern on our item name, search term]. The first menu item that matches a pattern is used.
const COMPARABLE = [
  [/^house coffee$/i, 'drip coffee'],
  [/^americano$/i, 'americano'],
  [/^espresso$/i, 'espresso'],
  [/^latte$/i, 'latte'],
  [/^cappuccino$/i, 'cappuccino'],
  [/^cortado$/i, 'cortado'],
  [/^flat white$/i, 'flat white'],
  [/^macchiato$/i, 'macchiato'],
  [/^caf[eé] mocha$/i, 'mocha'],
  [/^cold brew/i, 'cold brew'],
  [/^iced latte$/i, 'iced latte'],
  [/matcha latte$/i, 'matcha latte'],
  [/chai latte$/i, 'chai latte'],
  [/hot chocolate(?!.*box)/i, 'hot chocolate'],
  [/^hot tea$/i, 'hot tea'],
  [/^plain croissant$/i, 'croissant'],
  [/^chocolate croissant$/i, 'chocolate croissant'],
  [/^almond croissant$/i, 'almond croissant'],
  [/muffin/i, 'blueberry muffin'],
  [/^chocolate chip cookie$/i, 'chocolate chip cookie'],
  [/banana .*(loaf|bread)/i, 'banana bread'],
  [/^bagel with spread/i, 'bagel with cream cheese'],
  [/^avocado toast$/i, 'avocado toast'],
  [/^breakfast bagel sandwich$/i, 'bacon egg and cheese bagel'],
  [/^croissant breakfast sandwich$/i, 'egg and cheese croissant'],
  [/^chicken salad sandwich$/i, 'chicken salad sandwich'],
  [/^ham (&|and) swiss$/i, 'ham and swiss sandwich'],
  [/^caesar salad$/i, 'caesar salad'],
  [/^orange juice$/i, 'orange juice'],
  [/make your own smoothie/i, 'smoothie'],
  [/pancakes/i, 'pancakes'],
];

const base = (name) => String(name).split(' - ')[0].trim();

/** For a drink sold in sizes ("Latte - 8oz", "- 12oz", "- 16oz"), compare the 12 oz or the middle size. */
function standardSize(variants) {
  const twelve = variants.find((v) => /\b12\s?oz\b/i.test(v.name));
  if (twelve) return twelve;
  const sorted = [...variants].sort((a, b) => a.price - b.price);
  return sorted[(sorted.length - 1) >> 1];
}

export function scrapeList(menu) {
  const list = [];
  for (const [pattern, search] of COMPARABLE) {
    const first = menu.find((i) => pattern.test(base(i.name)) && !/box|serves/i.test(i.name));
    if (!first) continue;
    const item = standardSize(menu.filter((i) => base(i.name) === base(first.name) && i.category === first.category));
    list.push({ sku: item.sku, name: item.name, price: item.price, search });
  }
  return list;
}
