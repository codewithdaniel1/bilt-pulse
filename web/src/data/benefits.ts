// Bilt member offers come from the server (Member MCP); a benefit "matches" a place when it names the merchant.
export type MemberOffer = { title: string; description: string; dining: boolean; url: string | null; ends?: string };
export type BiltRewardType = 'dining' | 'member_offer';

export function hasBiltBenefit(offers: MemberOffer[], merchant: string, partner: { diningPartner: boolean } | null, types: ReadonlySet<BiltRewardType> = new Set(['dining', 'member_offer'])): boolean {
  return Boolean((types.has('dining') && partner?.diningPartner) || (types.has('member_offer') && benefitFor(offers, merchant)));
}


export function benefitFor(offers: MemberOffer[], merchant: string): MemberOffer | null {
  const name = merchant.trim().toLowerCase();
  if (name.length < 4) return null;
  return offers.find((offer) => `${offer.title} ${offer.description}`.toLowerCase().includes(name)) ?? null;
}
