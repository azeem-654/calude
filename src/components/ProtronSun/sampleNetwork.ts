import type { EngineGroup, LiveTab, Network, Preview, ServiceStat, Status, WorkItem, Workspace } from './types';
import { SERVICES } from './services';

/**
 * A believable sample network for the preview and for demo mode
 * (`/?demo=sun`). Never shown as a customer's real data: the dashboard
 * labels it "Sample network" whenever `sample` is true.
 */

/* Small seeded random, so the sample looks the same on every load. */
function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function trend(seed: number, status: Status, base: number): number[] {
  const r = rng(seed);
  const slope = status === 'bad' ? -0.9 : status === 'watch' ? 0.1 : 0.8;
  let v = base;
  return Array.from({ length: 30 }, () => { v = Math.max(0, v + slope + (r() - 0.5) * base * 0.18); return Math.round(v * 10) / 10; });
}

type Row = [name: string, metric: string, status: Status, note?: string];

let seq = 0;
let wsName = '';

/** What each sample item's live screen shows. */
function previewFor(service: string, name: string, metric: string): Preview | undefined {
  const brand = wsName;
  switch (service) {
    case 'email':
      if (name === 'Winter offer') return { kind: 'email', from: `${brand} <offers@northsidemotors.example>`, subject: 'Our winter newsletter', preheader: 'News from the workshop this month', heading: 'Is your car ready for winter?', body: ['Cold mornings are hard on batteries, tyres and wipers. Our technicians have put together a short list of checks that keep you moving when the weather turns, and we would love to help you with them.', 'This month every winter check includes a battery test, tyre tread and pressure, wiper blades and screenwash, all for £49.'], cta: 'Book your check' };
      return { kind: 'email', from: `${brand} <hello@example.com>`, subject: name, preheader: 'Sent to your customer list', heading: name, body: [`This is the ${name.toLowerCase()} email ${brand} sends with Email campaigns.`, 'Protron watches opens, clicks and bookings and suggests changes when it slips.'], cta: 'Find out more' };
    case 'sms': case 'whatsapp':
      return { kind: 'sms', to: 'Your customer list', messages: [`${brand}: ${name}. Reply YES to book or STOP to opt out.`, 'Thanks! You are booked for Saturday at 10:00.'] };
    case 'marketplaces':
      if (/store/i.test(name)) return { kind: 'store', channel: name, rows: [
        { name: 'Glass blender 1.5 L', price: '£44.99', note: 'Lost the Buy Box: a seller is at £41.99', status: 'bad' },
        { name: 'Steel kettle 1.7 L', price: '£29.99', note: 'Title is missing "fast boil"', status: 'watch' },
        { name: '4-slice toaster', price: '£39.99', note: 'Listing ended yesterday', status: 'watch' },
        { name: 'Coffee grinder', price: '£24.99', note: 'Winning the Buy Box', status: 'good' },
      ] };
      return { kind: 'listing', site: 'autotrader.co.uk', title: name, price: metric === 'Draft' ? 'Price not set' : '£9,495', status: metric === 'Draft' ? 'Draft' : 'Live', fields: [['Mileage', ''], ['Fuel', ''], ['Gearbox', ''], ['Owners', ''], ['Photos', '6 ready, plates blurred']] };
    case 'websites': case 'seo': case 'funnels':
      if (name === 'Warehouse page') return { kind: 'page', url: 'ironworkssheds.example/blog/steel-warehouses', heading: 'Steel warehouses built to order', sections: ['We design and build steel warehouses for farms, factories and storage yards, from 2,000 to 40,000 square feet.', 'Every building is drawn to your site and load, with doors, mezzanines and insulation where you need them.', 'Ask us for a free site visit and drawing.'] };
      if (service === 'seo') return { kind: 'page', url: `${brand.toLowerCase().replace(/[^a-z]+/g, '')}.example/blog/${name.toLowerCase().replace(/[^a-z]+/g, '-')}`, heading: name, sections: [`${brand} wrote this post to answer the questions customers ask most about ${name.toLowerCase()}.`, 'It covers prices, what to expect and how to book.', 'Protron watches its search position and suggests changes when it slips.'] };
      if (name === 'Clinic website') return { kind: 'page', url: 'smiledentalstudio.example', heading: 'Gentle dental care in the heart of town', sections: ['New patients welcome: check-up and clean £65', 'Teeth whitening, implants and Invisalign', 'Open late Thursdays and Saturday mornings', 'Book online in under a minute'] };
      return { kind: 'page', url: `${brand.toLowerCase().replace(/[^a-z]+/g, '')}.example/${name.toLowerCase().replace(/[^a-z]+/g, '-')}`, heading: name, sections: ['Headline and opening offer', 'Three reasons to choose us, with photos', 'Prices and what is included', 'Form: name, phone, preferred day'] };
    case 'shorts': case 'video': {
      const tall = service === 'shorts';
      if (/workout/i.test(name)) return { kind: 'video', title: name, format: '9:16', length: '0:24', hook: '3 moves for stronger knees', scenes: ['Move 1: slow box squats, 10 reps', 'Move 2: step-downs, 8 each side', 'Move 3: wall sit, 30 seconds', 'Free 7-day pass: link in bio'] };
      if (/blender/i.test(name)) return { kind: 'video', title: name, format: '9:16', length: '0:18', hook: 'Frozen fruit to smoothie in 20 seconds', scenes: ['Frozen mango and banana in', 'Pulse three times', 'Pour: no lumps', 'Glass blender 1.5 L, link below'] };
      return { kind: 'video', title: name, format: tall ? '9:16' : '16:9', length: tall ? '0:21' : '1:05', hook: name, scenes: [`Meet ${brand}`, 'What we do, in one shot', 'A happy customer', 'Book today'] };
    }
    case 'booking': case 'calendar':
      return { kind: 'schedule', title: `${name}, this week`, days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day, i) => ({ day, slots: 8, booked: [5, 6, 3, 7, 8, 6, 2][i] })) };
    default: return undefined;
  }
}

const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * The real screens each sample item opens, side by side. In the app 'app' and
 * 'site' screens are the real pages (embed mode); the preview draws stand-ins.
 */
function screensFor(service: string, id: string, name: string): LiveTab[] | undefined {
  const site = `/s/${slug(wsName)}`;
  switch (service) {
    case 'email': return [
      { id: 'editor', label: 'Campaign editor', kind: 'app', src: `/marketing?campaign=${id}` },
      { id: 'results', label: 'Results', kind: 'app', src: `/marketing?campaign=${id}&tab=results` },
    ];
    case 'sms': case 'whatsapp': return [
      { id: 'editor', label: service === 'sms' ? 'SMS marketing' : 'WhatsApp', kind: 'app', src: service === 'sms' ? `/marketing?tab=sms&campaign=${id}` : '/conversations' },
      { id: 'phone', label: 'On their phone', kind: 'preview' },
    ];
    case 'websites': return [
      { id: 'site', label: 'Live website', kind: 'site', src: site },
      { id: 'editor', label: 'Website editor', kind: 'app', src: `/websites?site=${slug(wsName)}` },
      { id: 'forms', label: 'Form replies', kind: 'app', src: `/websites?site=${slug(wsName)}&tab=forms` },
    ];
    case 'funnels': return [
      { id: 'site', label: 'Live funnel page', kind: 'site', src: `${site}/${slug(name)}` },
      { id: 'editor', label: 'Funnel editor', kind: 'app', src: `/funnels?funnel=${id}` },
      { id: 'forms', label: 'Sign-ups', kind: 'app', src: `/funnels?funnel=${id}&tab=submissions` },
    ];
    case 'seo': return [
      { id: 'site', label: 'Live blog post', kind: 'site', src: `${site}/blog/${slug(name)}` },
      { id: 'editor', label: 'Blog editor', kind: 'app', src: `/blog-automation?post=${id}` },
    ];
    case 'shorts': case 'video': return [
      { id: 'player', label: service === 'shorts' ? 'Short playing' : 'Video playing', kind: 'app', src: `/video-studio?tab=${service === 'shorts' ? 'shorts' : 'videos'}&item=${id}&view=play` },
      { id: 'editor', label: service === 'shorts' ? 'Shorts editor' : 'Video editor', kind: 'app', src: `/video-studio?tab=${service === 'shorts' ? 'shorts' : 'videos'}&item=${id}` },
    ];
    case 'booking': case 'calendar': return [
      { id: 'editor', label: service === 'booking' ? 'Booking pages' : 'Calendar', kind: 'app', src: service === 'booking' ? '/scheduling' : '/calendar' },
      { id: 'site', label: 'Booking page', kind: 'site', src: `${site}/book` },
    ];
    case 'marketplaces':
      if (/store/i.test(name)) return [
        { id: 'editor', label: 'Marketplace monitor', kind: 'app', src: '/sell?tab=channels' },
        { id: 'chrome', label: name.replace(' store', ' Seller Central'), kind: 'chrome', src: name.startsWith('Amazon') ? 'sellercentral.amazon.co.uk' : undefined },
      ];
      return [
        { id: 'chrome', label: 'AutoTrader', kind: 'chrome', src: 'autotrader.co.uk/sell' },
        { id: 'editor', label: 'Marketplace monitor', kind: 'app', src: '/sell?tab=channels' },
      ];
    default: return undefined;
  }
}

function group(service: string, rows: Row[]): EngineGroup {
  return {
    service,
    items: rows.map(([name, metric, status, note]): WorkItem => {
      const id = `${service}-${++seq}`;
      const num = Number((metric.match(/[\d.]+/) ?? ['20'])[0]) || 20;
      return {
        id, name, metric, status, note, preview: previewFor(service, name, metric), screens: screensFor(service, id, name),
        trend: trend(seq * 97, status, Math.max(4, num)),
        stats: statsFor(service, seq),
        updatedAt: new Date(Date.now() - (seq % 9) * 3600_000).toISOString(),
      };
    }),
  };
}

function statsFor(service: string, n: number): { label: string; value: string }[] {
  const r = rng(n * 31);
  const k = (a: number, b: number) => Math.round(a + r() * (b - a));
  switch (service) {
    case 'email': return [{ label: 'Sent', value: k(400, 3000).toLocaleString('en-GB') }, { label: 'Opened', value: `${k(12, 48)}%` }, { label: 'Replies', value: String(k(2, 40)) }, { label: 'Booked', value: String(k(0, 18)) }];
    case 'sms': case 'whatsapp': return [{ label: 'Sent', value: k(80, 900).toLocaleString('en-GB') }, { label: 'Replies', value: String(k(4, 90)) }, { label: 'Opt-outs', value: String(k(0, 6)) }];
    case 'seo': return [{ label: 'Clicks (28 days)', value: String(k(40, 900)) }, { label: 'Impressions', value: k(900, 24000).toLocaleString('en-GB') }, { label: 'Posts', value: String(k(2, 14)) }];
    case 'marketplaces': case 'shop': return [{ label: 'Orders (7 days)', value: String(k(6, 120)) }, { label: 'Revenue', value: `£${k(300, 9000).toLocaleString('en-GB')}` }, { label: 'Returns', value: String(k(0, 7)) }];
    case 'booking': case 'calendar': return [{ label: 'Booked', value: String(k(4, 60)) }, { label: 'No-shows', value: `${k(1, 12)}%` }, { label: 'Reminders sent', value: String(k(10, 200)) }];
    default: return [{ label: 'This week', value: String(k(3, 80)) }, { label: 'Last week', value: String(k(3, 80)) }];
  }
}

const W = (id: string, name: string, kind: string, pulse: number, groups: () => EngineGroup[]): Workspace => {
  wsName = name;
  const g = groups();
  return { id, name, kind, pulse, groups: g, health: healthOf(g) };
};

export function healthOf(groups: EngineGroup[]): number | null {
  const all = groups.flatMap(g => g.items);
  if (!all.length) return null;
  const score = all.reduce((s, i) => s + (i.status === 'good' ? 1 : i.status === 'watch' ? 0.6 : 0.15), 0);
  return Math.round((score / all.length) * 100);
}

/** Counts per service across workspaces; `volume` from the sample's own table. */
export function serviceStats(workspaces: Workspace[], volumes: Record<string, [number, string]> = {}): ServiceStat[] {
  return SERVICES.map(s => {
    const items = workspaces.flatMap(w => w.groups.filter(g => g.service === s.id).flatMap(g => g.items));
    const v = volumes[s.id];
    return {
      id: s.id,
      good: items.filter(i => i.status === 'good').length,
      watch: items.filter(i => i.status === 'watch').length,
      bad: items.filter(i => i.status === 'bad').length,
      volume: v ? v[0] : null,
      volumeLabel: v ? v[1] : undefined,
    };
  });
}

export function sampleNetwork(): Network {
  seq = 0;
  const workspaces: Workspace[] = [
    W('ws-northside', 'Northside Motors', 'Car dealer, UK', 14, () => [
      group('email', [['Winter offer', 'Clicks 0.9%', 'bad', 'People open it but almost nobody clicks: the button sits under a long paragraph and the subject does not name the offer. I can write two versions with the price in the subject and test them on 300 people.'], ['Service reminder', 'Clicks 4.1%', 'good'], ['New arrivals', 'Clicks 2.2%', 'watch']]),
      group('sms', [['MOT due reminder', 'Replies 9%', 'good'], ['Weekend sale', 'Clicks 3%', 'watch']]),
      group('marketplaces', [['2019 Ford Focus', 'Draft', 'watch'], ['2020 VW Golf', 'Draft', 'watch'], ['2018 Audi A3', 'Draft', 'watch'], ['2021 Kia Sportage', 'Draft', 'watch'], ['2017 BMW 320d', 'Draft', 'watch'], ['2019 Toyota Yaris', 'Draft', 'watch']]),
      group('booking', [['Test drives', '12 this week', 'good']]),
      group('reviews', [['Google reviews', 'Rating 4.6', 'good']]),
    ]),
    W('ws-brightline', 'Brightline Home Store', 'Online shop', 22, () => [
      group('marketplaces', [['Amazon store', '2 lost Buy Box', 'bad', 'Two items lost the Buy Box to a seller who cut the price yesterday. I can match the price on the blender and rewrite the kettle title.'], ['eBay store', '1 listing ended', 'watch'], ['Walmart store', 'Price +6%', 'watch'], ['Shopify store', 'Checkout 1.8%', 'good']]),
      group('email', [['Abandoned cart', 'Sales 6%', 'good'], ['Winter sale', 'Clicks 1.4%', 'watch']]),
      group('seo', [['Kettles page', 'Position 14', 'watch'], ['Blenders page', 'Position 6', 'good']]),
      group('shorts', [['Blender demo', '3.2k views', 'good']]),
      group('shop', [['Storefront', 'Conversion 2.1%', 'good']]),
    ]),
    W('ws-smile', 'Smile Dental Studio', 'Dental clinic', 9, () => [
      group('booking', [['New patient visits', '21 this week', 'good'], ['Cleaning', '9 this week', 'good']]),
      group('sms', [['Appointment reminders', 'No-shows 4%', 'good']]),
      group('seo', [['Teeth whitening page', 'Position 3', 'good'], ['Implants page', 'Position 11', 'watch']]),
      group('websites', [['Clinic website', 'Live', 'good']]),
      group('email', [['Price in subject test', 'Clicks 5.6%', 'good']]),
      group('reviews', [['Google reviews', 'Rating 4.9', 'good']]),
    ]),
    W('ws-peak', 'Peak Fitness', 'Gym', 11, () => [
      group('funnels', [['7-day free pass', 'Sign-ups 11%', 'good'], ['Personal training', 'Sign-ups 2%', 'bad', 'Visitors leave at the price step. A short video of a session above the price usually helps; I can make one from your clips.']]),
      group('shorts', [['Workout Shorts', '12 posted', 'good']]),
      group('video', [['Coach intro', 'Rendering', 'watch']]),
      group('sms', [['Class reminders', 'Replies 6%', 'good']]),
      group('social', [['Instagram plan', '18 scheduled', 'good']]),
    ]),
    W('ws-harbor', 'Harbor Realty', 'Estate agent', 7, () => [
      group('websites', [['Listings site', 'Live', 'good']]),
      group('seo', [['Area guide blog', '3 posts', 'good']]),
      group('funnels', [['Free valuation', 'Leads 7%', 'good']]),
      group('calendar', [['Viewings', '14 booked', 'good']]),
      group('email', [['New listings weekly', 'Clicks 3.3%', 'good']]),
      group('deals', [['Sales pipeline', '9 open', 'watch']]),
    ]),
    W('ws-greenleaf', 'Green Leaf Cafe', 'Cafe', 5, () => [
      group('sms', [['Loyalty texts', 'Redeemed 18%', 'good']]),
      group('booking', [['Table bookings', '36 this week', 'good']]),
      group('shorts', [['Latte art', '8 posted', 'good']]),
      group('reviews', [['Google reviews', 'Rating 4.7', 'good']]),
    ]),
    W('ws-summit', 'Summit Study Abroad', 'Study abroad agency', 12, () => [
      group('email', [['Spring intake', 'Clicks 2.8%', 'watch'], ['Visa checklist', 'Clicks 6.0%', 'good']]),
      group('funnels', [['Free counselling', 'Leads 4%', 'watch']]),
      group('whatsapp', [['Enquiry replies', 'Reply time 6 min', 'good']]),
      group('seo', [['Study in Cyprus page', 'Position 9', 'watch']]),
      group('booking', [['Counselling calls', '17 this week', 'good']]),
      group('prospecting', [['Schools in Lahore', '64 found', 'good']]),
    ]),
    W('ws-ironworks', 'Ironworks Sheds', 'Steel sheds builder', 8, () => [
      group('websites', [['Shed builder site', 'Live', 'good']]),
      group('seo', [['Steel sheds page', 'Position 7', 'good'], ['Warehouse page', 'Position 18', 'bad', 'The page has 300 words and no prices. Adding a price range and three project photos should lift it; I can draft the section.']]),
      group('quotes', [['Quotes sent', '6 this week', 'good'], ['Awaiting reply', '4 over 5 days', 'watch']]),
      group('prospecting', [['Farms and warehouses', '48 found', 'good']]),
      group('calls', [['Quote follow-up calls', 'Answered 41%', 'watch']]),
    ]),
    W('ws-orbit', 'Orbit Accountants', 'Accounting firm', 4, () => [
      group('email', [['Tax deadline', 'Clicks 4.4%', 'good']]),
      group('booking', [['Consultations', '8 this week', 'good']]),
      group('support', [['Website chat', 'Answered 96%', 'good']]),
      group('jobs', [['Invoices', '£4,200 due', 'watch']]),
    ]),
    W('ws-lotus', 'Lotus Spa', 'Spa', 6, () => [
      group('booking', [['Treatments', '40 this week', 'good']]),
      group('sms', [['Rebook reminders', 'Replies 11%', 'good']]),
      group('graphics', [['Gift card designs', '4 ready', 'good']]),
      group('inbox', [['Unanswered messages', '3 over a day', 'bad', 'Three messages have waited more than a day. I can draft replies for you to send.']]),
    ]),
  ];
  const volumes: Record<string, [number, string]> = {
    email: [18400, 'emails sent'], sms: [3100, 'texts sent'], whatsapp: [640, 'messages'], booking: [212, 'bookings'], calendar: [38, 'meetings'],
    seo: [4300, 'search clicks'], websites: [9800, 'visits'], funnels: [1270, 'sign-ups'], shorts: [41, 'Shorts posted'], video: [6, 'videos made'],
    graphics: [52, 'designs'], social: [74, 'posts'], reviews: [96, 'new reviews'], inbox: [880, 'conversations'], support: [430, 'chats answered'],
    calls: [210, 'call minutes'], prospecting: [510, 'businesses found'], contacts: [2900, 'contacts added'], deals: [44, 'deals moved'],
    quotes: [26, 'quotes sent'], jobs: [31, 'invoices'], shop: [180, 'orders'], marketplaces: [410, 'orders watched'], autopilot: [1260, 'actions taken'],
  };
  return { workspaces, services: serviceStats(workspaces, volumes), updatedAt: new Date().toISOString(), sample: true };
}

/** More sample workspaces, for "Add a workspace" in the preview. */
export const SAMPLE_EXTRA: [string, string, [string, Row[]][]][] = [
  ['Bluebird Bakery', 'Bakery', [['sms', [['Pre-order texts', 'Orders 9%', 'good']]], ['shorts', [['Baking Shorts', '5 posted', 'good']]]]],
  ['Cedar Law', 'Law firm', [['websites', [['Firm site', 'Live', 'good']]], ['email', [['Client newsletter', 'Clicks 2.1%', 'watch']]], ['calendar', [['Consultations', '6 booked', 'good']]]]],
  ['Northwind Courier', 'Courier', [['funnels', [['Business quote', 'Leads 3%', 'watch']]], ['seo', [['Same-day page', 'Position 12', 'watch']]]]],
  ['Pixel Print', 'Print shop', [['shop', [['Storefront', 'Checkout 2.4%', 'good']]], ['email', [['Bulk order offer', 'Clicks 1.1%', 'bad']]]]],
  ['Atlas Movers', 'Removals', [['calls', [['Quote calls', 'Answered 55%', 'good']]], ['booking', [['Survey visits', '11 this week', 'good']]]]],
  ['Maple Tutors', 'Tutoring', [['funnels', [['Free trial lesson', 'Sign-ups 9%', 'good']]], ['whatsapp', [['Parent updates', 'Replies 31%', 'good']]]]],
];

export function sampleExtra(n: number): Workspace {
  const [name, kind, gs] = SAMPLE_EXTRA[n % SAMPLE_EXTRA.length];
  const suffix = n >= SAMPLE_EXTRA.length ? ` ${Math.floor(n / SAMPLE_EXTRA.length) + 1}` : '';
  return W(`ws-extra-${n}`, name + suffix, kind, 3 + (n % 5), () => gs.map(([s, rows]) => group(s, rows)));
}
