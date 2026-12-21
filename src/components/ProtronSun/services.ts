import type { ServiceDef } from './types';
import { featureReady } from '../../services/features';

/**
 * The built-in services on the sun's outer ring, in ring order. Names and
 * paths follow navModel.ts so the map, the menu and Protron's open_module
 * agree. Order groups neighbours that work together (selling, marketing,
 * content, running the business), so the ring reads in sections.
 */
export const SERVICES: ServiceDef[] = [
  { id: 'autopilot', name: 'AI Autopilot', path: '/autopilot', icon: 'autopilot' },
  { id: 'prospecting', name: 'AI Prospecting', path: '/prospecting', icon: 'target' },
  { id: 'contacts', name: 'Contacts', path: '/contacts', icon: 'people' },
  { id: 'deals', name: 'Deals', path: '/pipelines', icon: 'deals' },
  { id: 'quotes', name: 'Quotations', path: '/quotations', icon: 'quote' },
  { id: 'jobs', name: 'Jobs & revenue', path: '/jobs', icon: 'revenue' },
  { id: 'email', name: 'Email campaigns', path: '/marketing', icon: 'email' },
  { id: 'sms', name: 'SMS marketing', path: '/marketing?tab=sms', icon: 'sms' },
  { id: 'whatsapp', name: 'WhatsApp', path: '/conversations', icon: 'whatsapp' },
  { id: 'funnels', name: 'Funnels', path: '/funnels', icon: 'funnel' },
  { id: 'websites', name: 'Websites', path: '/websites', icon: 'web' },
  { id: 'seo', name: 'Blog & SEO', path: '/blog-automation', icon: 'seo' },
  { id: 'video', name: 'AI Video Studio', path: '/video-studio', icon: 'video' },
  { id: 'shorts', name: 'AI Shorts', path: '/video-studio?tab=shorts', icon: 'shorts' },
  { id: 'graphics', name: 'Graphics Designer', path: '/social-creator', icon: 'design' },
  { id: 'social', name: 'Social posting', path: '/social-creator?tab=schedule', icon: 'social' },
  { id: 'reviews', name: 'Reviews', path: '/reputation', icon: 'star' },
  { id: 'inbox', name: 'Unified Inbox', path: '/conversations', icon: 'inbox' },
  { id: 'support', name: 'Customer Support', path: '/engagement', icon: 'chat' },
  { id: 'calls', name: 'AI phone calls', path: '/engagement?tab=voice', icon: 'phone' },
  { id: 'booking', name: 'Booking pages', path: '/scheduling', icon: 'booking' },
  { id: 'calendar', name: 'Calendar', path: '/calendar', icon: 'calendar' },
  { id: 'shop', name: 'Online shop', path: '/sell', icon: 'shop' },
  { id: 'marketplaces', name: 'Marketplace monitor', path: '/marketplaces', icon: 'cart', coming: !featureReady('marketplace-monitor') },
];

export const serviceById = (id: string): ServiceDef | undefined => SERVICES.find(s => s.id === id);
