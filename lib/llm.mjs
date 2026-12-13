// One call to an OpenAI-compatible chat endpoint: the Claude API (https://api.anthropic.com/v1) or the Gemini API hosting Gemma.
// The model only picks among computed candidates and writes the explanation.
import { HttpError } from './pulse.mjs';

export function llmConfig(env) {
  const baseUrl = env.LLM_BASE_URL?.trim().replace(/\/+$/, '');
  const model = env.LLM_MODEL?.trim();
  const key = env.LLM_API_KEY?.trim();
  if (!baseUrl || !model || !key) return null;
  const url = new URL(baseUrl);
  if (url.protocol !== 'https:') throw new Error('LLM_BASE_URL must use https.');
  // Claude personal or service account keys also need the workspace id header.
  const workspace = env.LLM_WORKSPACE_ID?.trim() || null;
  return { baseUrl, model, key, workspace };
}

const SYSTEM = [
  'You advise a small coffee shop on short discount offers for its slow hours.',
  'business contains the shop\'s own sales, staffing, available quantities and slow windows.',
  'competitors: verified prices of the same items at nearby shops, keyed by sku. Use competitor data only for items listed there.',
  'Prices are in cents.',
  'biltNeighborhood contains aggregate restaurant listings and observed Bilt bonus rates by radius. Use it as neighborhood context when available. These figures do not measure demand, guarantee bonus eligibility, or predict a merchant\'s own rewards.',
  'Choose up to 3 offers. For each windowId, choose a sku from that window\'s topItems.',
  'discount is a whole number from 5 to that item maxDiscountPct.',
  'minutes must be one of the selected window durationChoices. radius must come from business.offerRadii. quantity must be a whole number from 1 to the item availableQuantity.',
  'Prefer windows with the largest gap below typical and windows whose sales do not cover staff cost, popular items,',
  'and items where the shop charges more than the nearby median. Use a different item for each offer.',
  'headline: under 70 characters. reason: one or two plain sentences under 280 characters, for a shop owner.',
  'Do not state any numbers in headline or reason. The app shows the numbers.',
  'Reply with JSON only, in this shape:',
  '{"recommendations":[{"windowId":"...","sku":"...","discount":15,"minutes":60,"radius":0.5,"quantity":8,"headline":"...","reason":"..."}]}',
].join('\n');

/** Pull the first JSON object out of a reply that may include code fences or extra text. */
export function parseJsonReply(text) {
  if (typeof text !== 'string') return null;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
}

export async function askForRecommendations(config, facts, fetcher = fetch) {
  let response;
  try {
    response = await fetcher(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(45_000),
      headers: {
        Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json',
        ...(config.workspace ? { 'anthropic-workspace-id': config.workspace } : {}),
      },
      body: JSON.stringify({
        model: config.model,
        max_tokens: 4000,
        messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: JSON.stringify(facts) }],
      }),
    });
  } catch (error) {
    throw new HttpError(504, `The model did not respond (${error.name}).`);
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 429) throw new HttpError(429, 'The model is rate limited. Try again in a minute.');
  if (!response.ok) throw new HttpError(502, `The model returned HTTP ${response.status}${typeof data?.error?.message === "string" ? `: ${data.error.message.slice(0, 160)}` : ""}.`);
  const content = data?.choices?.[0]?.message?.content;
  const parsed = parseJsonReply(Array.isArray(content) ? content.map((part) => part?.text ?? '').join('') : content);
  if (!Array.isArray(parsed?.recommendations)) {
    const finish = data?.choices?.[0]?.finish_reason ?? 'unknown';
    console.error('Model reply could not be read (finish reason ' + finish + '):', String(typeof content === 'string' ? content : JSON.stringify(content)).slice(0, 600));
    throw new HttpError(502, `The model reply was not valid JSON (finish reason: ${finish}).`);
  }
  return parsed.recommendations;
}
