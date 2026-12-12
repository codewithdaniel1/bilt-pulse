// A merchant's menu, in the shape the catalog sync delivers: one entry per sellable item.
// Prices and costs are in cents; `special` marks seasonal or limited items.
export type MenuItem = { id: string; name: string; category: string; price: number; cost: number; special?: boolean };

export const menu: { syncedAt: number; source: string; items: MenuItem[] } = {
  syncedAt: Date.now() - 2 * 60 * 60_000,
  source: 'junipercoffee.com/menu',
  items: [
    { id: 'espresso', name: 'Espresso', category: 'Espresso', price: 350, cost: 70 },
    { id: 'cortado', name: 'Cortado', category: 'Espresso', price: 475, cost: 110 },
    { id: 'cappuccino', name: 'Cappuccino', category: 'Espresso', price: 525, cost: 120 },
    { id: 'latte', name: 'Latte', category: 'Espresso', price: 575, cost: 135 },
    { id: 'oat-latte', name: 'Oat milk latte', category: 'Espresso', price: 625, cost: 170 },
    { id: 'mocha', name: 'Mocha', category: 'Espresso', price: 625, cost: 165 },
    { id: 'drip', name: 'Drip coffee', category: 'Brewed', price: 325, cost: 45 },
    { id: 'cold-brew', name: 'Cold brew', category: 'Brewed', price: 500, cost: 80 },
    { id: 'pour-over', name: 'Pour-over', category: 'Brewed', price: 550, cost: 120 },
    { id: 'matcha', name: 'Matcha latte', category: 'Tea', price: 600, cost: 180 },
    { id: 'chai', name: 'Chai latte', category: 'Tea', price: 550, cost: 130 },
    { id: 'earl-grey', name: 'Earl grey', category: 'Tea', price: 375, cost: 40 },
    { id: 'croissant', name: 'Butter croissant', category: 'Pastries', price: 425, cost: 140 },
    { id: 'almond-croissant', name: 'Almond croissant', category: 'Pastries', price: 525, cost: 190 },
    { id: 'morning-bun', name: 'Morning bun', category: 'Pastries', price: 450, cost: 150 },
    { id: 'banana-bread', name: 'Banana bread', category: 'Pastries', price: 400, cost: 110 },
    { id: 'cardamom-bun', name: 'Cardamom bun', category: 'Pastries', price: 500, cost: 165, special: true },
    { id: 'egg-brioche', name: 'Egg & cheese on brioche', category: 'Breakfast', price: 850, cost: 290 },
    { id: 'avocado-toast', name: 'Avocado toast', category: 'Breakfast', price: 1100, cost: 380 },
    { id: 'yogurt', name: 'Yogurt & granola', category: 'Breakfast', price: 750, cost: 230 },
    { id: 'maple-oat', name: 'Maple oat latte', category: 'Espresso', price: 675, cost: 190, special: true },
    { id: 'coffee-croissant', name: 'Coffee & croissant', category: 'Pastries', price: 1200, cost: 450, special: true },
    { id: 'gingerbread-cold-brew', name: 'Gingerbread cold brew', category: 'Brewed', price: 600, cost: 110, special: true },
    { id: 'beans', name: 'Whole bean coffee, 12 oz', category: 'Retail', price: 1900, cost: 850 },
  ],
};

export const menuCategories = [...new Set(menu.items.map((item) => item.category))];
/** The smallest margin, in cents, an item may keep after a discount. */
export const MIN_ITEM_MARGIN = 50;
