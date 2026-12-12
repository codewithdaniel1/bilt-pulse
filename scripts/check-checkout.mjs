import { randomUUID } from 'node:crypto';
import { createCheckoutClient } from '../lib/bilt.mjs';
import { HttpError } from '../lib/pulse.mjs';

const secret = process.env.BILT_CHECKOUT_CLIENT_SECRET?.trim();
const clientId = process.env.BILT_CHECKOUT_CLIENT_ID?.trim() || 'partner-bilt-hackathon';
if (!secret) {
  console.error('Set BILT_CHECKOUT_CLIENT_SECRET in your local .env.');
  process.exitCode = 1;
} else {
  try {
    const client = createCheckoutClient({ clientId, secret });
    // Read a new order ID to verify both OAuth and Checkout API access.
    await client.forOrder(`pulse_check_${randomUUID()}`);
    console.log('Bilt staging OAuth and Checkout session reads succeeded.');
  } catch (error) {
    const text = error instanceof HttpError ? error.message : 'Could not reach Bilt staging.';
    console.error(text);
    process.exitCode = 1;
  }
}
