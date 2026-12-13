// Bilt member offers come from the server (Member MCP); a benefit "matches" a place when it names the merchant.
export type MemberOffer = { title: string; description: string; dining: boolean; url: string | null; ends?: string };


export function benefitFor(offers: MemberOffer[], merchant: string): MemberOffer | null {
  const name = merchant.trim().toLowerCase();
  if (name.length < 4) return null;
  return offers.find((offer) => `${offer.title} ${offer.description}`.toLowerCase().includes(name)) ?? null;
}
