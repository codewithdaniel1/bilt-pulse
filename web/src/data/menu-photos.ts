// Menu block photos: paths served from public/ (the CSP allows same-origin images only).
// An item's own photo wins, then its category's; items with neither show a category icon.
export const itemPhotos: Record<string, string> = {};
export const categoryPhotos: Record<string, string> = {};
export const menuPhoto = (item: { sku: string; category: string }) => itemPhotos[item.sku] ?? categoryPhotos[item.category];
