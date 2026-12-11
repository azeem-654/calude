/**
 * The words for the people a business serves (services/businessSetup.ts
 * BUSINESS_PROFILES), re-read when the kind of business changes in Settings →
 * Features or arrives from another device.
 *
 * `null` profile = no type chosen: callers keep today's exact wording, which
 * the mobile test and the site clips click by name.
 */
import { useEffect, useState } from 'react';
import { BUSINESS_SETUP_EVENT, businessProfile, type BusinessProfile } from './businessSetup';
import { CLOUD_REFRESH_EVENT } from './serverData';

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

export function useBusinessWords(): { profile: BusinessProfile | null; person: string; people: string; Person: string } {
  const [profile, setProfile] = useState(businessProfile);
  useEffect(() => {
    const on = () => setProfile(businessProfile());
    window.addEventListener(BUSINESS_SETUP_EVENT, on);
    window.addEventListener(CLOUD_REFRESH_EVENT, on);
    return () => { window.removeEventListener(BUSINESS_SETUP_EVENT, on); window.removeEventListener(CLOUD_REFRESH_EVENT, on); };
  }, []);
  const person = profile?.person ?? 'contact';
  return { profile, person, people: profile?.people ?? 'contacts', Person: cap(person) };
}
