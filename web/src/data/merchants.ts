export type Category = 'Coffee' | 'Bakery' | 'Lunch' | 'Drinks' | 'Dessert' | 'Grocery';
export type NearbyOffer = {
  id: string; merchant: string; category: Category; item: string; address: string;
  lat: number; lng: number; original: number; discount: number; quantity: number; available: number;
  minutesLeft: number; radius: number; rating: number;
  /** Menu items; `deal` marks the ones the live discount applies to. Prices in cents. */
  menu?: { name: string; price: number; deal?: boolean }[];
};



export const benefits = [
  { title: '3x points on dining', detail: 'Earned on every Pulse order paid with your Bilt Card.' },
  { title: 'Neighborhood perk', detail: 'An extra 200 points on your first order at a new spot this month.' },
  { title: 'Rent Day bonus', detail: 'Points on dining double on the 1st of the month.' },
];
