import { createHash, randomBytes } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { HttpError } from './pulse.mjs';
import { summarizeMemberOffers } from './member-offers.mjs';

const memberRealm = 'https://www.bilt.com/realms/BILT/protocol/openid-connect';
const memberMcp = 'https://mcp.bilt.com/mcp';
const memberMcpOrigin = new URL(memberMcp).origin;
const memberClient = 'hackathon-connector';
const checkoutRealm = 'https://staging.biltrewards.com/realms/enterprise-partner/protocol/openid-connect/token';
const checkoutApi = 'https://staging.partnerapi.biltrewards.com/partner/checkout/v1/checkout-sessions';
const checkoutHost = 'https://staging.biltrewards.com';
const offerTool = 'get_offers';
const loyaltyTool = 'get_loyalty_user';
const cardSummaryTool = 'get_bilt_card_account_summary';
const networkOptions = { redirect: 'error' };
const memberRefreshes = new WeakMap();

const request = (url, options = {}) => fetch(url, {
  signal: AbortSignal.timeout(12_000), ...options, redirect: 'error',
});

function requestMemberMcp(input, options) {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin !== memberMcpOrigin) throw new HttpError(502, 'Unexpected Bilt Member MCP request destination.');
  return request(input, options);
}

function providerCode(value) {
  return typeof value === 'string' && /^[a-zA-Z_]{3,60}$/.test(value) ? ` (${value})` : '';
}

function tokenRequest(endpoint, fields) {
  return request(endpoint, { method: 'POST', body: new URLSearchParams(fields) });
}

export function startMemberConnect(session, origin) {
  const redirectUri = `${origin}/callback`;
  const verifier = randomBytes(32).toString('base64url');
  const state = randomBytes(32).toString('base64url');
  delete session.oauthExchange;
  session.oauth = { verifier, state, expires: Date.now() + 5 * 60_000 };
  const query = new URLSearchParams({
    client_id: memberClient, redirect_uri: redirectUri, response_type: 'code',
    scope: 'member:account:manage', resource: memberMcp, state,
    code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  });
  return `${memberRealm}/auth?${query}`;
}

function memberTokens(data, previous) {
  if (typeof data.access_token !== 'string') throw new HttpError(502, 'Bilt did not issue a member access token.');
  return {
    access: data.access_token,
    refresh: data.refresh_token || previous,
    expires: Date.now() + Math.max(0, Number(data.expires_in) || 0) * 1000,
  };
}

export async function finishMemberConnect(session, origin, params) {
  const pending = session?.oauth;
  if (!pending || pending.expires <= Date.now() || params.get('state') !== pending.state) {
    throw new HttpError(403, 'The sign-in request expired or could not be matched.');
  }
  delete session.oauth;
  const code = params.get('code');
  if (!code || params.has('error')) throw new HttpError(400, 'Bilt sign-in was cancelled.');
  session.oauthExchange = pending.state;
  try {
    const response = await tokenRequest(`${memberRealm}/token`, {
      client_id: memberClient, grant_type: 'authorization_code', code,
      code_verifier: pending.verifier, redirect_uri: `${origin}/callback`,
    });
    if (!response.ok) throw new HttpError(502, 'Bilt could not complete member sign-in.');
    const tokens = memberTokens(await response.json());
    if (session.oauthExchange !== pending.state) throw new HttpError(403, 'The sign-in request changed.');
    session.member = tokens;
    session.memberConnection = randomBytes(16).toString('base64url');
    delete session.checkedOffers;
    session.onMemberChange?.();
  } finally {
    if (session.oauthExchange === pending.state) delete session.oauthExchange;
  }
}

async function memberAccess(session) {
  const member = session.member;
  if (!member) throw new HttpError(401, 'Connect your Bilt account to load member information.');
  if (member.expires > Date.now() + 15_000) return member.access;
  const pending = memberRefreshes.get(session);
  if (pending?.member === member) return pending.result;

  const refresh = { member, result: refreshMemberAccess(session, member) };
  memberRefreshes.set(session, refresh);
  try {
    return await refresh.result;
  } finally {
    if (memberRefreshes.get(session) === refresh) memberRefreshes.delete(session);
  }
}

async function refreshMemberAccess(session, member) {
  const { refresh } = member;
  if (!refresh) {
    delete session.member;
    delete session.checkedOffers;
    session.onMemberChange?.();
    throw new HttpError(401, 'Bilt sign-in expired. Connect again.');
  }
  const response = await tokenRequest(`${memberRealm}/token`, {
    client_id: memberClient, grant_type: 'refresh_token', refresh_token: refresh,
  });
  const data = response.ok ? await response.json() : null;
  if (session.member !== member) throw new HttpError(401, 'The Bilt account connection changed. Check again.');
  if (!response.ok) {
    if (response.status === 400 || response.status === 401) {
      delete session.member;
      delete session.checkedOffers;
      session.onMemberChange?.();
      throw new HttpError(401, 'Bilt sign-in expired. Connect again.');
    }
    throw new HttpError(502, 'Bilt is temporarily unable to refresh the member session.');
  }
  session.member = memberTokens(data, refresh);
  session.onMemberChange?.();
  return session.member.access;
}

function memberToolError(error) {
  if (error instanceof HttpError) return error;
  if (error?.code === 401) return new HttpError(401, 'Bilt rejected the member session. Disconnect and sign in again.');
  if (error?.code === 403) return new HttpError(403, 'Bilt denied access to Member MCP. Check hackathon access with Bilt.');
  if (error?.code === 429) return new HttpError(429, 'Bilt Member MCP is rate limited. Try again shortly.');
  return new HttpError(502, 'The live Member MCP request failed. Try again shortly.');
}

async function withMemberToolReader(session, useTools, stopListing) {
  const connection = session.memberConnection;
  const access = await memberAccess(session);
  const client = new Client({ name: 'Bilt Pulse', version: '0.1.0' });
  const transport = new StreamableHTTPClientTransport(new URL(memberMcp), {
    requestInit: { ...networkOptions, headers: { Authorization: `Bearer ${access}` } },
    fetch: requestMemberMcp,
  });
  try {
    await client.connect(transport, { timeout: 12_000 });
    const tools = [];
    let cursor;
    for (let pageNumber = 0; pageNumber < 10; pageNumber++) {
      const page = await client.listTools(cursor ? { cursor } : undefined, { timeout: 12_000 });
      tools.push(...page.tools);
      cursor = page.nextCursor;
      if (!cursor || stopListing(tools)) break;
    }
    return await useTools(async (select, unavailable, args = {}) => {
      if (!session.member || session.memberConnection !== connection) {
        throw new HttpError(401, 'The Bilt account connection changed. Check again.');
      }
      const documented = tools.find(select);
      if (!documented || documented.inputSchema.required?.some((key) => !Object.hasOwn(args, key))) {
        throw new HttpError(502, unavailable);
      }
      try {
        return await readToolResult(client, documented.name, args);
      } catch (error) {
        throw memberToolError(error);
      }
    });
  } catch (error) {
    throw memberToolError(error);
  } finally {
    if (transport.sessionId) await transport.terminateSession().catch(() => {});
    await client.close().catch(() => {});
  }
}

async function readToolResult(client, name, args) {
  const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 12_000 });
  const texts = result.content?.filter((part) => part.type === 'text').map((part) => part.text) ?? [];
  const parsed = texts.map((part) => {
    try { return JSON.parse(part); } catch { return null; }
  });
  const structured = result.structuredContent;
  if (result.isError || structured?.success === false || parsed.some((part) => part?.success === false)) {
    const failure = [structured?.error_code, ...parsed.map((part) => part?.error_code), ...texts]
      .filter((part) => typeof part === 'string').join(' ');
    if (failure.includes('ACCESS_NOT_ENABLED')) {
      throw new HttpError(403, 'Bilt Member MCP access is disabled for this member or hackathon client.');
    }
    if (failure.includes('RATE_LIMITED')) throw new HttpError(429, 'Bilt Member MCP is rate limited. Try again shortly.');
    throw new HttpError(502, 'Bilt declined the member request.');
  }
  return { structured, content: texts.map((value, index) => parsed[index] ?? value) };
}

function readMemberTool(session, select, unavailable, args) {
  return withMemberToolReader(session, (read) => read(select, unavailable, args), (tools) => tools.some(select));
}

export async function checkBiltOffers(session) {
  const { structured, content } = await readMemberTool(session, (tool) => tool.name === offerTool,
    'This Bilt connection did not expose the documented offers tool with optional inputs.');
  return summarizeMemberOffers(structured ?? content);
}

function readMerchantTool(read, name, unavailable, args) {
  return read((tool) => tool.name === name && tool.annotations?.readOnlyHint === true
    && tool.annotations?.destructiveHint !== true
    && Object.keys(args).every((key) => Object.hasOwn(tool.inputSchema.properties ?? {}, key)), unavailable, args);
}

export function withBiltMerchantTools(session, useTools) {
  return withMemberToolReader(session, (read) => useTools({
    async lookup(location, restaurantName = location.name) {
      const { structured, content } = await readMerchantTool(read, 'get_restaurant_by_name',
        'This Bilt connection does not expose the read-only restaurant lookup.',
        { name: restaurantName, location_name: location.searchArea, result_limit: 5 });
      return structured ?? content[0];
    },
    async search({ lat, lng }, query = 'restaurants') {
      const { structured, content } = await readMerchantTool(read, 'omnisearch',
        'This Bilt connection does not expose the read-only geographic merchant search.',
        { query, latitude: lat, longitude: lng, page_size: 30 });
      return structured ?? content[0];
    },
  }), (tools) => ['omnisearch', 'get_restaurant_by_name'].every((name) => tools.some((tool) => tool.name === name)));
}

export function lookupBiltRestaurant(session, location, restaurantName = location.name) {
  return withBiltMerchantTools(session, ({ lookup }) => lookup(location, restaurantName));
}

export async function checkBiltPoints(session) {
  const { structured, content } = await readMemberTool(session,
    (tool) => tool.name === loyaltyTool && tool.annotations?.readOnlyHint === true && tool.annotations?.destructiveHint !== true,
    'This Bilt connection did not expose the read-only loyalty account tool.');
  const points = [structured, ...content].map((payload) => payload?.data?.availablePoints)
    .find((value) => Number.isSafeInteger(value));
  if (points === undefined) throw new HttpError(502, 'Bilt did not return a readable points balance.');
  return points;
}

export async function checkBiltCardLimit(session) {
  const { structured, content } = await readMemberTool(session,
    (tool) => tool.name === cardSummaryTool && tool.annotations?.readOnlyHint === true && tool.annotations?.destructiveHint !== true,
    'This connection did not expose the read-only Bilt Card account summary.');
  for (const payload of [structured, ...content]) {
    const limit = payload?.data?.creditLimit;
    if (typeof limit !== 'string') continue;
    const match = limit.trim().match(/^\$(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/);
    if (!match) continue;
    const cents = Number(match[1].replaceAll(',', '')) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
    if (Number.isSafeInteger(cents)) return cents;
  }
  throw new HttpError(502, 'Bilt did not return a usable total credit limit for this account.');
}

export function buildStagingCheckoutRequest({ orderId, offer, lines = [{ ...offer, quantity: 1 }], origin, testCustomerId, merchantId }) {
  const params = new URLSearchParams({ id: orderId, ...(merchantId ? { merchant: merchantId } : {}) });
  const returnUrl = `${origin}/checkout/return?${params}`;
  return {
    integratorCustomerId: testCustomerId || `pulse_test_${orderId}`,
    orderId,
    lineItems: lines.map(({ product, price, quantity }) => ({
      integratorSkuId: product.sku,
      title: product.name,
      lineItemType: 'PRODUCT',
      quantity,
      unitPriceCents: price,
      amountCents: price * quantity,
      currency: 'USD',
    })),
    ...(new URL(origin).hostname === 'localhost' ? {
      redirectOverrides: { paymentSuccess: returnUrl, sessionCancel: returnUrl, sessionExpired: returnUrl },
    } : {}),
  };
}

export function createCheckoutClient({ clientId, secret }, fetcher = request) {
  let token;
  let expires = 0;

  async function auth() {
    if (token && Date.now() < expires) return token;
    const response = await fetcher(checkoutRealm, {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: secret }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new HttpError(502, `Bilt Checkout staging OAuth returned HTTP ${response.status}${providerCode(data.error)}.`);
    }
    if (!data.access_token) throw new HttpError(502, 'Bilt staging did not issue a Checkout access token.');
    token = data.access_token;
    expires = Date.now() + Math.max(0, (Number(data.expires_in) || 0) - 15) * 1000;
    return token;
  }

  async function call(suffix, options = {}) {
    async function send() {
      let access;
      try { access = await auth(); }
      catch (error) {
        error.rejectedBeforeCreation = true;
        throw error;
      }
      return fetcher(checkoutApi + suffix, {
        ...options, headers: { ...options.headers, Authorization: `Bearer ${access}` },
      });
    }
    let response = await send();
    if (response.status === 401) {
      expires = 0;
      response = await send();
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.data) {
      const error = new HttpError(502, `Bilt Checkout staging API returned HTTP ${response.status}${providerCode(result.error?.code)}.`);
      error.rejectedBeforeCreation = [400, 403, 404, 422].includes(response.status);
      throw error;
    }
    return result.data;
  }

  async function open(id, payload) {
    const data = await call('', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': id },
      body: JSON.stringify(payload),
    });
    return { data, link: typeof data.launchCode === 'string'
      ? `${checkoutHost}/checkout/${encodeURIComponent(data.sessionId)}#launchCode=${encodeURIComponent(data.launchCode)}`
      : null };
  }

  async function forOrder(orderId) {
    const result = await call(`?${new URLSearchParams({ orderId })}`);
    if (result.orderId !== orderId || !Array.isArray(result.sessions)) {
      throw new HttpError(502, 'Bilt staging returned an unexpected Checkout session list.');
    }
    return result.sessions;
  }

  return {
    open,
    status: (sessionId) => call(`/${encodeURIComponent(sessionId)}`),
    forOrder,
  };
}
