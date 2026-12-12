const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const money = (cents: number) => currency.format(cents / 100);
export const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
