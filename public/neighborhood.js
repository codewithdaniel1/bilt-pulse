const directoryUrl = '/api/merchants/chelsea-market';
const directoryLifetime = 5 * 60_000;

export function mountNeighborhood(view, onRadiusChange) {
  const merchantView = view === 'merchant';
  const panel = document.getElementById('neighborhood-template').content.firstElementChild.cloneNode(true);
  document.getElementById(`${view}-neighborhood`).append(panel);
  const frame = panel.querySelector('iframe');
  const status = panel.querySelector('.map-status');
  let context;
  let directory;
  let request;
  let sent;

  function send(force = false) {
    if (!context || !panel.open) return;
    const { data, radius, editable, live } = context;
    const merchant = data.merchantLocation;
    if (!merchant && !directory?.area) return;
    const message = {
      type: 'pulse:map',
      merchant: merchant ? { id: merchant.id, name: merchant.name, address: merchant.address, lat: merchant.lat, lng: merchant.lng, logo: merchant.logo } : null,
      area: directory?.area ?? null,
      listings: merchantView ? [] : directory?.merchants ?? [],
      customer: merchantView ? null : data.demoLocation ?? null,
      customers: merchantView ? (data.demoCustomers ?? []).map(({ lat, lng, distanceMiles }) => ({ lat, lng, distanceMiles })) : [],
      merchantView, radius, editable, live,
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
    const count = directory?.merchants.filter((merchant) => merchant.source === 'bilt_mcp').length ?? 0;
    const next = count ? `${count} Bilt merchant ${count === 1 ? 'listing' : 'listings'} near Chelsea Market.`
      : directory?.biltStatus === 'connect_bilt' ? 'Connect Bilt in the customer view to show live merchant listings.'
        : directory?.biltStatus === 'disabled' ? 'Showing published merchant locations.'
          : directory ? 'Showing published merchant locations. Live Bilt listings are unavailable.'
            : request?.pending ? 'Loading nearby merchant listings…' : 'Nearby merchant listings are unavailable.';
    if (status.textContent !== next) status.textContent = next;
  }

  function refresh() {
    if (!context || !panel.open || document.hidden) return;
    const { data } = context;
    const key = data.memberConnected ? data.memberRevision ?? 'connected' : data.memberEnabled ? 'disconnected' : 'disabled';
    if (request?.key === key && (request.pending || request.next > Date.now())) return;
    if (request?.key !== key) directory = null;
    const active = { key, pending: true, next: 0 };
    request = active;
    renderStatus();
    void (async () => {
      try {
        const response = await fetch(directoryUrl, { credentials: 'same-origin' });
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
    if (!context || !panel.open) return;
    if (merchantView) {
      renderStatus();
      frame.hidden = !context.data.merchantLocation;
      if (frame.hidden) return;
    }
    if (!frame.hasAttribute('src')) frame.src = '/maps/neighborhood/';
    if (!merchantView) refresh();
    send();
  }

  panel.addEventListener('toggle', showMap);
  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin || event.source !== frame.contentWindow) return;
    if (event.data?.type === 'pulse:map-ready') send(true);
    if (event.data?.type === 'pulse:map-radius' && context?.editable) {
      const radius = event.data.radius;
      if ([0.25, 0.5, 1].includes(radius)) onRadiusChange(radius);
    }
  });

  return (data, radius, { editable = false, live = false } = {}) => {
    context = { data, radius, editable: merchantView && editable, live };
    showMap();
  };
}
