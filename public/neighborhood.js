const directoryLabels = {
  'bilt-hq-local': 'within 1.5 miles of Bilt HQ',
  'bilt-hq': 'within 5 miles of Bilt HQ',
};
const directoryLifetime = 5 * 60_000;
const defaultMapRadii = { 'bilt-hq-local': 0.5, 'bilt-hq': 5 };

export function mountNeighborhood(view, onRadiusChange) {
  const merchantView = view === 'merchant';
  const panel = document.getElementById('neighborhood-template').content.firstElementChild.cloneNode(true);
  if (!merchantView) panel.querySelector('.map-heading').append(document.getElementById('map-location-template').content.cloneNode(true));
  document.getElementById(`${view}-neighborhood`).append(panel);
  const frame = panel.querySelector('iframe');
  const status = panel.querySelector('.map-status');
  let context;
  let directory;
  let request;
  let sent;
  let region = 'bilt-hq-local';
  let mapRadii = {};

  function send(force = false) {
    if (!context) return;
    const { data, radius, editable, live } = context;
    const merchant = data.merchantLocation;
    if (!merchant && !directory?.area) return;
    const message = {
      type: 'pulse:map',
      merchant: merchant ? { id: merchant.id, name: merchant.name, address: merchant.address, lat: merchant.lat, lng: merchant.lng, logo: merchant.logo } : null,
      region,
      area: directory?.area ?? null,
      loading: !directory && Boolean(request?.pending),
      listings: merchantView ? [] : directory?.merchants ?? [],
      customer: merchantView ? null : data.demoLocation ?? null,
      customers: merchantView ? (data.demoCustomers ?? []).map(({ lat, lng, distanceMiles }) => ({ lat, lng, distanceMiles })) : [],
      merchantView, simulated: merchantView && data.mode === 'demo', radius, editable, live,
    };
    const signature = JSON.stringify(message);
    if (force || signature !== sent) {
      sent = signature;
      frame.contentWindow?.postMessage(message, location.origin);
    }
  }

  function renderStatus() {
    if (merchantView) {
      const { data, radius } = context;
      const count = data.demoCustomers?.filter((customer) => customer.distanceMiles <= radius).length ?? 0;
      const next = !data.merchantLocation ? 'Merchant location is unavailable.'
        : data.mode === 'demo' ? `${count} simulated ${count === 1 ? 'customer' : 'customers'} within ${radius} mi.`
          : 'Customer locations are unavailable in staging.';
      if (status.textContent !== next) status.textContent = next;
      return;
    }
    const count = directory?.coverage?.liveListings ?? directory?.merchants.filter((merchant) => merchant.source === 'bilt_mcp').length ?? 0;
    const next = count ? `${count} Bilt merchant ${count === 1 ? 'listing' : 'listings'} ${directoryLabels[region]}.${directory.biltStatus === 'partial' ? ' Some searches did not finish.' : ''}`
      : directory?.biltStatus === 'connect_bilt' ? 'Connect Bilt in the customer view to show live merchant listings.'
        : directory?.biltStatus === 'disabled' ? 'Showing published merchant locations.'
          : directory?.biltStatus === 'no_matches' ? 'Showing published merchant locations. Bilt returned no mappable listings.'
            : directory ? 'Showing published merchant locations. Live Bilt listings are unavailable.'
            : request?.pending ? 'Loading nearby merchant listings…' : 'Nearby merchant listings are unavailable.';
    if (status.textContent !== next) status.textContent = next;
  }

  function refresh() {
    if (!context) return;
    const { data } = context;
    const account = data.memberConnected ? data.memberRevision ?? 'connected' : data.memberEnabled ? 'disconnected' : 'disabled';
    const key = `${region}:${account}`;
    if (request?.key !== key) {
      request?.controller.abort();
      request = null;
      directory = null;
    }
    if (document.hidden || request?.pending || request?.next > Date.now()) return;
    const active = { key, pending: true, next: 0, controller: new AbortController() };
    request = active;
    renderStatus();
    void (async () => {
      try {
        const response = await fetch(`/api/merchants/${region}`, { credentials: 'same-origin', signal: active.controller.signal });
        if (!response.ok) throw new Error('Merchant directory unavailable.');
        const result = await response.json();
        if (request !== active) return;
        directory = result;
        active.next = Date.now() + (result.biltStatus === 'unavailable' ? 30_000 : directoryLifetime);
      } catch {
        active.next = Date.now() + 30_000;
      } finally {
        if (request === active) {
          active.pending = false;
          renderStatus();
          send();
        }
      }
    })();
  }

  function showMap() {
    if (!context) return;
    if (merchantView) {
      renderStatus();
      frame.hidden = !context.data.merchantLocation;
      if (frame.hidden) return;
    }
    if (!frame.hasAttribute('src')) frame.src = '/maps/neighborhood/';
    if (!merchantView) refresh();
    send();
  }

  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin || event.source !== frame.contentWindow) return;
    if (event.data?.type === 'pulse:map-ready') send(true);
    if (event.data?.type === 'pulse:map-area' && !merchantView
      && context && Object.hasOwn(directoryLabels, event.data.region) && event.data.region !== region) {
      mapRadii[region] = context.radius;
      region = event.data.region;
      onRadiusChange(mapRadii[region] ?? defaultMapRadii[region]);
      showMap();
    }
    if (event.data?.type === 'pulse:map-radius' && context) {
      const radius = event.data.radius;
      if (merchantView && context.editable && [0.25, 0.5, 1].includes(radius)) onRadiusChange(radius);
      if (!merchantView && event.data.region === region && Number.isFinite(radius) &&
        radius >= 0.1 && radius <= (region === 'bilt-hq' ? 5 : 1.5)) {
        onRadiusChange(radius);
      }
    }
  });

  return (data, radius, { editable = false, live = false } = {}) => {
    if (!merchantView && context && context.data.demoResetVersion !== data.demoResetVersion) {
      region = 'bilt-hq-local';
      mapRadii = {};
    }
    if (!merchantView && radius > 1.5) region = 'bilt-hq';
    context = { data, radius, editable: merchantView && editable, live };
    showMap();
  };
}
