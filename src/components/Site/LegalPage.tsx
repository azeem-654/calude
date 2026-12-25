/**
 * /privacy and /terms-of-service — public on every host, signed in or not.
 *
 * Google's OAuth review opens these from the consent screen and from the home
 * page, and a customer is asked to agree to them before an account exists, so
 * neither may sit behind a login. Same plain layout as the Acceptable Use page
 * (PolicyPage), with a contents list and anchored sections so a support reply
 * can link to one. The words are in legalText.ts.
 */
import { AFFILIATE_TERMS, COOKIES, DELETE_ACCOUNT, DELETE_ACCOUNT_UPDATED, GROWTH_TERMS, GROWTH_TERMS_UPDATED, LEGAL_UPDATED, PRIVACY, PRIVACY_CONTACT, REFUNDS, REFUNDS_UPDATED, TERMS, type LegalSection } from './legalText';
import { serviceShown } from './siteFeatures';
import { usePageTitle } from '../../services/pageTitle';

const INK = '#17191c';
const MUTED = '#5b6270';
const LINE = '#e6e9f0';

const DOCS = {
  privacy: { title: 'Privacy Policy', sections: PRIVACY, updated: LEGAL_UPDATED },
  terms: { title: 'Terms of Service', sections: TERMS, updated: LEGAL_UPDATED },
  affiliate: { title: 'Affiliate Program Terms', sections: AFFILIATE_TERMS, updated: LEGAL_UPDATED },
  growth: { title: 'Growth Service Terms', sections: GROWTH_TERMS, updated: GROWTH_TERMS_UPDATED },
  refunds: { title: 'Refund Policy', sections: REFUNDS, updated: REFUNDS_UPDATED },
  cookies: { title: 'Cookie Policy', sections: COOKIES, updated: REFUNDS_UPDATED },
  /* Google Play's "Delete account URL" (legalText.ts, DELETE_ACCOUNT). */
  deletion: { title: 'Delete your account', sections: DELETE_ACCOUNT, updated: DELETE_ACCOUNT_UPDATED },
} satisfies Record<string, { title: string; sections: LegalSection[]; updated: string }>;

export default function LegalPage({ doc }: { doc: keyof typeof DOCS }) {
  const { title, sections: all, updated } = DOCS[doc];
  /* Words about a service this host does not offer stay off it (siteFeatures.ts). */
  const sections = (all as LegalSection[]).filter(s => !s.service || serviceShown(s.service));
  usePageTitle(`${title} — Protected Central`);

  return (
    <div style={{ minHeight: '100vh', background: '#f4f5f7', padding: 'clamp(20px, 5vw, 52px) clamp(16px, 4vw, 32px)', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
      <article style={{ maxWidth: 760, margin: '0 auto', background: '#fff', border: `1px solid ${LINE}`, borderRadius: 18, padding: 'clamp(22px, 4vw, 42px)' }}>
        <a href="/" style={{ fontSize: 13, color: MUTED, textDecoration: 'none' }}>← Protected Central</a>
        <h1 style={{ margin: '14px 0 0', fontSize: 'clamp(24px, 4vw, 32px)', fontWeight: 800, color: INK, letterSpacing: '-0.025em' }}>{title}</h1>
        <p style={{ margin: '6px 0 0', fontSize: 12.5, color: MUTED }}>Last updated {updated}</p>

        <nav aria-label="Contents" style={{ marginTop: 22, padding: '14px 16px', borderRadius: 12, background: '#f8fafc', border: `1px solid ${LINE}` }}>
          <b style={{ fontSize: 12, color: MUTED, letterSpacing: '0.05em', textTransform: 'uppercase' }}>Contents</b>
          <ol style={{ margin: '8px 0 0', paddingLeft: 20, display: 'grid', gap: 4, fontSize: 13.5, listStyleType: 'decimal' }}>
            {sections.map(s => <li key={s.id}><a href={`#${s.id}`} style={{ color: '#4c39d1', textDecoration: 'none' }}>{s.title}</a></li>)}
          </ol>
        </nav>

        {sections.map((s, n) => (
          <section key={s.id} id={s.id} style={{ marginTop: 28, scrollMarginTop: 20 }}>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: INK }}>
              <span style={{ color: MUTED, fontWeight: 700 }}>{n + 1}.</span> {s.title}
            </h2>
            {s.body.map((p, i) => <p key={i} style={{ margin: '10px 0 0', fontSize: 14, color: '#374151', lineHeight: 1.75 }}>{linked(p)}</p>)}
            {/* The list style is set here, not left to the browser: the app's reset strips it. */}
            {s.list && s.steps && (
              <ol style={{ margin: '10px 0 0', paddingLeft: 24, display: 'grid', gap: 6, listStyleType: 'decimal' }}>
                {s.list.map(li => <li key={li} style={{ fontSize: 14, color: '#374151', lineHeight: 1.7, paddingLeft: 2 }}>{li}</li>)}
              </ol>
            )}
            {s.list && !s.steps && (
              <ul style={{ margin: '10px 0 0', paddingLeft: 22, display: 'grid', gap: 6, listStyleType: 'disc' }}>
                {s.list.map(li => <li key={li} style={{ fontSize: 14, color: '#374151', lineHeight: 1.7 }}>{li}</li>)}
              </ul>
            )}
          </section>
        ))}

        <p style={{ margin: '32px 0 0', paddingTop: 18, borderTop: `1px solid ${LINE}`, fontSize: 13, color: MUTED, lineHeight: 1.7 }}>
          Contact: <a href={`mailto:${PRIVACY_CONTACT}`} style={{ color: '#4c39d1' }}>{PRIVACY_CONTACT}</a>
          {' · '}<a href="/privacy" style={{ color: '#4c39d1' }}>Privacy Policy</a>
          {' · '}<a href="/delete-account" style={{ color: '#4c39d1' }}>Delete your account</a>
          {' · '}<a href="/terms-of-service" style={{ color: '#4c39d1' }}>Terms of Service</a>
          {' · '}<a href="/terms" style={{ color: '#4c39d1' }}>Acceptable Use</a>
          {' · '}<a href="/refund-policy" style={{ color: '#4c39d1' }}>Refund Policy</a>
          {' · '}<a href="/cookie-policy" style={{ color: '#4c39d1' }}>Cookie Policy</a>
          {' · '}<a href="/security" style={{ color: '#4c39d1' }}>Security</a>
        </p>
      </article>
    </div>
  );
}

/* The one address the policies mention in running text, made a link. */
const DELETE_ADDR = 'protectedcentral.com/delete-account';
function linked(p: string): React.ReactNode {
  const at = p.indexOf(DELETE_ADDR);
  if (at < 0) return p;
  return <>{p.slice(0, at)}<a href="/delete-account" style={{ color: '#4c39d1' }}>{DELETE_ADDR}</a>{p.slice(at + DELETE_ADDR.length)}</>;
}
