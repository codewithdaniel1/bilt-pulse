import { offerMatches, parseAsk } from './offer-search.mjs';

const $ = (id) => document.getElementById(id);
const write = (id, value) => { $(id).textContent = value; };
const show = (id, visible) => { $(id).hidden = !visible; };
const moneyFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (cents) => moneyFormat.format(cents / 100);
const pointFormat = new Intl.NumberFormat('en-US');
const wholeDollarFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const transactionDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });
const remaining = (expires) => Math.max(0, Math.ceil((expires - Date.now()) / 60_000));
const parameters = new URLSearchParams(location.search);
const view = parameters.get('view') === 'customer' ? 'customer' : 'merchant';
const labels = { live: 'Live offer', ended: 'Ended', expired: 'Expired', sold_out: 'Sold out' };

let current;
let busy = false;
let revision = 0;
let watch;
let generation = 0;
let lastFix;
let lastFixSent = 0;
let bootstrapped = false;
let editingOfferId = null;
let merchantOfferId;
let customerOfferId = '';
let deletingOfferId = null;
let resettingDemoVersion = null;
let memberOffers = null;
let points = { phase: 'idle' };
let pointsGeneration = 0;
let creditLimit = { phase: 'idle' };
let creditLimitGeneration = 0;
let renderedBenefits;
let renderedMerchant;
let autoVerified = false;
let stopRequested = false;
let transactionRequest = 0;
let feedbackTimeout;
let mapState;
let walkingMinutes = null;
const neighborhood = $('neighborhood-template').content.firstElementChild.cloneNode(true);
const neighborhoodFrame = neighborhood.querySelector('iframe');
$(`${view}-neighborhood`).append(neighborhood);

function sendMapState() {
  if (mapState && neighborhood.open) neighborhoodFrame.contentWindow?.postMessage(mapState, location.origin);
}

function renderMap(data, radius, editable = false) {
  const location = data.merchantLocation;
  neighborhood.hidden = !location;
  if (!location) return;
  const next = {
    type: 'pulse:map',
    merchant: { name: location.name, lat: location.lat, lng: location.lng },
    customer: view === 'customer' ? data.demoLocation ?? null : null,
    merchantView: view === 'merchant',
    radius,
    editable,
    live: view === 'merchant' ? data.merchantOffer?.status === 'live' : data.offer?.status === 'live',
  };
  if (JSON.stringify(mapState) === JSON.stringify(next)) return;
  mapState = next;
  walkingMinutes = null;
  sendMapState();
}

neighborhood.addEventListener('toggle', () => {
  if (!neighborhood.open) return;
  if (!neighborhoodFrame.hasAttribute('src')) neighborhoodFrame.src = '/maps/neighborhood/';
  else sendMapState();
});
window.addEventListener('message', (event) => {
  if (event.origin !== location.origin || event.source !== neighborhoodFrame.contentWindow) return;
  if (event.data?.type === 'pulse:map-ready') sendMapState();
  if (event.data?.type === 'pulse:map-radius' && view === 'merchant' && mapState?.editable) {
    const radius = String(event.data.radius);
    if (['0.25', '0.5', '1'].includes(radius)) {
      $('radius').value = radius;
      updateDraft();
    }
  }
  if (event.data?.type === 'pulse:walking-minutes' && view === 'customer' && mapState?.customer && current) {
    walkingMinutes = Number.isFinite(event.data.minutes) ? event.data.minutes : null;
    renderOfferSearch(current);
  }
});

function feedback(message, error = false) {
  clearTimeout(feedbackTimeout);
  write('feedback', message);
  $('feedback').dataset.error = error;
  $('feedback').classList.toggle('merchant-feedback', view === 'merchant');
  show('feedback', Boolean(message));
  if (view === 'merchant' && message && !error) {
    feedbackTimeout = setTimeout(() => feedback(''), 6500);
  }
}

async function api(path, body) {
  const options = body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  };
  const query = new URLSearchParams();
  if (parameters.has('merchant')) query.set('merchant', parameters.get('merchant'));
  if (view === 'customer' && customerOfferId) query.set('offer', customerOfferId);
  const response = await fetch('/api/' + path + (query.size ? '?' + query : ''), options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

function setPill(id, text, live) {
  write(id, text);
  $(id).classList.toggle('live', live);
}

function offerOptions(id, offers, selected, includeDraft = false) {
  const select = $(id);
  const options = offers.map((offer) => [
    offer.id, `${offer.name} · ${money(offer.price)}${includeDraft ? ` · ${labels[offer.status]}` : ''}`,
  ]);
  if (includeDraft) options.unshift(['', 'New offer']);
  const signature = JSON.stringify(options);
  if (select.dataset.options !== signature) {
    select.replaceChildren(...options.map(([value, label]) => new Option(label, value)));
    select.dataset.options = signature;
  }
  if (select.value !== selected) select.value = selected;
}

function renderNearbyCustomers(customers, radius) {
  show('nearby-customers', Array.isArray(customers));
  if (!customers) return;
  const nearby = customers.filter((customer) => customer.distanceMiles <= radius)
    .sort((a, b) => a.distanceMiles - b.distanceMiles);
  const count = String(nearby.length);
  if ($('nearby-customer-count').textContent !== count) write('nearby-customer-count', count);
  write('nearby-customer-radius', `Within ${radius} mi of the café`);
  show('nearby-customer-gps', nearby.length > 0);

  const rows = nearby.map(({ id, lat, lng, distanceMiles }) => [
    `Demo customer ${id}`, `${lat.toFixed(5)}, ${lng.toFixed(5)} · ${distanceMiles.toFixed(2)} mi`,
  ]);
  const list = $('nearby-customer-positions');
  const signature = JSON.stringify(rows);
  if (list.dataset.rows === signature) return;
  list.replaceChildren(...rows.map(([name, position]) => {
    const row = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = name;
    const detail = document.createElement('span');
    detail.textContent = position;
    row.append(label, detail);
    return row;
  }));
  list.dataset.rows = signature;
}

function updateDraft() {
  if (!current?.merchantAccess) return;
  const { merchantOffer } = current;
  const selectedItem = current.menu?.find((item) => item.sku === $('menu-item').value);
  const needsItem = current.menu?.length > 0 && !selectedItem;
  const product = selectedItem ?? current.product;
  $('discount').max = product.maxDiscount;
  $('quantity').max = product.inventory;
  if (editingOfferId && editingOfferId !== merchantOffer?.id) editingOfferId = null;
  const editing = Boolean(editingOfferId);
  const active = merchantOffer?.status === 'live';
  const existingPreview = merchantOffer && !editing;
  const draftDiscount = Number($('discount').value);
  const draftPrice = product.price - Math.round(product.price * draftDiscount / 100);
  const contribution = draftPrice - product.cost;
  const validMargin = contribution >= product.minimumContribution && draftPrice > 0;
  const locked = active && !editing;
  for (const button of $('discount-presets').querySelectorAll('button')) {
    const value = Number(button.dataset.discount);
    button.disabled = locked || value > product.maxDiscount;
    button.setAttribute('aria-pressed', String(value === draftDiscount));
  }
  show('discount-presets', product.maxDiscount >= 10 && !locked);
  const displayOffer = existingPreview ? merchantOffer : {
    name: product.name, original: product.price, price: draftPrice,
    radius: Number($('radius').value), minutes: Number($('minutes').value),
  };
  renderNearbyCustomers(current.demoCustomers, displayOffer.radius);
  renderMap(current, displayOffer.radius, !existingPreview);
  $('publish').querySelectorAll('input, select').forEach((field) => { field.disabled = locked; });
  $('contribution').parentElement.classList.toggle('invalid', !validMargin);
  write('contribution', money(contribution));
  write('preview-name', displayOffer.name);
  write('preview-price', money(displayOffer.price));
  write('preview-original', money(displayOffer.original));
  show('preview-original', displayOffer.price !== displayOffer.original);
  write('preview-time', existingPreview && active ? `${remaining(displayOffer.expires)} min left` : `${displayOffer.minutes} min`);
  write('preview-radius', `${displayOffer.radius} mi radius`);
  setPill('preview-status', existingPreview ? labels[merchantOffer.status] : 'Draft', Boolean(existingPreview && active));
  write('preview-title', existingPreview ? (active ? 'Current offer' : 'Last offer') : 'Offer preview');
  show('active-controls', active && !editing);
  if (active && !editing) write('remaining', `${merchantOffer.available} of ${merchantOffer.quantity} available`);
  show('offer-actions', Boolean(existingPreview));
  show('end-offer', active);
  show('cancel-edit', editing);
  write('publish-heading', editing ? 'Edit offer' : 'Launch an offer');
  write('publish-action', editing ? 'Relaunch offer' : 'Approve & launch');
  $('publish-button').disabled = locked || needsItem || !validMargin || busy;
  write('publish-note', locked
    ? 'Choose Edit offer to update the live launch.'
    : needsItem ? 'Choose a menu item to launch an offer.'
    : !validMargin ? `Minimum contribution is ${money(product.minimumContribution)} per item.`
      : editing ? 'Updated terms apply to new reservations.'
        : 'The offer goes to nearby customers who enabled discovery.');
}

function populateMenu(selected = $('menu-item').value) {
  const groups = new Map();
  const search = $('menu-search').value.trim().toLowerCase();
  for (const item of current.menu ?? []) {
    if (!`${item.name} ${item.category}`.toLowerCase().includes(search)) continue;
    if (!groups.has(item.category)) {
      const group = document.createElement('optgroup');
      group.label = item.category;
      groups.set(item.category, group);
    }
    groups.get(item.category).append(new Option(`${item.name} · ${money(item.price)}`, item.sku));
  }
  const select = $('menu-item');
  const empty = new Option('No matching items', '');
  select.replaceChildren(...(groups.size ? groups.values() : [empty]));
  if (Array.from(select.options).some((option) => option.value === selected)) select.value = selected;
}

function copyOfferToDraft(offer) {
  $('menu-search').value = '';
  populateMenu(offer.sku);
  $('trigger').value = offer.trigger;
  $('discount').value = offer.discount;
  $('quantity').value = offer.quantity;
  if (!Array.from($('minutes').options).some((option) => Number(option.value) === offer.minutes)) {
    $('minutes').add(new Option(`${offer.minutes} minutes`, String(offer.minutes)));
  }
  $('minutes').value = String(offer.minutes);
  $('radius').value = String(offer.radius);
}

function renderMerchant(data) {
  show('merchant-content', data.merchantAccess);
  show('access', !data.merchantAccess && data.merchantNeedsCode);
  if (!data.merchantAccess) return;
  const { product, merchantOffers } = data;
  if (merchantOfferId && !merchantOffers.some((offer) => offer.id === merchantOfferId)) merchantOfferId = undefined;
  const merchantOffer = merchantOfferId === '' ? null
    : merchantOffers.find((offer) => offer.id === merchantOfferId) ?? merchantOffers[0] ?? null;
  data.merchantOffer = merchantOffer;
  renderLiveOffers(merchantOffers, merchantOffer?.id);
  show('merchant-offer-picker', merchantOffers.length > 0);
  offerOptions('merchant-offer-select', merchantOffers, merchantOffer?.id ?? '', true);
  if (!bootstrapped) {
    populateMenu();
    show('menu-field', data.menu?.length > 0);
    $('discount').max = product.maxDiscount;
    $('discount').value = Math.min(25, product.maxDiscount);
    $('quantity').max = product.inventory;
    $('quantity').value = Math.min(8, product.inventory);
    bootstrapped = true;
  }
  write('stat-status', labels[merchantOffer?.status] ?? 'Ready to launch');
  write('stat-held', merchantOffer?.held ?? 0);
  const available = merchantOffer?.status === 'live' ? merchantOffer.available : '—';
  write('stat-available', available);
  write('stat-completed', merchantOffer?.completed ?? 0);
  write('stat-completed-label', data.mode === 'demo' ? 'Demo checkouts' : 'Verified test checkouts');
  show('preview-photo', Boolean(data.merchantLocation?.logo));
  show('merchant-location', Boolean(data.merchantLocation));
  if (data.merchantLocation) {
    const { lat, lng, mapUrl, gpsSource } = data.merchantLocation;
    write('merchant-coordinates', `Latitude ${lat} · Longitude ${lng}`);
    write('merchant-gps-source', `GPS source: ${gpsSource}`);
    $('merchant-map-link').href = mapUrl;
  }
  show('reconcile', data.pendingCheckouts > 0);
  renderMerchantAnalytics(data.merchantAnalytics, data.mode);
  updateDraft();
}

function renderLiveOffers(offers, selectedId) {
  const live = offers.filter((offer) => offer.status === 'live');
  show('live-offers-empty', live.length === 0);
  const list = $('live-offer-list');
  const signature = JSON.stringify([live.map((offer) => [offer, remaining(offer.expires)]), selectedId]);
  if (list.dataset.offers === signature) return;
  const focused = list.contains(document.activeElement) ? document.activeElement.dataset.offerId : null;
  list.replaceChildren(...live.map((offer) => {
    const row = document.createElement('li');
    const name = document.createElement('h3');
    name.textContent = offer.name;
    const terms = document.createElement('p');
    terms.textContent = `${money(offer.price)} · ${offer.discount}% off · ${remaining(offer.expires)} min left`;
    const reach = document.createElement('p');
    reach.textContent = `${offer.available} of ${offer.quantity} available · ${offer.radius} mi radius`;
    const manage = document.createElement('button');
    manage.type = 'button';
    manage.className = 'button button-light';
    manage.textContent = 'Manage';
    manage.dataset.offerId = offer.id;
    manage.setAttribute('aria-label', `Manage ${offer.name}`);
    manage.setAttribute('aria-pressed', String(offer.id === selectedId));
    row.append(name, terms, reach, manage);
    return row;
  }));
  list.dataset.offers = signature;
  if (focused) [...list.querySelectorAll('button')].find((button) => button.dataset.offerId === focused)?.focus();
}

function renderMerchantAnalytics(analytics, mode) {
  show('merchant-analytics', Boolean(analytics));
  if (!analytics) return;
  write('analytics-mode', mode === 'demo' ? 'Local demo totals' : 'Bilt staging totals');
  write('analytics-live', analytics.liveOffers);
  write('analytics-reserved', analytics.reserved);
  write('analytics-completed', analytics.completed);
  write('analytics-sales-label', mode === 'demo' ? 'Simulated sales' : 'Verified test sales');
  write('analytics-sales', money(analytics.sales));
  show('analytics-empty', analytics.items.length === 0);
  const list = $('analytics-items');
  const signature = JSON.stringify(analytics.items);
  if (list.dataset.items === signature) return;
  list.dataset.items = signature;
  list.replaceChildren(...analytics.items.map((item) => {
    const row = document.createElement('li');
    const name = document.createElement('strong');
    name.textContent = item.name;
    const total = document.createElement('span');
    total.textContent = `${item.orders} ${item.orders === 1 ? 'checkout' : 'checkouts'} · ${money(item.sales)}`;
    row.append(name, total);
    return row;
  }));
}

function fillBenefits(list, benefits, merchant) {
  const entries = benefits.map((benefit) => {
    const item = document.createElement('li');
    const title = document.createElement('strong');
    title.textContent = benefit.title;
    item.append(title);
    if (benefit.mentionsMerchant) {
      const match = document.createElement('span');
      match.className = 'benefit-merchant';
      match.textContent = `Mentions ${merchant}`;
      item.append(match);
    }
    if (benefit.description) {
      const description = document.createElement('p');
      description.textContent = benefit.description;
      item.append(description);
    }
    if (benefit.url) {
      const link = document.createElement('a');
      link.href = benefit.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'View on Bilt ↗';
      item.append(link);
    }
    return item;
  });
  list.replaceChildren(...entries);
}

function renderBenefits(merchant = '') {
  show('member-results', memberOffers !== null);
  if (renderedBenefits === memberOffers && renderedMerchant === merchant) return;
  renderedBenefits = memberOffers;
  renderedMerchant = merchant;
  const name = merchant.trim().toLowerCase();
  const cards = (memberOffers ?? []).map((card) => ({
    ...card,
    mentionsMerchant: name.length >= 4 && `${card.title} ${card.description}`.toLowerCase().includes(name),
  }));
  const dining = cards.filter((card) => card.dining || card.mentionsMerchant);
  dining.sort((a, b) => Number(b.mentionsMerchant) - Number(a.mentionsMerchant));
  const other = cards.filter((card) => !card.dining && !card.mentionsMerchant);
  write('member-summary', dining.length
    ? 'These dining benefits came from your Bilt account. Review Bilt’s terms before using them with a Pulse offer.'
    : 'Bilt returned no dining benefits for this view.');
  fillBenefits($('dining-benefits'), dining, merchant);
  fillBenefits($('member-offers'), other, merchant);
  show('other-benefits', other.length > 0);
}

function renderPoints() {
  show('member-points', Boolean(current?.memberEnabled && current.memberConnected));
  const ready = points.phase === 'ready';
  const loading = points.phase === 'loading';
  const balance = ready ? pointFormat.format(points.balance) : '';
  const status = loading ? 'Loading balance…' : points.phase === 'error' ? points.message : '';
  show('points-balance', ready);
  if ($('points-balance').textContent !== balance) write('points-balance', balance);
  if ($('points-status').textContent !== status) write('points-status', status);
  $('refresh-points').disabled = loading;
}

async function loadPoints() {
  if (!current?.memberConnected || points.phase === 'loading') return;
  const generation = ++pointsGeneration;
  points = { phase: 'loading' };
  renderPoints();
  try {
    const data = await api('member/points', {});
    if (generation !== pointsGeneration) return;
    if (!Number.isSafeInteger(data.pointsBalance)) throw new Error('Bilt returned an unreadable balance.');
    points = { phase: 'ready', balance: data.pointsBalance };
  } catch (error) {
    if (generation !== pointsGeneration) return;
    points = { phase: 'error', message: error.message || 'Points are temporarily unavailable.' };
  }
  renderPoints();
}

function renderCreditLimit() {
  show('member-card-limit', Boolean(current?.memberEnabled && current.memberConnected));
  const visible = creditLimit.phase === 'ready';
  const loading = creditLimit.phase === 'loading';
  const amount = visible ? wholeDollarFormat.format(Math.trunc(creditLimit.cents / 100)) : '';
  const status = loading ? 'Loading credit limit…' : creditLimit.phase === 'error' ? creditLimit.message : '';
  show('credit-limit', visible);
  if ($('credit-limit').textContent !== amount) write('credit-limit', amount);
  if ($('card-status').textContent !== status) write('card-status', status);
}

function renderTransactions(rows, mode) {
  const label = mode === 'staging' ? 'Bilt staging verified' : 'Demo checkout';
  const items = rows.map((transaction) => {
    const row = document.createElement('li');
    const description = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = transaction.item;
    const detail = document.createElement('p');
    detail.textContent = transaction.merchant;
    if (transaction.completedAt !== null) {
      const time = document.createElement('time');
      time.dateTime = new Date(transaction.completedAt).toISOString();
      time.textContent = transactionDate.format(transaction.completedAt);
      detail.append(' · ', time);
    }
    description.append(name, detail);

    const total = document.createElement('div');
    total.className = 'transaction-total';
    const amount = document.createElement('strong');
    amount.textContent = money(transaction.amount);
    const status = document.createElement('span');
    status.className = 'pill';
    status.textContent = label;
    total.append(amount, status);
    row.append(description, total);
    return row;
  });
  $('transaction-list').replaceChildren(...items);
  show('transaction-error', false);
  show('transactions', rows.length > 0);
  show('view-transactions', rows.length > 0 && current?.claim?.status === 'completed');
}

async function loadTransactions() {
  const request = ++transactionRequest;
  try {
    const data = await api('customer/transactions');
    if (request === transactionRequest) renderTransactions(data.transactions, current.mode);
  } catch {
    if (request !== transactionRequest) return;
    show('transactions', true);
    show('transaction-error', true);
  }
}

function clearCreditLimit() {
  creditLimitGeneration++;
  creditLimit = { phase: 'idle' };
}

async function loadCreditLimit() {
  if (!current?.memberConnected || creditLimit.phase !== 'idle') return;
  const generation = ++creditLimitGeneration;
  creditLimit = { phase: 'loading' };
  renderCreditLimit();
  try {
    const data = await api('member/card-limit', {});
    if (generation !== creditLimitGeneration) return;
    if (!Number.isSafeInteger(data.creditLimitCents) || data.creditLimitCents < 0) {
      throw new Error('Bilt returned an unreadable credit limit.');
    }
    creditLimit = { phase: 'ready', cents: data.creditLimitCents };
  } catch (error) {
    if (generation !== creditLimitGeneration) return;
    creditLimit = { phase: 'error', message: error.message || 'The credit limit is temporarily unavailable.' };
  }
  renderCreditLimit();
}

function renderOfferSearch(data) {
  const offers = data.customerOffers ?? [];
  const visible = offers.length > 0 && (!data.claim || data.claim.status === 'completed');
  show('customer-offer-picker', visible);
  if (!visible) return;
  const ask = parseAsk($('offer-search').value);
  const minimum = Number($('offer-discount').value);
  const merchant = data.product.merchant.toLowerCase();
  const matchingBenefits = memberOffers?.some((card) => `${card.title} ${card.description}`.toLowerCase().includes(merchant));
  show('offer-benefit-filter', memberOffers !== null);
  const requireBenefit = memberOffers !== null && $('offer-benefit-only').checked;
  const sort = {
    ending: (a, b) => a.expires - b.expires,
    price: (a, b) => a.price - b.price,
    discount: (a, b) => b.discount - a.discount,
  }[$('offer-sort').value];
  const estimate = walkingMinutes ?? (data.distance === null ? null : Math.max(1, Math.ceil(data.distance / 65)));
  const matches = offers.filter((offer) => offer.discount >= minimum && (!requireBenefit || matchingBenefits)
    && offerMatches(offer, ask, estimate)).sort(sort);
  const message = matches.length ? `${matches.length} ${matches.length === 1 ? 'offer' : 'offers'}` : 'No offers match these filters.';
  if ($('offer-search-status').textContent !== message) write('offer-search-status', message);
  const list = $('customer-offer-results');
  const signature = JSON.stringify([matches.map((offer) => [offer, remaining(offer.expires)]), data.offer?.id]);
  if (list.dataset.offers === signature) return;
  const focused = list.contains(document.activeElement) ? document.activeElement.dataset.offerId : null;
  list.replaceChildren(...matches.map((offer) => {
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.offerId = offer.id;
    button.setAttribute('aria-pressed', String(offer.id === data.offer?.id));
    const title = document.createElement('strong');
    title.textContent = offer.name;
    const terms = document.createElement('span');
    terms.textContent = `${money(offer.price)} · ${offer.discount}% off · ${remaining(offer.expires)} min left`;
    button.append(title, terms);
    row.append(button);
    return row;
  }));
  list.dataset.offers = signature;
  if (focused) [...list.querySelectorAll('button')].find((button) => button.dataset.offerId === focused)?.focus();
}

function renderCustomer(data) {
  const { discovery, offer, claim, distance, mode, memberEnabled, memberConnected, memberChecked } = data;
  renderMap(data, discovery?.radius ?? Number($('discovery-radius').value));
  renderOfferSearch(data);
  $('claim').disabled = false;
  if (discovery && !$('discovery-radius').matches(':focus')) $('discovery-radius').value = discovery.radius;
  const discoveryLabel = { gps: 'Location on', hq: 'Bilt HQ · Simulated', nearby: 'Simulated nearby', far: 'Simulated outside radius' }[discovery?.source];
  setPill('discovery-status', discoveryLabel ?? 'Off', Boolean(discovery));
  write('use-location', discovery?.source === 'gps' ? 'Refresh location' : 'Use my location');
  show('stop-location', Boolean(discovery));
  show('demo-tools', mode === 'demo');
  show('member-panel', memberEnabled);
  write('member-instructions', offer
    ? `Check your Bilt dining benefits before reserving at ${offer.merchant}.`
    : 'Use your Bilt account to see dining benefits alongside nearby Pulse offers.');
  show('connect-bilt', !memberConnected);
  show('check-bilt', memberConnected);
  show('disconnect-bilt', memberConnected);
  show('lookup-bilt-restaurant', memberConnected && Boolean(data.merchantLocation));
  write('check-bilt', memberOffers !== null && memberConnected ? 'Refresh my benefits' : 'Find my Bilt benefits');
  setPill('member-status', memberOffers !== null && memberConnected ? 'Live results' : memberConnected ? 'Connected' : 'Disconnected', memberConnected);
  if (!memberConnected) memberOffers = null;
  renderBenefits(offer?.merchant);
  renderPoints();
  renderCreditLimit();
  if (memberEnabled && memberConnected && points.phase === 'idle') void loadPoints();
  if (memberEnabled && memberConnected && creditLimit.phase === 'idle') void loadCreditLimit();

  show('empty', !offer);
  show('customer-offer', Boolean(offer));
  if (!offer) {
    write('empty-title', discovery ? 'No offers in range' : 'Discover offers nearby');
    write('empty-detail', discovery ? 'New offers will appear here when a nearby business launches one.'
      : 'Enable discovery to see active offers within your chosen distance.');
    return;
  }
  show('customer-photo', Boolean(data.merchantLocation?.logo));
  write('customer-merchant', offer.merchant);
  write('customer-item', offer.name);
  write('customer-price', money(offer.price));
  write('customer-original', money(offer.original));
  show('customer-original', offer.price !== offer.original);
  setPill('customer-offer-status', labels[offer.status], offer.status === 'live');
  show('customer-distance-row', distance !== null);
  if (distance !== null) write('customer-distance', `${(distance / 1609.344).toFixed(2)} mi away`);
  write('customer-time', offer.status === 'live' ? `${remaining(offer.expires)} min left` : labels[offer.status]);
  show('claim', !claim);
  show('offer-benefits', memberEnabled && !claim);
  show('checkout-box', Boolean(claim));
  if (!claim) return;

  const done = claim.status === 'completed';
  const pending = claim.status === 'checkout';
  write('reservation-title', done ? (mode === 'demo' ? 'Demo checkout complete' : 'Bilt test checkout verified')
    : pending ? 'Checkout pending' : 'Offer reserved');
  const hold = `Reserved for ${remaining(claim.expires)} more min.`;
  let info;
  if (done) info = mode === 'demo' ? 'The merchant dashboard shows your simulated order. No card was used.'
    : 'Bilt staging confirmed the test order. The merchant dashboard has been updated.';
  else if (pending) info = claim.ready ? 'Complete hosted checkout, then check its status here.' : 'Reopen checkout to recover the session for this reservation.';
  else if (mode === 'demo') info = `${hold} Demo checkout uses dummy data. No card entry is needed.`;
  else if (!memberChecked) info = `${hold} Connect Bilt and check member offers to continue.`;
  else info = `${hold} Continue to Bilt’s hosted guest checkout in staging.`;
  write('reservation-detail', info);
  show('demo-checkout', mode === 'demo' && !done);
  show('buy-again', mode === 'demo' && done && data.customerOffers.some((item) => item.id === offer.id));
  show('staging-test-instructions', mode === 'staging' && !done && memberChecked);
  show('live-checkout', mode === 'staging' && !done && memberChecked);
  show('refresh-checkout', mode === 'staging' && pending);
  show('view-transactions', done && !$('transactions').hidden);
}

function workspaceUrl(page, merchantId) {
  const query = new URLSearchParams({ view: page });
  if (merchantId) query.set('merchant', merchantId);
  return '/?' + query;
}

function renderWorkspace(data) {
  const customer = view === 'customer';
  const merchant = data.product.merchant;
  const label = customer ? 'Customer' : merchant;
  write('workspace-name', label);
  $('workspace-switcher').querySelector('summary').setAttribute('aria-label', `Switch workspace. Current workspace: ${label}`);
  write('workspace-initial', customer ? 'C' : merchant[0]);
  write('workspace-detail', customer ? `Viewing ${merchant} offers`
    : data.mode === 'staging' ? 'Staging workspace'
      : data.memberEnabled ? 'Test checkout demo' : 'Local demo workspace');
  const logo = data.merchantLocation?.logo;
  if (logo) {
    document.querySelectorAll('[data-merchant-logo]').forEach((image) => {
      if (image.getAttribute('src') !== logo) image.src = logo;
    });
  }
  show('workspace-logo', !customer && Boolean(logo));
  const navLogo = document.querySelector('.nav-merchant-logo img');
  navLogo.hidden = !logo;
  show('nav-merchant-initial', !logo);
  write('nav-merchant-initial', merchant[0]);
  const merchantId = data.merchants?.length > 1 ? data.merchantId : null;
  const customerUrl = workspaceUrl('customer', merchantId);
  document.querySelector('[data-view="merchant"]').href = workspaceUrl('merchant', merchantId);
  document.querySelector('[data-view="customer"]').href = customerUrl;
  document.querySelector('.preview-link').href = customerUrl;
  write('customer-subtitle', `Limited-time offers from ${merchant}.`);
  show('workspace-switcher', true);
  const options = $('workspace-options');
  if (options.childElementCount) return;
  for (const { id, name } of data.merchants) {
    const link = document.createElement('a');
    link.href = workspaceUrl('merchant', data.merchants.length > 1 ? id : null);
    link.textContent = name;
    if (!customer && id === data.merchantId) link.setAttribute('aria-current', 'page');
    options.append(link);
  }
  const link = document.createElement('a');
  link.href = customerUrl;
  link.textContent = 'Customer';
  if (customer) link.setAttribute('aria-current', 'page');
  options.append(link);
}

function render(data, announce = false) {
  const resetChanged = current && data.mode === 'demo' && current.demoResetVersion !== data.demoResetVersion;
  const workspaceChanged = resetChanged || current?.sessionExpiresAt !== data.sessionExpiresAt || current?.mode !== data.mode;
  const previousClaim = current?.claim;
  const previousOffer = current?.offer?.id;
  if (current?.memberRevision !== data.memberRevision) {
    pointsGeneration++;
    points = { phase: 'idle' };
    memberOffers = null;
    clearCreditLimit();
  }
  current = data;
  const environment = data.mode === 'staging' ? 'Bilt staging · Test only'
    : data.memberEnabled ? 'Live Member MCP' : 'Local demo';
  $('environment').lastChild.nodeValue = ` ${environment}`;
  renderWorkspace(data);
  document.querySelectorAll('[data-merchant]').forEach((element) => { element.textContent = data.product.merchant; });
  document.querySelectorAll('[data-merchant-address]').forEach((element) => { element.textContent = data.merchantLocation?.address ?? ''; });
  show(view, true);
  show('reset-demo', view === 'merchant' && data.mode === 'demo' && data.merchantAccess);
  if (view === 'merchant') {
    if (resetChanged) {
      $('publish').reset();
      editingOfferId = null;
      merchantOfferId = undefined;
      bootstrapped = false;
    }
    renderMerchant(data);
  }
  else {
    renderCustomer(data);
    if (workspaceChanged) renderTransactions([], data.mode);
    const claimChanged = data.claim?.status !== previousClaim?.status || data.claim?.id !== previousClaim?.id;
    if (workspaceChanged || claimChanged) void loadTransactions();
    if (announce && data.offer && data.offer.id !== previousOffer && !data.claim) feedback('A nearby offer is now available.');
  }
}

async function action(path, body, message = '', button) {
  if (busy) return;
  busy = true;
  revision++;
  if (button) button.disabled = true;
  try {
    const data = await api(path, body);
    if (path === 'merchant/publish' || path === 'merchant/relaunch' || path === 'merchant/delete') {
      merchantOfferId = undefined;
    }
    if (Array.isArray(data.memberOffers)) memberOffers = data.memberOffers;
    if (path === 'member/disconnect') memberOffers = null;
    render(data);
    if (message) feedback(message);
    if (data.redirect) location.assign(data.redirect);
    if (path === 'checkout/open' && !data.redirect && data.claim?.status === 'checkout') {
      feedback('This checkout is already open. Finish it or check its status.');
    }
    if (path === 'checkout/status' && data.checkoutStatus === 'completed' && data.claim?.status !== 'completed') {
      feedback('Bilt test checkout verified. See Transactions.');
    }
    return data;
  } catch (error) {
    feedback(error.message || 'Could not reach Bilt Pulse.', true);
  } finally {
    busy = false;
    if (button) button.disabled = false;
    updateDraft();
    if (stopRequested) {
      stopRequested = false;
      void action('discovery/stop', {}, 'Discovery is off.', $('stop-location'));
    }
  }
}

async function poll() {
  if (busy || document.hidden) return;
  const requestRevision = revision;
  try {
    const data = await api('state');
    if (busy || revision !== requestRevision) return;
    if (!current && parameters.get('bilt') === 'connected' && data.memberConnected) feedback('Your Bilt account is connected.');
    render(data, Boolean(current));
    if (view === 'merchant' && !data.merchantAccess && !data.merchantNeedsCode) await action('merchant/access', {});
    if (view === 'customer' && data.mode === 'demo' && !data.discovery && !data.demoDiscoveryOff) {
      await action('discovery', { source: 'hq', radius: Number($('discovery-radius').value), initialize: true });
    }
    if (view === 'customer' && parameters.get('checkout') === 'return' && !autoVerified && data.claim?.ready && data.claim?.status === 'checkout') {
      autoVerified = true;
      await action('checkout/status', { id: data.claim.id });
    }
  } catch (error) {
    if (!current) feedback('Could not connect to Bilt Pulse. Try refreshing this page.', true);
  }
}

function stopWatching() {
  generation++;
  if (watch !== undefined) navigator.geolocation.clearWatch(watch);
  watch = undefined;
  lastFix = undefined;
  lastFixSent = 0;
}

function sendFix(position) {
  const { latitude, longitude, accuracy } = position.coords;
  return action('discovery', {
    radius: Number($('discovery-radius').value), source: 'gps',
    lat: latitude, lng: longitude, accuracy, timestamp: position.timestamp,
  });
}

function startWatching() {
  if (!navigator.geolocation) return feedback('This browser cannot provide location.', true);
  stopWatching();
  write('use-location', 'Finding location…');
  const run = generation;
  watch = navigator.geolocation.watchPosition(async (position) => {
    if (run !== generation || document.hidden) return;
    lastFix = position;
    if (Date.now() - lastFixSent < 15_000 || busy) return;
    lastFixSent = Date.now();
    await sendFix(position);
    if (run === generation && current?.discovery?.source !== 'gps') write('use-location', 'Try location again');
  }, () => {
    if (run !== generation) return;
    stopWatching();
    write('use-location', 'Use my location');
    feedback('Location is unavailable. Check your browser permissions or use a simulated location in demo mode.', true);
  }, { enableHighAccuracy: true, maximumAge: 15_000, timeout: 10_000 });
}

function selectedFixture(source) {
  stopWatching();
  return action('discovery', { source, radius: Number($('discovery-radius').value) });
}

document.querySelectorAll('[data-view]').forEach((item) => {
  if (item.dataset.view === view) item.setAttribute('aria-current', 'page');
});
if (view === 'customer') write('breadcrumb', 'Customer discovery');

$('access').addEventListener('submit', (event) => {
  event.preventDefault();
  action('merchant/access', { code: $('merchant-code').value }, '', event.submitter)
    .then((result) => { if (result) $('merchant-code').value = ''; });
});
$('publish').addEventListener('input', updateDraft);
$('discount-presets').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-discount]');
  if (!button) return;
  $('discount').value = button.dataset.discount;
  updateDraft();
});
$('merchant-offer-select').addEventListener('change', () => {
  merchantOfferId = $('merchant-offer-select').value;
  editingOfferId = null;
  renderMerchant(current);
});
$('live-offer-list').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-offer-id]');
  if (!button) return;
  merchantOfferId = button.dataset.offerId;
  editingOfferId = null;
  renderMerchant(current);
});
$('new-offer').addEventListener('click', () => {
  merchantOfferId = '';
  editingOfferId = null;
  renderMerchant(current);
  ($(current.menu?.length ? 'menu-search' : 'trigger')).focus();
});
$('menu-search').addEventListener('input', () => populateMenu());
$('publish').addEventListener('submit', (event) => {
  event.preventDefault();
  const id = editingOfferId;
  action(id ? 'merchant/relaunch' : 'merchant/publish', {
    ...(id ? { id } : {}),
    ...($('menu-item').value ? { sku: $('menu-item').value } : {}),
    trigger: $('trigger').value, discount: Number($('discount').value), quantity: Number($('quantity').value),
    minutes: Number($('minutes').value), radius: Number($('radius').value),
  }, id ? 'Offer relaunched successfully.' : 'Offer launched successfully.', event.submitter);
});
$('edit-offer').addEventListener('click', () => {
  const offer = current?.merchantOffer;
  if (!offer || busy) return;
  merchantOfferId = offer.id;
  editingOfferId = offer.id;
  copyOfferToDraft(offer);
  updateDraft();
  $('trigger').focus();
});
$('cancel-edit').addEventListener('click', () => {
  const offer = current?.merchantOffer;
  if (offer) copyOfferToDraft(offer);
  editingOfferId = null;
  updateDraft();
  $('edit-offer').focus();
});
$('delete-offer').addEventListener('click', () => {
  if (!current?.merchantOffer || busy) return;
  deletingOfferId = current.merchantOffer.id;
  $('delete-dialog').returnValue = '';
  $('delete-dialog').showModal();
});
$('delete-dialog').addEventListener('close', () => {
  const id = deletingOfferId;
  deletingOfferId = null;
  if (id && $('delete-dialog').returnValue === 'delete') {
    action('merchant/delete', { id }, 'Offer deleted successfully.', $('delete-offer'));
  }
});
$('reset-demo').addEventListener('click', () => {
  if (current?.mode !== 'demo' || !current.merchantAccess || busy) return;
  resettingDemoVersion = current.demoResetVersion;
  $('reset-demo-dialog').returnValue = '';
  $('reset-demo-dialog').showModal();
});
$('reset-demo-dialog').addEventListener('close', () => {
  const resetVersion = resettingDemoVersion;
  resettingDemoVersion = null;
  if (resetVersion !== null && $('reset-demo-dialog').returnValue === 'reset') {
    action('merchant/reset-demo', { resetVersion }, 'Demo reset successfully.', $('reset-demo'));
  }
});
$('end-offer').addEventListener('click', (event) => action('merchant/end', { id: current.merchantOffer.id }, 'The offer has ended.', event.currentTarget));
$('reconcile').addEventListener('click', async (event) => {
  const result = await action('merchant/reconcile', {}, '', event.currentTarget);
  if (result) feedback(result.pendingCheckouts ? `${result.pendingCheckouts} checkout(s) still pending.` : 'All checkout statuses are up to date.');
});
$('use-location').addEventListener('click', startWatching);
$('stop-location').addEventListener('click', (event) => {
  stopWatching();
  if (busy) {
    stopRequested = true;
    event.currentTarget.disabled = true;
    return;
  }
  action('discovery/stop', {}, 'Discovery is off.', event.currentTarget);
});
$('discovery-radius').addEventListener('change', () => {
  if (current?.discovery?.source === 'gps') {
    if (lastFix) sendFix(lastFix);
    else startWatching();
  } else if (current?.discovery?.source) selectedFixture(current.discovery.source);
});
document.querySelectorAll('[data-location]').forEach((button) => {
  button.addEventListener('click', () => selectedFixture(button.dataset.location));
});
for (const id of ['offer-search', 'offer-discount', 'offer-sort', 'offer-benefit-only']) {
  $(id).addEventListener('input', () => renderOfferSearch(current));
}
$('customer-offer-results').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-offer-id]');
  if (!button) return;
  customerOfferId = button.dataset.offerId;
  revision++;
  $('claim').disabled = true;
  void poll();
});
$('claim').addEventListener('click', (event) => {
  customerOfferId = current.offer.id;
  action('claims', { id: customerOfferId }, 'Your offer is reserved.', event.currentTarget);
});
$('demo-checkout').addEventListener('click', (event) => action('claims/demo-complete', { id: current.claim.id }, 'Demo checkout complete.', event.currentTarget));
$('buy-again').addEventListener('click', (event) => {
  customerOfferId = current.offer.id;
  action('claims', { id: customerOfferId, afterClaimId: current.claim.id }, 'Your offer is reserved again.', event.currentTarget);
});
$('connect-bilt').addEventListener('click', (event) => action('member/connect', {}, '', event.currentTarget));
$('check-bilt').addEventListener('click', (event) => action('member/offers', {}, '', event.currentTarget));
$('lookup-bilt-restaurant').addEventListener('click', async (event) => {
  const result = await action('member/restaurant', {}, '', event.currentTarget);
  if (!result) return;
  const restaurant = result.biltRestaurant;
  const name = result.product.merchant;
  feedback(restaurant?.coordinates ? `Bilt verified ${name} and supplied its GPS pin.`
    : restaurant ? `Bilt verified the ${name} listing. Pulse is using the published GPS pin.`
      : `Bilt returned no matching listing for ${name}. Pulse is using the published location.`);
});
$('refresh-points').addEventListener('click', loadPoints);
$('retry-transactions').addEventListener('click', loadTransactions);
$('disconnect-bilt').addEventListener('click', (event) => action('member/disconnect', {}, 'Your Bilt account was disconnected from this browser session.', event.currentTarget));
$('live-checkout').addEventListener('click', (event) => action('checkout/open', { id: current.claim.id }, '', event.currentTarget));
$('refresh-checkout').addEventListener('click', async (event) => {
  const result = await action('checkout/status', { id: current.claim.id }, '', event.currentTarget);
  if (result?.checkoutStatus === 'released') feedback('The checkout was closed and its reservation released.');
  else if (result?.checkoutStatus === 'checkout') feedback('Bilt still shows this checkout as pending.');
});

if (parameters.get('bilt') === 'error') feedback('Bilt sign-in did not complete. Try connecting again.', true);
poll();
setInterval(poll, 1800);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) poll();
});
