/**
 * The addresses of the public site's written pages: features, one comparison
 * and the guides (lib/seo/content.ts holds their words).
 *
 * Only the addresses, in a file of their own, because publicPages.ts — which
 * the browser app imports for its routing — has to know they exist, and must
 * not carry every article into the app's bundle to do it. `npm run test:seo`
 * fails if this list and the content disagree.
 */
export const SEO_HUBS = ['/features', '/guides'] as const;

export const SEO_PATHS: readonly string[] = [
  ...SEO_HUBS,
  '/features/ai-prospecting',
  '/features/ai-autopilot',
  '/features/email-campaigns',
  '/features/booking-pages',
  '/features/white-label-crm',
  '/compare/gohighlevel-alternative',
  '/compare/crm-and-lead-generation-tools',
  '/guides/find-businesses-without-a-website',
  '/guides/newly-registered-companies-uk',
  '/guides/cold-email-rules-uk',
  '/guides/introduction-email-to-property-managers',
  '/guides/check-before-ai-sends-email',
  '/guides/quote-follow-up-emails',
  '/guides/missed-appointment-messages',
  '/guides/cold-email-rules-canada',
  '/guides/commercial-cleaning-introduction-email',
  '/guides/subcontractor-introduction-email',
  '/guides/what-to-charge-for-white-label-crm',
];

export const seoPath = (pathname: string): string => (pathname.replace(/\/+$/, '') || '/').toLowerCase();
export const isSeoPath = (pathname: string): boolean => SEO_PATHS.includes(seoPath(pathname));
