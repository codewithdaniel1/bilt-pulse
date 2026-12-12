type Category = 'Coffee' | 'Bakery' | 'Lunch' | 'Drinks' | 'Dessert' | 'Grocery';
export type Ask = { maxPrice: number | null; maxWalk: number | null; categories: Category[]; quick: boolean; text: string };
export function parseAsk(input: string): Ask;
export function hasConstraints(ask: Ask): boolean;
