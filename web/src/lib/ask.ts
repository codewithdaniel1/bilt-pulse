// Turns a plain request like "under $15, ten-minute walk, quick lunch" into filters.
// Rules only: prices, walking limits and food words. Whatever is left becomes a text search.
import type { Category } from '@/data/merchants';

export type Ask = { maxPrice: number | null; maxWalk: number | null; categories: Category[]; quick: boolean; text: string };

const numbers: Record<string, number> = { five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30 };
const words: [RegExp, Category][] = [
  [/\b(coffee|espresso|latte|cortado|cappuccino|tea|matcha)\b/, 'Coffee'],
  [/\b(bakery|pastry|pastries|croissant|bread|bun|buns|cookie)\b/, 'Bakery'],
  [/\b(lunch|noodles?|sandwich|bowl|pizza|slice|salad|soup|deli)\b/, 'Lunch'],
  [/\b(drinks?|wine|beer|cocktails?|bar)\b/, 'Drinks'],
  [/\b(dessert|gelato|ice cream|pie|sweet|sweets)\b/, 'Dessert'],
  [/\b(grocery|groceries|fruit|juice|snacks?)\b/, 'Grocery'],
];

export function parseAsk(input: string): Ask {
  let rest = ` ${input.toLowerCase()} `;
  const take = (pattern: RegExp) => { const match = rest.match(pattern); if (match) rest = rest.replace(match[0], ' '); return match; };

  const price = take(/(?:under|below|less than|max|up to|<)\s*\$?\s*(\d+(?:\.\d+)?)/) ?? take(/\$\s*(\d+(?:\.\d+)?)/);
  const walk = take(/(\d+|five|ten|fifteen|twenty|thirty)[\s-]*(?:min(?:ute)?s?)(?:\s*walk)?/);
  const quick = Boolean(take(/\b(quick|fast|grab and go|on the go)\b/));
  const categories: Category[] = [];
  for (const [pattern, category] of words) {
    if (pattern.test(rest)) { categories.push(category); rest = rest.replace(pattern, ' '); }
  }
  const text = rest.replace(/\b(something|a|an|the|some|for|me|find|walk|away|near|nearby|and|with|within|place|spot|i want|want)\b/g, ' ')
    .replace(/[,.!?]/g, ' ').replace(/\s+/g, ' ').trim();

  return {
    maxPrice: price ? Math.round(Number(price[1]) * 100) : null,
    maxWalk: walk ? (numbers[walk[1]] ?? Number(walk[1])) : quick ? 8 : null,
    categories, quick, text,
  };
}

export const hasConstraints = (ask: Ask) => ask.maxPrice !== null || ask.maxWalk !== null || ask.categories.length > 0;
