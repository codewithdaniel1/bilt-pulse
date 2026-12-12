const titleFields = ['title', 'name', 'heading', 'headline', 'offer_name', 'display_name', 'label'];
const bodyFields = ['description', 'summary', 'details', 'text', 'subtitle', 'body'];
const linkFields = ['url', 'link', 'href', 'offer_url', 'cta_url', 'terms_url'];
const diningPattern = /\b(?:dining|restaurants?|coffee shops?|caf[eé]s?|food and beverage|takeout)\b/iu;

const normalizeKey = (key) => key.replace(/[^a-z0-9]/gi, '').toLowerCase();
const limitText = (text, limit) => text.trim().slice(0, limit);

function readField(object, keys) {
  const fields = Object.entries(object).filter(([, value]) => typeof value === 'string' && value.trim());
  for (const key of keys) {
    const field = fields.find(([name]) => normalizeKey(name) === normalizeKey(key));
    if (field) return field[1];
  }
  return '';
}

function biltLink(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    const allowed = /(^|\.)(bilt\.com|biltrewards\.com)$/i.test(url.hostname);
    return url.protocol === 'https:' && allowed && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function sectionName(key) {
  return key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
}

export function summarizeMemberOffers(payload) {
  const cards = [];
  const seen = new Set();

  function add(title, description, section, url) {
    if (cards.length >= 40) return;
    const card = {
      title: limitText(title || section || 'Bilt member offers', 105),
      description: limitText(description, 1250),
      dining: diningPattern.test([title, description, section].join(' ')),
      url: biltLink(url),
    };
    const key = JSON.stringify([card.title, card.description, card.url]);
    if (seen.has(key) || (!card.description && !card.url && !title)) return;
    seen.add(key);
    cards.push(card);
  }

  function addText(value, section) {
    // Some MCP servers return text blocks rather than structuredContent.
    // Split Markdown headings while retaining the provider's original terms.
    const groups = value.trim().split(/\n(?=\s*(?:#{1,6}\s+|\*\*[^*\n]+\*\*:?\s*(?:\n|$)))/);
    for (const group of groups) {
      const [first, ...rest] = group.trim().split('\n');
      const heading = first.match(/^#{1,6}\s+(.+)$/) ?? first.match(/^\*\*([^*]+)\*\*:?$/);
      if (heading) add(heading[1], rest.join('\n'), section);
      else if (group.trim()) add('', group, section);
    }
  }

  function visit(value, section = '', depth = 0) {
    if (!value || depth > 7 || cards.length >= 40) return;
    if (typeof value === 'string') {
      addText(value, section);
    } else if (Array.isArray(value)) {
      for (const entry of value) visit(entry, section, depth + 1);
    } else if (typeof value === 'object') {
      const category = readField(value, ['category', 'section', 'topic']);
      const title = readField(value, titleFields);
      const description = [...new Set([readField(value, bodyFields), readField(value, ['terms'])])]
        .filter(Boolean).join('\n\n');
      const link = readField(value, linkFields);
      const context = [section, category].filter(Boolean).join(' ');
      const fields = Object.entries(value);
      const containsItems = fields.some(([, child]) => child && typeof child === 'object');
      if (description || link || (title && !containsItems)) add(title, description, context, link);
      for (const [key, child] of fields) {
        const nestedSection = [context, title, sectionName(key)].filter(Boolean).join(' ');
        if (child && typeof child === 'object') visit(child, nestedSection, depth + 1);
        else if (typeof child === 'string' && /offers?|benefits?|perks?|dining|rent.?day/i.test(key) && child !== title) {
          visit(child, nestedSection, depth + 1);
        }
      }
    }
  }

  visit(payload);
  return cards.sort((a, b) => Number(b.dining) - Number(a.dining)).slice(0, 12);
}
