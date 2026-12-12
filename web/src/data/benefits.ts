// Bilt dining benefits shown next to Pulse offers. Same shape as a member offer card:
// a benefit "matches" a place when it names the merchant.
export type MemberOffer = { title: string; description: string; dining: boolean; url: string | null; ends?: string };

export const memberBenefits: MemberOffer[] = [
  { title: 'Field & Flour: 5x points', description: '5x Bilt Points on pastry orders at Field & Flour, paid with your Bilt Card.', dining: true, url: null, ends: 'Ends Dec 31' },
  { title: 'Lune Noodle Bar: $5 off $25', description: 'Take $5 off a $25 order at Lune Noodle Bar once this month.', dining: true, url: null, ends: 'Ends Dec 20' },
  { title: 'Second Pour: double points on Thursdays', description: 'Double Bilt Points every Thursday at Second Pour.', dining: true, url: null, ends: 'Every Thursday' },
  { title: 'Juniper Coffee: free pastry on your 5th visit', description: 'Your fifth Juniper Coffee order this month comes with a free butter croissant.', dining: true, url: null, ends: 'Resets monthly' },
  { title: '3x points on dining', description: 'Earned on dining paid with your Bilt Card, including Pulse orders.', dining: true, url: null },
  { title: 'Rent Day bonus', description: 'Points on dining double on the 1st of the month.', dining: true, url: null, ends: 'The 1st of each month' },
];

export function benefitFor(offers: MemberOffer[], merchant: string): MemberOffer | null {
  const name = merchant.trim().toLowerCase();
  if (name.length < 4) return null;
  return offers.find((offer) => `${offer.title} ${offer.description}`.toLowerCase().includes(name)) ?? null;
}
