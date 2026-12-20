/**
 * Line icons for the canvas, as SVG path data on a 24-unit grid, stroked at
 * 1.8. Drawn with Path2D so they stay sharp at every zoom. Our own simple
 * shapes; the app's lucide icons stay in the DOM screens.
 */
export const ICONS: Record<string, string> = {
  autopilot: 'M12 3v3 M12 18v3 M3 12h3 M18 12h3 M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z M6.3 6.3l2 2 M15.7 15.7l2 2',
  target: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z M12 11.5v1',
  people: 'M9 11a3.5 3.5 0 1 0 0-7a3.5 3.5 0 1 0 0 7z M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6 M16 4.5a3.2 3.2 0 0 1 0 6.2 M18 14.2c1.8.8 3 2.8 3 5.8',
  deals: 'M3 17l5-5 4 4 8-8 M15 8h5v5',
  quote: 'M6 3h9l4 4v14H6z M15 3v4h4 M9 12h7 M9 16h5',
  revenue: 'M12 3v18 M16.5 7.5c-.7-1.5-2.5-2.5-4.5-2.5-2.5 0-4.5 1.4-4.5 3.3 0 4.4 9 2.4 9 6.9 0 1.9-2 3.3-4.5 3.3-2.1 0-3.9-1-4.6-2.6',
  email: 'M3 6h18v12H3z M3 7l9 6.5L21 7',
  sms: 'M4 5h16v11H9l-5 4z M8 10h8 M8 13h5',
  whatsapp: 'M4 20l1.4-4A8 8 0 1 1 8 18.6z M9 9c0 3 3 6 6 6l1-1.5-2-1-1 1c-1-.5-2-1.5-2.5-2.5l1-1-1-2z',
  funnel: 'M3 5h18l-7 8v6l-4-2v-4z',
  web: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M3 12h18 M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9 M12 3c-2.5 2.6-3.8 5.6-3.8 9s1.3 6.4 3.8 9',
  seo: 'M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13z M15.5 15.5L21 21 M8 11h5',
  video: 'M3 6h13v12H3z M16 10l5-3v10l-5-3z',
  shorts: 'M8 3h8v18H8z M11 9l3 2.5-3 2.5z',
  design: 'M4 20l4-1 11-11-3-3L5 16z M14 7l3 3',
  social: 'M17 3a3 3 0 1 0 0 6a3 3 0 1 0 0-6z M7 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z M17 15a3 3 0 1 0 0 6a3 3 0 1 0 0-6z M9.6 10.6l4.8-2.4 M9.6 13.4l4.8 2.4',
  star: 'M12 3l2.8 5.8 6.2.9-4.5 4.4 1.1 6.2L12 17.4l-5.6 2.9 1.1-6.2L3 9.7l6.2-.9z',
  inbox: 'M3 13l3-8h12l3 8v6H3z M3 13h5l1 2h6l1-2h5',
  chat: 'M4 4h16v12H8l-4 4z M8 9h8 M8 12h5',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z',
  booking: 'M4 6h16v14H4z M4 10h16 M8 3v5 M16 3v5 M9 15l2 2 4-4',
  calendar: 'M4 6h16v14H4z M4 10h16 M8 3v5 M16 3v5 M8 14h2 M12 14h2 M16 14h1 M8 17h2 M12 17h2',
  shop: 'M4 9h16l-1 11H5z M8 9V7a4 4 0 0 1 8 0v2',
  cart: 'M3 4h3l2.2 11h10.6L21 7H7 M9 20h.5 M17 20h.5',
  /* Protron's abilities, on the ring inside the sun's frame */
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M5 11a7 7 0 0 0 14 0 M12 18v3',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z',
  pointer: 'M5 3l13 6.5-6 1.5-2.5 6z',
  check: 'M4 12.5l5 5L20 6.5',
  pulse: 'M3 12h4l2-6 4 12 2-6h6',
  cycle: 'M20 12a8 8 0 0 1-14.3 4.9 M4 12a8 8 0 0 1 14.3-4.9 M18.5 3v4.2h-4.2 M5.5 21v-4.2h4.2',
  browser: 'M3 5h18v14H3z M3 9h18 M6 7h.5 M8.5 7h.5',
  shield: 'M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z M8.5 12l2.5 2.5 4.5-5',
  /* toolbar */
  sun: 'M12 8.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z M12 2v3 M12 19v3 M2 12h3 M19 12h3 M4.9 4.9l2.1 2.1 M17 17l2.1 2.1 M4.9 19.1L7 17 M17 7l2.1-2.1',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13z M15.5 15.5L20 20',
  panel: 'M3 5h18v14H3z M15 5v14',
  fit: 'M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5 M9 12h6 M12 9v6',
};

const cache = new Map<string, Path2D>();
/** The icon as a Path2D (cached). Unknown names fall back to a dot. */
export function iconPath(name: string): Path2D {
  let p = cache.get(name);
  if (!p) { p = new Path2D(ICONS[name] ?? 'M12 11.5a.5.5 0 1 0 0 1a.5.5 0 1 0 0-1z'); cache.set(name, p); }
  return p;
}
