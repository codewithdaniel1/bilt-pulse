const minutesByWord = { five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30 };
const terms = [
  [/\b(coffee|espresso|latte|cortado|cappuccino|tea|matcha)\b/i, 'Coffee'],
  [/\b(bakery|pastry|pastries|croissant|bread|buns?|cookies?)\b/i, 'Bakery'],
  [/\b(lunch|noodles?|sandwich|wrap|bowl|pizza|slice|salad|soup|deli)\b/i, 'Lunch'],
  [/\b(drinks?|wine|beer|cocktails?|bar)\b/i, 'Drinks'],
  [/\b(dessert|gelato|ice cream|pie|sweets?)\b/i, 'Dessert'],
  [/\b(grocery|groceries|fruit|juice|snacks?)\b/i, 'Grocery'],
];

export function parseAsk(input) {
  let rest = input.toLowerCase();
  const take = (pattern) => {
    const match = rest.match(pattern);
    if (match) rest = rest.replace(match[0], ' ');
    return match;
  };
  const price = take(/(?:under|below|less than|max|up to|<)\s*\$?\s*(\d+(?:\.\d+)?)/) ?? take(/\$\s*(\d+(?:\.\d+)?)/);
  const walk = take(/(\d+|five|ten|fifteen|twenty|thirty)[\s-]*(?:min(?:ute)?s?)\b(?:\s*walk)?/);
  const quick = Boolean(take(/\b(quick|fast|grab and go|on the go)\b/));
  const categories = terms.filter(([pattern]) => take(pattern)).map(([, category]) => category);
  const text = rest.replace(/\b(something|a|an|the|some|for|me|find|walk|away|near|nearby|and|with|within|place|spot|i want|want)\b/g, ' ')
    .replace(/[,.!?]/g, ' ').replace(/\s+/g, ' ').trim();
  return {
    maxPrice: price ? Math.round(Number(price[1]) * 100) : null,
    maxWalk: walk ? (minutesByWord[walk[1]] ?? Number(walk[1])) : quick ? 8 : null,
    categories, quick, text,
  };
}

export const hasConstraints = (ask) => ask.maxPrice !== null || ask.maxWalk !== null || ask.categories.length > 0;

export function offerMatches(offer, ask, walkingMinutes) {
  const description = `${offer.name} ${offer.category ?? ''} ${offer.merchant}`.toLowerCase();
  return (ask.maxPrice === null || offer.price <= ask.maxPrice)
    && (ask.maxWalk === null || (walkingMinutes !== null && walkingMinutes <= ask.maxWalk))
    && (!ask.categories.length || terms.some(([pattern, category]) => ask.categories.includes(category) && pattern.test(description)))
    && (!ask.text || ask.text.split(' ').every((word) => description.includes(word)));
}
