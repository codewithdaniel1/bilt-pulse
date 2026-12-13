import type { Category } from './merchants';
type Dish = { name: string; price: number };
const menus: Record<string, Dish[]> = {
  coffee: [{ name: 'Cappuccino', price: 550 }, { name: 'Iced Latte', price: 650 }, { name: 'Butter Croissant', price: 475 }],
  bagel: [{ name: 'Everything Bagel with Cream Cheese', price: 650 }, { name: 'Smoked Salmon Bagel', price: 1400 }, { name: 'Egg and Cheddar Bagel', price: 950 }],
  bakery: [{ name: 'Butter Croissant', price: 475 }, { name: 'Pain au Chocolat', price: 550 }, { name: 'Blueberry Muffin', price: 450 }],
  italian: [{ name: 'Rigatoni alla Vodka', price: 2600 }, { name: 'Spaghetti al Pomodoro', price: 2400 }, { name: 'Burrata and Tomato Salad', price: 1800 }],
  pizza: [{ name: 'Margherita Pizza', price: 1800 }, { name: 'Pepperoni Pizza', price: 2100 }, { name: 'Caesar Salad', price: 1400 }],
  japanese: [{ name: 'Spicy Miso Ramen', price: 1900 }, { name: 'Salmon Avocado Roll', price: 1200 }, { name: 'Vegetable Gyoza', price: 900 }],
  chinese: [{ name: 'Pork and Chive Dumplings', price: 1200 }, { name: 'Dan Dan Noodles', price: 1800 }, { name: 'Vegetable Fried Rice', price: 1600 }],
  mexican: [{ name: 'Chicken Tacos', price: 1600 }, { name: 'Carnitas Tacos', price: 1700 }, { name: 'Guacamole and Chips', price: 1400 }],
  french: [{ name: 'Cheeseburger and Frites', price: 2900 }, { name: 'Steak Frites', price: 3900 }, { name: 'Roasted Beet Salad', price: 1800 }],
  seafood: [{ name: 'Grilled Salmon', price: 3200 }, { name: 'Shrimp Cocktail', price: 2200 }, { name: 'Lobster Roll', price: 3400 }],
  dessert: [{ name: 'Chocolate Layer Cake', price: 1100 }, { name: 'Vanilla Bean Cheesecake', price: 1000 }, { name: 'Pistachio Gelato', price: 800 }],
  deli: [{ name: 'Pastrami on Rye', price: 1800 }, { name: 'Turkey and Avocado Sandwich', price: 1500 }, { name: 'Chopped Salad', price: 1400 }],
  drinks: [{ name: 'Classic Negroni', price: 1600 }, { name: 'Espresso Martini', price: 1800 }, { name: 'Old Fashioned', price: 1700 }],
  grocery: [{ name: 'Seasonal Fruit Bowl', price: 1100 }, { name: 'Fresh Orange Juice', price: 750 }, { name: 'Avocado and Hummus Wrap', price: 1200 }],
  american: [{ name: 'Grilled Chicken Sandwich', price: 1900 }, { name: 'Cheddar Cheeseburger', price: 2200 }, { name: 'Seasonal Green Salad', price: 1500 }],
};

// Local offer composition; verified public-menu results take precedence at the call site.
// Do not attach a source URL to an item unless it was actually read from that source.
type Place = { name: string; cuisine?: string | null; category?: string | null };
function menuKind(place: Place) {
  const name = place.name.toLowerCase();
  const text = `${name} ${place.cuisine ?? ''} ${place.category ?? ''}`.toLowerCase();
  const type = /cocktail|wine bar|bathtub gin|\bpub\b|\btavern\b/.test(text) ? 'drinks'
    : /grocery|bodega|produce/.test(text) ? 'grocery'
    : /bagel/.test(text) ? 'bagel'
    : /coffee|espresso|cafe cluny|cafe charmant/.test(text) ? (/cluny|charmant/.test(name) ? 'french' : 'coffee')
      : /cake|dessert|gelato|ice cream/.test(text) ? 'dessert'
        : /bakery|pastry|patisserie|boulangerie/.test(text) ? 'bakery'
          : /pizza|pizzeria/.test(text) ? 'pizza'
            : /ramen|sushi|japanese|ishida/.test(text) ? 'japanese'
              : /chinese|dumpling|szechuan|sichuan/.test(text) ? 'chinese'
                : /mexican|taco|mole |mole$/.test(text) ? 'mexican'
                  : /italian|trattoria|osteria|cucina|barbuto|malaparte|angie|anton|entwine/.test(text) ? 'italian'
                    : /french|bistro|brasserie|pastis|balthazar/.test(text) ? 'french'
                      : /seafood|oyster|fish/.test(text) ? 'seafood'
                        : /deli|sandwich|baguette/.test(text) ? 'deli' : 'american';
  return type;
}
export function neighborhoodMenu(place: Place): Dish[] { return menus[menuKind(place)].map((item) => ({ ...item })); }
export function neighborhoodCategory(place: Place): Category {
  return ({ coffee: 'Coffee', bagel: 'Bakery', bakery: 'Bakery', dessert: 'Dessert', drinks: 'Drinks', grocery: 'Grocery' } as Record<string, Category>)[menuKind(place)] ?? 'Lunch';
}
