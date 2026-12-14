import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Calendar, Clock, Link, Settings, Check, Copy, Trash2,
  Globe, Plus, Zap, Layers, CloudUpload, Mail, MessageSquare, Upload, LayoutTemplate,
} from 'lucide-react';
import BookingPages from './BookingPages';
import { allZones, offsetLabel } from '../../services/bookingTime';
import Header from '../Layout/Header';
import { useApp } from '../../context/AppContext';
import type { DayAvailability, EventType, SchedulingAutomations, Booking } from '../../types';
import { getSession } from '../../services/auth';
import { customerBusinessName } from '../../services/tenancy';
import { publishBookingConfig, listRemoteBookings, setRemoteBookingStatus, deleteRemoteBooking } from '../../services/booking';
import { fetchSmsState, saveSmsConfig, type SmsStatus } from '../../services/smsStore';

const ET_COLORS = ['#17191c', '#6366f1', '#22c55e', '#f59e0b', '#ec4899', '#0ea5e9'];

const DEFAULT_AUTOMATIONS: SchedulingAutomations = {
  confirmEmail: true, ownerNotify: true, ownerEmail: '',
  reminderEmail: true, reminderMinutes: 60,
  followupEmail: false, followupText: '',
};

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
type DayKey = typeof DAYS[number];
const DAY_LABELS: Record<DayKey, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const TIME_OPTIONS: string[] = [];
for (let h = 0; h < 24; h++) {
  for (const m of [0, 30]) {
    const hh = String(h).padStart(2, '0');
    const mm = String(m).padStart(2, '0');
    TIME_OPTIONS.push(`${hh}:${mm}`);
  }
}

const DURATION_OPTIONS = [15, 20, 30, 45, 60, 90, 120];
const BUFFER_OPTIONS = [0, 5, 10, 15, 30, 45, 60];

function fmtBookingTime(date: string, time: string) {
  return `${new Date(date + 'T12:00:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} at ${time}`;
}

const statusColors: Record<string, { bg: string; color: string }> = {
  confirmed: { bg: '#dcfce7', color: '#16a34a' },
  cancelled: { bg: '#fee2e2', color: '#dc2626' },
  completed: { bg: '#f0f9ff', color: '#0369a1' },
  rescheduled: { bg: '#fef3c7', color: '#d97706' },
};

const CARD: React.CSSProperties = {
  backgroundColor: 'white',
  borderRadius: 18,
  border: '1px solid #e6e9f0',
  boxShadow: '0 1px 2px rgba(16,24,40,0.04)',
};

const INPUT: React.CSSProperties = {
  width: '100%', padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: 9,
  fontSize: 13, color: '#0f172a', outline: 'none', boxSizing: 'border-box',
  backgroundColor: 'white', fontFamily: 'inherit',
};

const LABEL: React.CSSProperties = {
  display: 'block', fontSize: 12, fontWeight: 600, color: '#475569', marginBottom: 6,
};

export default function Scheduling() {
  const { schedule, updateSchedule, bookings, updateBooking, deleteBooking, addNotification } = useApp();
  const [tab, setTab] = useState<'bookings' | 'page' | 'types' | 'availability' | 'automations' | 'settings'>('bookings');
  const [copiedLink, setCopiedLink] = useState(false);
  const [bookingFilter, setBookingFilter] = useState<'all' | 'confirmed' | 'cancelled' | 'completed'>('all');
  const [remoteBookings, setRemoteBookings] = useState<Booking[]>([]);
  const [pubState, setPubState] = useState<'idle' | 'saving' | 'published' | 'local' | 'refused'>('idle');
  const [pubError, setPubError] = useState('');
  const pubTimer = useRef<number | undefined>(undefined);
  /* When the waiting publish was first asked for. Each change restarts the
     1.2 s wait, so a schedule updated again and again (a sync just after
     sign-up) kept "Publishing booking page…" up for minutes on live (build-4
     audit, screen 17); after 4 s of waiting it goes at once. */
  const pubSince = useRef(0);
  const scheduleRef = useRef(schedule);
  scheduleRef.current = schedule;
  const publishNow = useCallback(async (): Promise<boolean> => {
    const token = getSession()?.token;
    if (!token) { setPubState('local'); return false; }
    window.clearTimeout(pubTimer.current);
    setPubState('saving');
    const res = await publishBookingConfig(token, scheduleRef.current);
    pubSince.current = 0;
    setPubError(res.error ?? '');
    setPubState(res.ok ? 'published' : 'refused');
    return res.ok;
  }, []);

  const auto: SchedulingAutomations = { ...DEFAULT_AUTOMATIONS, ...(schedule.automations ?? {}) };
  const eventTypes: EventType[] = schedule.eventTypes ?? [];
  const setAuto = (patch: Partial<SchedulingAutomations>) => updateSchedule({ automations: { ...auto, ...patch } });

  /* Pull server-side bookings (real visitor bookings live there). */
  useEffect(() => {
    const token = getSession()?.token;
    if (!token) return;
    listRemoteBookings(token).then(list => { if (list) setRemoteBookings(list); });
  }, []);

  /*
   * Every workspace starts on the slug 'meeting', and a slug is unique across
   * the install — so only the first customer ever to publish could hold it, and
   * every other one would be told their brand-new page was taken by another
   * workspace. An untouched default becomes the business's own name with a
   * short tail before it is first published; one somebody typed is theirs.
   */
  useEffect(() => {
    if (schedule.slug && schedule.slug !== 'meeting') return;
    const base = customerBusinessName().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'meet';
    updateSchedule({ slug: `${base}-${Math.random().toString(36).slice(2, 6)}` });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedule.slug]);

  /* Auto-publish the schedule so the public page stays in sync. */
  useEffect(() => {
    const token = getSession()?.token;
    if (!token) { setPubState('local'); return; }
    if (!schedule.slug || schedule.slug === 'meeting') return;   // the effect above is about to give it one
    setPubState('saving');
    window.clearTimeout(pubTimer.current);
    if (!pubSince.current) pubSince.current = Date.now();
    const wait = Date.now() - pubSince.current > 4000 ? 0 : 1200;
    pubTimer.current = window.setTimeout(() => { void publishNow(); }, wait);
    return () => window.clearTimeout(pubTimer.current);
    /* Keyed on what the schedule says, not the object: a sync after a booking
       arrived handed over an equal schedule again and again, each one
       cancelling the pending publish, so "Publishing booking page…" never
       ended (live check, 2026-11-18). */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(schedule)]);

  /* Event type helpers */
  const addEventType = () => {
    const et: EventType = { id: `et-${Date.now()}`, name: 'New meeting', duration: 30, description: '', location: schedule.location, color: ET_COLORS[eventTypes.length % ET_COLORS.length] };
    updateSchedule({ eventTypes: [...eventTypes, et] });
  };
  const patchEventType = (id: string, patch: Partial<EventType>) =>
    updateSchedule({ eventTypes: eventTypes.map(e => e.id === id ? { ...e, ...patch } : e) });
  const removeEventType = (id: string) =>
    updateSchedule({ eventTypes: eventTypes.filter(e => e.id !== id) });

  /**
   * The address to give people — with the slug on it.
   *
   * This was `…/book` with nothing after it, so every "Copy Link", "Open Page"
   * and "Copy Booking Link" on this screen handed out a slug-less URL. That
   * only ever resolved because the server fell back to "there is one booking
   * page on this install, serve that" — which on a white-label product with
   * sub-accounts meant a bare /book served whichever workspace had gone longest
   * without an edit, and took bookings into that stranger's account.
   *
   * The two faults propped each other up: fixing the server alone would have
   * broken every link already copied from here, and fixing this alone would
   * have left the cross-tenant fallback in place. Both go together.
   */
  const publicUrl = `${window.location.origin}${import.meta.env.BASE_URL}book/${schedule.slug}`;

  const copyLink = () => {
    navigator.clipboard.writeText(publicUrl).then(() => {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
      addNotification('Booking link copied to clipboard!');
    });
  };

  const updateDay = (day: DayKey, updates: Partial<DayAvailability>) => {
    updateSchedule({ weekly: { ...schedule.weekly, [day]: { ...schedule.weekly[day], ...updates } } });
  };

  // Merge server bookings (visitors) with local ones (owner previews), de-duplicated.
  const localKeys = new Set(bookings.map(b => `${b.slotDate}|${b.slotTime}|${b.guestEmail.toLowerCase()}`));
  const merged: Booking[] = [
    ...remoteBookings.filter(r => !localKeys.has(`${r.slotDate}|${r.slotTime}|${r.guestEmail.toLowerCase()}`)),
    ...bookings,
  ].sort((a, b) => (b.slotDate + b.slotTime).localeCompare(a.slotDate + a.slotTime));

  const setBookingStatus = (b: Booking, status: 'confirmed' | 'cancelled' | 'completed') => {
    if (b.remote) {
      const token = getSession()?.token;
      if (token) setRemoteBookingStatus(token, b.id, status);
      setRemoteBookings(prev => prev.map(x => x.id === b.id ? { ...x, status } : x));
    } else {
      updateBooking(b.id, { status });
    }
  };

  /* The trash: cancels a live booking (the guest is told), deletes one that
     is already cancelled. */
  const removeBooking = async (b: Booking) => {
    if (!b.remote) { deleteBooking(b.id); return; }
    if (b.status !== 'cancelled') { setBookingStatus(b, 'cancelled'); return; }
    const token = getSession()?.token || 'cookie';
    const r = await deleteRemoteBooking(token, b.id);
    if (!r.ok) { addNotification(r.error ?? 'The booking could not be deleted.', 'error'); return; }
    setRemoteBookings(prev => prev.filter(x => x.id !== b.id));
    addNotification('Booking deleted.', 'success');
  };

  const filteredBookings = merged.filter(b => bookingFilter === 'all' || b.status === bookingFilter);
  const upcomingCount = merged.filter(b => b.status === 'confirmed' && b.slotDate >= new Date().toISOString().split('T')[0]).length;

  return (
    <div style={{ minHeight: '100vh' }}>
      <Header title="Booking pages" subtitle="Let people book you without the email chain" />
      <div style={{ padding: 28 }}>

        {/* Stats */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(150px, 100%), 1fr))', gap: 16, marginBottom: 24 }}>
          {[
            { label: 'Upcoming Meetings', value: upcomingCount, color: '#17191c' },
            { label: 'Total Bookings', value: merged.length, color: '#3b82f6' },
            { label: 'Completed', value: merged.filter(b => b.status === 'completed').length, color: '#22c55e' },
            { label: 'Cancelled', value: merged.filter(b => b.status === 'cancelled').length, color: '#f59e0b' },
          ].map(s => (
            <div key={s.label} style={{ ...CARD, padding: '20px 22px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, margin: '0 0 8px' }}>
                <span style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: s.color, flexShrink: 0 }} />
                <p style={{ fontSize: 12, color: '#475569', fontWeight: 600, margin: 0, letterSpacing: '0.2px' }}>{s.label}</p>
              </div>
              <p style={{ fontSize: 26, fontWeight: 700, color: '#0f172a', margin: 0, letterSpacing: '-0.5px' }}>{s.value}</p>
            </div>
          ))}
        </div>

        {/* Booking link card */}
        <div style={{ ...CARD, padding: '20px 24px', marginBottom: 20, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0, flex: '1 1 240px' }}>
            <div style={{ width: 44, height: 44, borderRadius: 12, flexShrink: 0, background: '#17191c', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 12px rgba(23,25,28,0.25)' }}>
              <Link size={19} color="white" />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: '#0f172a', marginBottom: 3 }}>Your Booking Page</div>
              {/* One line, cut with an ellipsis, without the https:// — broken
                  "anywhere" inside a round pill it read as a jumble on a phone
                  (build-4 audit). Copy Link hands over the whole address. */}
              <div title={publicUrl} data-testid="booking-url" style={{ fontSize: 12, fontWeight: 600, color: '#17191c', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', backgroundColor: '#eceef1', padding: '3px 10px', borderRadius: 999, display: 'block', width: 'fit-content', maxWidth: '100%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{publicUrl.replace(/^https?:\/\//, '')}</div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button onClick={copyLink}
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '9px 16px', border: `1px solid ${copiedLink ? '#bbf7d0' : '#e2e8f0'}`, borderRadius: 9, backgroundColor: copiedLink ? '#f0fdf4' : 'white', color: copiedLink ? '#16a34a' : '#374151', fontSize: 13, fontWeight: 600, cursor: 'pointer', transition: 'all 0.15s' }}>
              {copiedLink ? <Check size={14} /> : <Copy size={14} />} {copiedLink ? 'Copied!' : 'Copy Link'}
            </button>
            {/* Not live yet: publish first, then open — the link opened onto
                "does not exist" or hung while the first publish waited. */}
            <a href={publicUrl} target="_blank" rel="noopener noreferrer" data-testid="open-booking-page"
              onClick={e => {
                if (pubState === 'published') return;
                e.preventDefault();
                const w = window.open('', '_blank');
                void publishNow().then(ok => {
                  if (ok && w) w.location.href = publicUrl;
                  else { w?.close(); if (!ok) addNotification('The booking page is not published yet — see the message under the link.', 'error'); }
                });
              }}
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '9px 16px', border: 'none', borderRadius: 9, backgroundColor: '#17191c', color: 'white', fontSize: 13, fontWeight: 600, cursor: 'pointer', textDecoration: 'none', boxShadow: '0 1px 2px rgba(16,24,40,0.08)' }}>
              Open Page
            </a>
          </div>
        </div>

        {/* Publish state */}
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 14, fontSize: 12.5, fontWeight: 600, color: pubState === 'published' ? '#16a34a' : pubState === 'local' || pubState === 'refused' ? '#b45309' : '#64748b' }}>
          <CloudUpload size={14} />
          {pubState === 'saving' ? 'Publishing booking page… The link above works once this says it is live.'
            : pubState === 'published' ? 'Booking page live — visitors see your latest settings, and their bookings appear here automatically.'
            : pubState === 'local' ? 'Sign in again to publish the booking page — until then the link above does not work.'
            /* The server's own reason ("taken by another workspace", "lowercase
               letters only"): the old fixed text blamed the session or the
               deployment for every refusal, neither of which the owner could fix. */
            : pubState === 'refused' ? <>
                <span>Not published, so the link above does not work yet: {pubError}</span>
                {tab !== 'page' && (
                  <button onClick={() => setTab('page')} style={{ border: 'none', background: 'none', padding: 0, color: '#17191c', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer', fontSize: 12.5 }}>
                    Change the link
                  </button>
                )}
              </>
            : ''}
        </div>

        {/* Tabs */}
        <div style={{ display: 'flex', flexWrap: 'wrap', backgroundColor: '#f1f5f9', borderRadius: 10, padding: 4, gap: 2, marginBottom: 20 }}>
          {([['bookings', 'Bookings', <Calendar size={14} />], ['page', 'Booking pages', <LayoutTemplate size={14} />], ['types', 'Event Types', <Layers size={14} />], ['availability', 'Availability', <Clock size={14} />], ['automations', 'Automations', <Zap size={14} />], ['settings', 'Settings', <Settings size={14} />]] as const).map(([id, label, icon]) => (
            <button key={id} onClick={() => setTab(id)}
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', border: 'none', borderRadius: 8, backgroundColor: tab === id ? 'white' : 'transparent', color: tab === id ? '#17191c' : '#64748b', fontSize: 13, fontWeight: 600, cursor: 'pointer', boxShadow: tab === id ? '0 1px 3px rgba(16,24,40,0.08)' : 'none', transition: 'all 0.15s' }}>
              {icon} {label}
            </button>
          ))}
        </div>

        {/* ── Booking page: the same editor the AI Autopilot wizard shows ──
            Its own publishing is off here: this screen already publishes
            every change to the schedule (the effect above), and two
            publishers racing each other would only double the requests. */}
        {/* Several pages since 2026-11-15: the main one, and each business workspace's (BookingPages.tsx). */}
        {tab === 'page' && <BookingPages />}

        {/* ── Bookings Tab ── */}
        {tab === 'bookings' && (
          <div style={{ ...CARD, overflow: 'hidden' }}>
            <div style={{ padding: '16px 22px', borderBottom: '1px solid #f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {(['all', 'confirmed', 'completed', 'cancelled'] as const).map(f => (
                  <button key={f} onClick={() => setBookingFilter(f)}
                    style={{ padding: '5px 14px', borderRadius: 999, border: `1px solid ${bookingFilter === f ? '#17191c' : '#e2e8f0'}`, backgroundColor: bookingFilter === f ? '#17191c' : 'white', color: bookingFilter === f ? 'white' : '#64748b', fontSize: 12, cursor: 'pointer', textTransform: 'capitalize', fontWeight: 600, transition: 'all 0.12s' }}>
                    {f}
                  </button>
                ))}
              </div>
              <span style={{ fontSize: 12, color: '#94a3b8', fontWeight: 500 }}>{filteredBookings.length} {filteredBookings.length === 1 ? 'booking' : 'bookings'}</span>
            </div>

            {filteredBookings.length === 0 ? (
              <div style={{ padding: '56px 20px', textAlign: 'center' }}>
                <div style={{ width: 64, height: 64, borderRadius: 16, backgroundColor: '#eceef1', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
                  <Calendar size={28} color="#17191c" />
                </div>
                <p style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 700, color: '#0f172a' }}>No bookings yet</p>
                <p style={{ margin: '0 0 18px', fontSize: 13, color: '#94a3b8' }}>Share your booking page to start receiving meetings.</p>
                <button onClick={copyLink}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 16px', backgroundColor: '#17191c', color: 'white', border: 'none', borderRadius: 9, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                  <Copy size={14} /> Copy Booking Link
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {filteredBookings.map((booking, i) => {
                  const sc = statusColors[booking.status] ?? { bg: '#f8fafc', color: '#64748b' };
                  const isPast = booking.slotDate < new Date().toISOString().split('T')[0];
                  return (
                    <div key={booking.id}
                      style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '15px 22px', borderBottom: i < filteredBookings.length - 1 ? '1px solid #f1f5f9' : 'none', opacity: isPast && booking.status === 'confirmed' ? 0.6 : 1, transition: 'background 0.12s' }}
                      onMouseEnter={e => { e.currentTarget.style.backgroundColor = '#f8fafc'; }}
                      onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'transparent'; }}>
                      <div style={{ width: 40, height: 40, borderRadius: '50%', background: '#17191c', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontSize: 15, fontWeight: 700, flexShrink: 0, boxShadow: '0 2px 6px rgba(23,25,28,0.25)' }}>
                        {booking.guestName.charAt(0).toUpperCase()}
                      </div>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 14, fontWeight: 600, color: '#0f172a', marginBottom: 2 }}>{booking.guestName}</div>
                        <div style={{ fontSize: 12, color: '#94a3b8' }}>{booking.guestEmail}</div>
                      </div>
                      <div style={{ textAlign: 'center' }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: '#475569' }}>{fmtBookingTime(booking.slotDate, booking.slotTime)}</div>
                        <div style={{ fontSize: 11, color: '#94a3b8' }}>{booking.eventTypeName ? `${booking.eventTypeName} · ` : ''}{booking.duration ?? schedule.duration} min{booking.remote ? ' · 🌐 via booking page' : ''}</div>
                      </div>
                      <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 11, fontWeight: 600, backgroundColor: sc.bg, color: sc.color, textTransform: 'capitalize' }}>{booking.status}</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {booking.status === 'confirmed' && (
                          <button onClick={() => setBookingStatus(booking, 'completed')}
                            style={{ padding: '6px 12px', fontSize: 11, fontWeight: 600, border: '1px solid #bbf7d0', borderRadius: 9, backgroundColor: '#f0fdf4', color: '#16a34a', cursor: 'pointer' }}>
                            Complete
                          </button>
                        )}
                        {booking.status !== 'cancelled' && (
                          <button onClick={() => setBookingStatus(booking, 'cancelled')}
                            style={{ padding: '6px 12px', fontSize: 11, fontWeight: 600, border: '1px solid #fecaca', borderRadius: 9, backgroundColor: '#fef2f2', color: '#dc2626', cursor: 'pointer' }}>
                            Cancel
                          </button>
                        )}
                        <button onClick={() => void removeBooking(booking)}
                          title={booking.status === 'cancelled' ? 'Delete this booking' : 'Cancel this booking'} aria-label={booking.status === 'cancelled' ? 'Delete this booking' : 'Cancel this booking'}
                          style={{ padding: 7, border: '1px solid #e2e8f0', borderRadius: 9, backgroundColor: 'white', cursor: 'pointer', display: 'flex' }}>
                          <Trash2 size={13} color="#94a3b8" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ── Event Types Tab ── */}
        {tab === 'types' && (
          <div style={{ ...CARD, padding: 24 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#0f172a' }}>Event Types</h3>
              <button onClick={addEventType} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', backgroundColor: '#17191c', color: 'white', border: 'none', borderRadius: 9, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                <Plus size={14} /> New Event Type
              </button>
            </div>
            <p style={{ margin: '0 0 18px', fontSize: 13, color: '#64748b' }}>Different meetings visitors can book — like Calendly. With 2+ types, the booking page shows a picker first.</p>
            {eventTypes.length === 0 && (
              <div style={{ padding: '32px 20px', textAlign: 'center', border: '2px dashed #e2e8f0', borderRadius: 12, color: '#94a3b8', fontSize: 13.5 }}>
                No event types yet — visitors book your default "{schedule.title}" ({schedule.duration} min). Add types like "15-min intro" or "60-min strategy call".
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {eventTypes.map(et => (
                <div key={et.id} style={{ border: '1px solid #e6e9f0', borderRadius: 14, padding: 18 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(160px, 100%), 1fr))', gap: 12, alignItems: 'end', marginBottom: 12 }}>
                    <div>
                      <label style={LABEL}>Name</label>
                      <input value={et.name} onChange={e => patchEventType(et.id, { name: e.target.value })} style={INPUT} />
                    </div>
                    <div>
                      <label style={LABEL}>Duration</label>
                      <select value={et.duration} onChange={e => patchEventType(et.id, { duration: Number(e.target.value) })} style={{ ...INPUT, cursor: 'pointer' }}>
                        {DURATION_OPTIONS.map(d => <option key={d} value={d}>{d} min</option>)}
                      </select>
                    </div>
                    <div>
                      <label style={LABEL}>Color</label>
                      <div style={{ display: 'flex', gap: 5 }}>
                        {ET_COLORS.map(c => (
                          <button key={c} onClick={() => patchEventType(et.id, { color: c })}
                            style={{ width: 24, height: 24, borderRadius: 999, background: c, border: et.color === c ? '3px solid #94a3b8' : '3px solid transparent', cursor: 'pointer', padding: 0 }} />
                        ))}
                      </div>
                    </div>
                    <button onClick={() => removeEventType(et.id)} title="Delete" style={{ padding: 9, border: '1px solid #fecaca', borderRadius: 9, backgroundColor: '#fef2f2', cursor: 'pointer', display: 'flex' }}>
                      <Trash2 size={14} color="#dc2626" />
                    </button>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <div>
                      <label style={LABEL}>Description (shown on booking page)</label>
                      <input value={et.description} onChange={e => patchEventType(et.id, { description: e.target.value })} placeholder="Quick intro call to see if we're a fit" style={INPUT} />
                    </div>
                    <div>
                      <label style={LABEL}>Location / meeting link</label>
                      <input value={et.location} onChange={e => patchEventType(et.id, { location: e.target.value })} placeholder="Zoom / Google Meet link" style={INPUT} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── Automations Tab ── */}
        {tab === 'automations' && (
          <div style={{ ...CARD, padding: 24 }}>
            <h3 style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 700, color: '#0f172a' }}>Automations</h3>
            <p style={{ margin: '0 0 20px', fontSize: 13, color: '#64748b' }}>Emails go from your mailbox in Settings → Email & SMS. With no mailbox connected, nothing is sent — the booking still stands.</p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {/* Confirmation */}
              <div style={{ border: '1px solid #e6e9f0', borderRadius: 14, padding: 18, display: 'flex', alignItems: 'center', gap: 14 }}>
                <Mail size={18} color="#16a34a" style={{ flexShrink: 0 }} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a', marginBottom: 2 }}>Booking confirmation email</div>
                  <div style={{ fontSize: 12.5, color: '#64748b' }}>Sent to the guest immediately, with reschedule & cancel links.</div>
                </div>
                <button onClick={() => setAuto({ confirmEmail: !auto.confirmEmail })}
                  style={{ width: 40, height: 22, borderRadius: 999, backgroundColor: auto.confirmEmail ? '#17191c' : '#e2e8f0', border: 'none', cursor: 'pointer', position: 'relative', flexShrink: 0, padding: 0 }}>
                  <div style={{ width: 18, height: 18, borderRadius: '50%', backgroundColor: 'white', position: 'absolute', top: 2, left: auto.confirmEmail ? 20 : 2, transition: 'left 0.2s' }} />
                </button>
              </div>

              {/* Owner notify */}
              <div style={{ border: '1px solid #e6e9f0', borderRadius: 14, padding: 18 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: auto.ownerNotify ? 12 : 0 }}>
                  <Mail size={18} color="#0ea5e9" style={{ flexShrink: 0 }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a', marginBottom: 2 }}>Notify me of new bookings & cancellations</div>
                    <div style={{ fontSize: 12.5, color: '#64748b' }}>An email lands in your inbox the moment a visitor books.</div>
                  </div>
                  <button onClick={() => setAuto({ ownerNotify: !auto.ownerNotify })}
                    style={{ width: 40, height: 22, borderRadius: 999, backgroundColor: auto.ownerNotify ? '#17191c' : '#e2e8f0', border: 'none', cursor: 'pointer', position: 'relative', flexShrink: 0, padding: 0 }}>
                    <div style={{ width: 18, height: 18, borderRadius: '50%', backgroundColor: 'white', position: 'absolute', top: 2, left: auto.ownerNotify ? 20 : 2, transition: 'left 0.2s' }} />
                  </button>
                </div>
                {auto.ownerNotify && (
                  <input value={auto.ownerEmail} onChange={e => setAuto({ ownerEmail: e.target.value })} placeholder="Blank = your account email" style={{ ...INPUT, maxWidth: 320 }} />
                )}
              </div>

              {/* Reminder */}
              <div style={{ border: '1px solid #e6e9f0', borderRadius: 14, padding: 18 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: auto.reminderEmail ? 12 : 0 }}>
                  <Clock size={18} color="#f59e0b" style={{ flexShrink: 0 }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a', marginBottom: 2 }}>Reminder before the meeting</div>
                    <div style={{ fontSize: 12.5, color: '#64748b' }}>An email to the guest before the meeting, from your mailbox, with reschedule & cancel links. Not sent for a booking made inside that window — its confirmation has just gone.</div>
                  </div>
                  <button onClick={() => setAuto({ reminderEmail: !auto.reminderEmail })}
                    style={{ width: 40, height: 22, borderRadius: 999, backgroundColor: auto.reminderEmail ? '#17191c' : '#e2e8f0', border: 'none', cursor: 'pointer', position: 'relative', flexShrink: 0, padding: 0 }}>
                    <div style={{ width: 18, height: 18, borderRadius: '50%', backgroundColor: 'white', position: 'absolute', top: 2, left: auto.reminderEmail ? 20 : 2, transition: 'left 0.2s' }} />
                  </button>
                </div>
                {auto.reminderEmail && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                    <div>
                      <label style={LABEL}>Send reminder</label>
                      <select value={auto.reminderMinutes} onChange={e => setAuto({ reminderMinutes: Number(e.target.value) })} style={{ ...INPUT, width: 200, cursor: 'pointer' }}>
                        {[15, 30, 60, 120, 240, 1440, 2880].map(m => <option key={m} value={m}>{m < 60 ? `${m} minutes` : m === 1440 ? '24 hours' : m === 2880 ? '2 days' : `${m / 60} hours`} before</option>)}
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {/* Text reminders — the sender, not a switch */}
              <SmsSenderCard />

              {/* Follow-up */}
              <div style={{ border: '1px solid #e6e9f0', borderRadius: 14, padding: 18 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: auto.followupEmail ? 12 : 0 }}>
                  <Check size={18} color="#8b5cf6" style={{ flexShrink: 0 }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a', marginBottom: 2 }}>Follow-up email after the meeting</div>
                    <div style={{ fontSize: 12.5, color: '#64748b' }}>Not sent yet — this setting is saved, but no follow-up goes out today.</div>
                  </div>
                  <button onClick={() => setAuto({ followupEmail: !auto.followupEmail })}
                    style={{ width: 40, height: 22, borderRadius: 999, backgroundColor: auto.followupEmail ? '#17191c' : '#e2e8f0', border: 'none', cursor: 'pointer', position: 'relative', flexShrink: 0, padding: 0 }}>
                    <div style={{ width: 18, height: 18, borderRadius: '50%', backgroundColor: 'white', position: 'absolute', top: 2, left: auto.followupEmail ? 20 : 2, transition: 'left 0.2s' }} />
                  </button>
                </div>
                {auto.followupEmail && (
                  <textarea value={auto.followupText} onChange={e => setAuto({ followupText: e.target.value })} rows={3}
                    placeholder="Thanks for meeting with us! If you have any questions or want to book a follow-up, just reply to this email."
                    style={{ ...INPUT, resize: 'vertical' }} />
                )}
              </div>

              <div style={{ padding: '13px 18px', backgroundColor: '#eceef1', borderRadius: 12, border: '1px solid #d5d8dd', fontSize: 12.5, color: '#475569', lineHeight: 1.55 }}>
                What is sent today: the guest's confirmation (with their reschedule and cancel link) and your notification, when somebody books, moves or cancels. Reminders and follow-ups are not sent yet; the switches are kept so nothing you set is lost.
              </div>
            </div>
          </div>
        )}

        {/* ── Availability Tab ── */}
        {tab === 'availability' && (
          <div style={{ ...CARD, padding: 24 }}>
            <h3 style={{ margin: '0 0 20px', fontSize: 16, fontWeight: 700, color: '#0f172a', letterSpacing: '-0.2px' }}>Weekly Availability</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {DAYS.map(day => {
                const avail = schedule.weekly[day];
                return (
                  <div key={day} style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 16, padding: '14px 18px', backgroundColor: 'white', borderRadius: 12, border: `1px solid ${avail.enabled ? '#d5d8dd' : '#e6e9f0'}`, boxShadow: avail.enabled ? '0 1px 2px rgba(23,25,28,0.06)' : '0 1px 2px rgba(16,24,40,0.03)', transition: 'all 0.15s' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: 140 }}>
                      <button onClick={() => updateDay(day, { enabled: !avail.enabled })}
                        style={{ width: 36, height: 20, borderRadius: 999, backgroundColor: avail.enabled ? '#17191c' : '#e2e8f0', border: 'none', cursor: 'pointer', position: 'relative', transition: 'background 0.2s', flexShrink: 0, padding: 0 }}>
                        <div style={{ width: 16, height: 16, borderRadius: '50%', backgroundColor: 'white', position: 'absolute', top: 2, left: avail.enabled ? 18 : 2, transition: 'left 0.2s', boxShadow: '0 1px 3px rgba(16,24,40,0.25)' }} />
                      </button>
                      <span style={{ fontSize: 13, fontWeight: 600, color: avail.enabled ? '#0f172a' : '#94a3b8' }}>{DAY_LABELS[day]}</span>
                    </div>
                    {avail.enabled ? (
                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, minWidth: 0 }}>
                        <select value={avail.from} onChange={e => updateDay(day, { from: e.target.value })}
                          style={{ padding: '7px 10px', border: '1px solid #e2e8f0', borderRadius: 9, fontSize: 13, color: '#475569', outline: 'none', cursor: 'pointer', backgroundColor: 'white', fontWeight: 500 }}>
                          {TIME_OPTIONS.map(t => <option key={t} value={t}>{t}</option>)}
                        </select>
                        <span style={{ fontSize: 12, color: '#94a3b8', fontWeight: 500 }}>to</span>
                        <select value={avail.to} onChange={e => updateDay(day, { to: e.target.value })}
                          style={{ padding: '7px 10px', border: '1px solid #e2e8f0', borderRadius: 9, fontSize: 13, color: '#475569', outline: 'none', cursor: 'pointer', backgroundColor: 'white', fontWeight: 500 }}>
                          {TIME_OPTIONS.filter(t => t > avail.from).map(t => <option key={t} value={t}>{t}</option>)}
                        </select>
                        {(avail.breaks ?? []).length < 4 && (
                          <button type="button"
                            onClick={() => {
                              /* A first guess inside the day's hours: lunch if it fits
                                 and is free, otherwise the hour after the last break. */
                              const list = avail.breaks ?? [];
                              const lunch = avail.from <= '12:00' && avail.to >= '13:00' && !list.some(b => b.from < '13:00' && b.to > '12:00');
                              const start = lunch ? '12:00' : (list[list.length - 1]?.to ?? avail.from);
                              const at = TIME_OPTIONS.indexOf(start);
                              const end = lunch ? '13:00' : (TIME_OPTIONS[at + 2] && TIME_OPTIONS[at + 2] <= avail.to ? TIME_OPTIONS[at + 2] : avail.to);
                              updateDay(day, { breaks: [...list, { from: start, to: end }] });
                            }}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap', padding: '6px 10px', border: '1px dashed #cbd5e1', borderRadius: 9, background: 'white', fontSize: 12, color: '#475569', cursor: 'pointer', fontWeight: 600 }}>
                            <Plus size={12} /> Add break
                          </button>
                        )}
                      </div>
                    ) : (
                      <span style={{ fontSize: 12, fontWeight: 600, color: '#94a3b8', backgroundColor: '#f1f5f9', padding: '3px 10px', borderRadius: 999 }}>Unavailable</span>
                    )}
                    {avail.enabled && (avail.breaks ?? []).length > 0 && (
                      <div style={{ flexBasis: '100%', display: 'flex', flexDirection: 'column', gap: 6, paddingLeft: 0 }}>
                        {(avail.breaks ?? []).map((b, i) => {
                          const setBreak = (patch: Partial<{ from: string; to: string }>) =>
                            updateDay(day, { breaks: (avail.breaks ?? []).map((x, n) => (n === i ? { ...x, ...patch } : x)) });
                          const outside = b.from < avail.from || b.to > avail.to || b.to <= b.from;
                          return (
                            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12, color: '#475569' }}>
                              <span style={{ fontWeight: 600, minWidth: 64 }}>Break</span>
                              <select aria-label={`${DAY_LABELS[day]} break ${i + 1} from`} value={b.from} onChange={e => setBreak({ from: e.target.value })}
                                style={{ padding: '6px 8px', border: '1px solid #e2e8f0', borderRadius: 9, fontSize: 12, color: '#475569', background: 'white' }}>
                                {TIME_OPTIONS.map(t => <option key={t} value={t}>{t}</option>)}
                              </select>
                              <span style={{ color: '#94a3b8' }}>to</span>
                              <select aria-label={`${DAY_LABELS[day]} break ${i + 1} to`} value={b.to} onChange={e => setBreak({ to: e.target.value })}
                                style={{ padding: '6px 8px', border: '1px solid #e2e8f0', borderRadius: 9, fontSize: 12, color: '#475569', background: 'white' }}>
                                {TIME_OPTIONS.filter(t => t > b.from).map(t => <option key={t} value={t}>{t}</option>)}
                              </select>
                              <button type="button" aria-label="Remove break" onClick={() => updateDay(day, { breaks: (avail.breaks ?? []).filter((_, n) => n !== i) })}
                                style={{ display: 'inline-flex', padding: 6, border: '1px solid #e2e8f0', borderRadius: 8, background: 'white', cursor: 'pointer', color: '#64748b' }}>
                                <Trash2 size={12} />
                              </button>
                              {outside && <span style={{ color: '#b45309' }}>Outside this day's hours, so it has no effect.</span>}
                            </div>
                          );
                        })}
                        <span style={{ fontSize: 11.5, color: '#94a3b8' }}>No one can book during a break. Slots start again when it ends.</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div style={{ marginTop: 24, padding: '16px 20px', backgroundColor: '#eceef1', borderRadius: 12, border: '1px solid #d5d8dd', display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <Globe size={16} color="#17191c" style={{ flexShrink: 0, marginTop: 1 }} />
              {/* minWidth 0: a zone name is long, and without it the select set
                  the box's width and pushed a phone's page sideways. */}
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 13, color: '#0f172a', fontWeight: 600, marginBottom: 3 }}>Timezone</div>
                <select data-field="booking.timezone" value={schedule.timezone} onChange={e => updateSchedule({ timezone: e.target.value })}
                  style={{ marginTop: 4, padding: '7px 10px', border: '1px solid #e2e8f0', borderRadius: 9, fontSize: 13, color: '#0f172a', background: '#fff', maxWidth: '100%' }}>
                  {allZones(schedule.timezone).map(z => <option key={z} value={z}>{z.replace(/_/g, ' ')} ({offsetLabel(Date.now(), z)})</option>)}
                </select>
                <div style={{ fontSize: 13, color: '#475569', marginTop: 6 }}>Your hours above are in this zone. Visitors anywhere see them converted to their own time.</div>
              </div>
            </div>
          </div>
        )}

        {/* ── Settings Tab ── */}
        {tab === 'settings' && (
          <div style={{ ...CARD, padding: 24 }}>
            <h3 style={{ margin: '0 0 20px', fontSize: 16, fontWeight: 700, color: '#0f172a', letterSpacing: '-0.2px' }}>Meeting Settings</h3>
            {/* One column on a phone: two fixed halves were wider than the
                screen once the booking link's copy button was in one. */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: 20 }}>

              <div>
                <label style={LABEL}>Meeting Title</label>
                <input value={schedule.title} onChange={e => updateSchedule({ title: e.target.value })}
                  style={INPUT} />
              </div>

              <div>
                <label style={LABEL}>Your booking link</label>
                <div style={{ display: 'flex', alignItems: 'center', border: '1px solid #e2e8f0', borderRadius: 9, overflow: 'hidden', backgroundColor: 'white' }}>
                  <span style={{ padding: '9px 10px', backgroundColor: '#f8fafc', fontSize: 12, color: '#94a3b8', borderRight: '1px solid #e2e8f0', whiteSpace: 'nowrap', fontWeight: 500 }}>/book/</span>
                  <input
                    data-field="booking.slug"
                    value={schedule.slug}
                    /* Only what a URL can carry, and only while typing — the
                       tidy-up happens on blur so a hyphen you are halfway
                       through typing is not eaten under the cursor. */
                    onChange={e => updateSchedule({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })}
                    onBlur={e => {
                      const clean = e.target.value.replace(/-+/g, '-').replace(/^-+|-+$/g, '');
                      /* Never empty. An empty slug is /book/ with nothing after
                         it, which is not this page — it is whatever the bare
                         address resolves to. */
                      updateSchedule({ slug: clean || 'meeting' });
                    }}
                    placeholder="meeting"
                    style={{ flex: 1, minWidth: 0, padding: '9px 12px', border: 'none', fontSize: 13, outline: 'none', color: '#0f172a', fontFamily: 'inherit' }} />
                  <button
                    onClick={() => {
                      const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
                      void navigator.clipboard?.writeText(`${window.location.origin}${base}/book/${schedule.slug}`).catch(() => {});
                      addNotification('Booking link copied.', 'success');
                    }}
                    title="Copy the whole link"
                    style={{ padding: '9px 11px', border: 'none', borderLeft: '1px solid #e2e8f0', background: '#f8fafc', cursor: 'pointer', color: '#64748b', display: 'flex' }}>
                    <Copy size={14} />
                  </button>
                </div>
                <p style={{ margin: '5px 0 0', fontSize: 11.5, color: '#94a3b8', lineHeight: 1.5 }}>
                  Anything you like — <strong>/book/{schedule.slug || 'meeting'}</strong>. Change it whenever
                  you want, but links you have already sent out will stop working.
                </p>
              </div>

              <div>
                <label style={LABEL}>Meeting Duration</label>
                <select value={schedule.duration} onChange={e => updateSchedule({ duration: Number(e.target.value) })}
                  style={{ ...INPUT, cursor: 'pointer' }}>
                  {DURATION_OPTIONS.map(d => <option key={d} value={d}>{d} minutes</option>)}
                </select>
              </div>

              <div>
                <label style={LABEL}>Daily Booking Limit</label>
                {/* Clamped, not merely advised. min/max on the element are a hint the
                    browser can ignore; a negative value here made isDayAvailable
                    compare `0 < -5` for every date, so the public booking page
                    silently showed no availability at all. */}
                <input type="number" min="1" max="50" value={schedule.dailyLimit}
                  onChange={e => {
                    const n = Math.floor(Number(e.target.value));
                    updateSchedule({ dailyLimit: Number.isFinite(n) ? Math.min(50, Math.max(1, n)) : 1 });
                  }}
                  style={INPUT} />
              </div>

              <div>
                <label style={LABEL}>Minimum Notice</label>
                <select value={schedule.minNoticeMin ?? 120} onChange={e => updateSchedule({ minNoticeMin: Number(e.target.value) })}
                  style={{ ...INPUT, cursor: 'pointer' }}>
                  {/* Up to a week: a business that needs two days to prepare was capped at 24 hours (AppSumo review, 2026-11). */}
                  {[0, 30, 60, 120, 240, 480, 1440, 2880, 4320, 10080].map(m => <option key={m} value={m}>{m === 0 ? 'No minimum' : m < 60 ? `${m} minutes` : m === 10080 ? '1 week' : `${m / 60} hours`}</option>)}
                </select>
              </div>

              <div>
                <label style={LABEL}>Booking Window (days ahead)</label>
                <select value={schedule.windowDays ?? 60} onChange={e => updateSchedule({ windowDays: Number(e.target.value) })}
                  style={{ ...INPUT, cursor: 'pointer' }}>
                  {[7, 14, 30, 60, 90, 180, 365].map(d => <option key={d} value={d}>{d} days</option>)}
                </select>
              </div>

              <div>
                <label style={LABEL}>Buffer Before (min)</label>
                <select value={schedule.bufferBefore} onChange={e => updateSchedule({ bufferBefore: Number(e.target.value) })}
                  style={{ ...INPUT, cursor: 'pointer' }}>
                  {BUFFER_OPTIONS.map(b => <option key={b} value={b}>{b === 0 ? 'No buffer' : `${b} minutes`}</option>)}
                </select>
              </div>

              <div>
                <label style={LABEL}>Buffer After (min)</label>
                <select value={schedule.bufferAfter} onChange={e => updateSchedule({ bufferAfter: Number(e.target.value) })}
                  style={{ ...INPUT, cursor: 'pointer' }}>
                  {BUFFER_OPTIONS.map(b => <option key={b} value={b}>{b === 0 ? 'No buffer' : `${b} minutes`}</option>)}
                </select>
              </div>

              <div style={{ gridColumn: '1 / -1' }}>
                <label style={LABEL}>Meeting Location / Link</label>
                <input value={schedule.location} onChange={e => updateSchedule({ location: e.target.value })} placeholder="Zoom link, Google Meet, or address..."
                  style={INPUT} />
              </div>

              <div style={{ gridColumn: '1 / -1' }}>
                <label style={LABEL}>Picture (shown across the top of the booking page)</label>
                <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <input value={(schedule.imageUrl ?? '').startsWith('data:') ? '' : (schedule.imageUrl ?? '')}
                      onChange={e => updateSchedule({ imageUrl: e.target.value })}
                      placeholder="Link to a photo — of you, the premises, or the work"
                      style={INPUT} />
                    <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 13px', border: '1px solid #e2e8f0', borderRadius: 8, background: '#fff', fontSize: 12.5, fontWeight: 600, color: '#17191c', cursor: 'pointer' }}>
                        <Upload size={13} /> Upload
                        <input type="file" accept="image/*" hidden
                          onChange={e => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (!f) return;
                            /* Capped, and said with the number. The whole config
                               travels as one JSON blob to the public endpoint, so
                               a four-megabyte photo makes the booking page slow
                               for every visitor rather than just this one. */
                            if (f.size > 520_000) {
                              addNotification(`That image is ${Math.round(f.size / 1024)}KB. Keep it under 500KB, or paste a link to it instead — every visitor downloads it.`, 'error');
                              return;
                            }
                            const r = new FileReader();
                            r.onload = () => updateSchedule({ imageUrl: String(r.result ?? '') });
                            r.onerror = () => addNotification('That image could not be read.', 'error');
                            r.readAsDataURL(f);
                          }} />
                      </label>
                      {schedule.imageUrl && (
                        <button onClick={() => updateSchedule({ imageUrl: '' })}
                          style={{ padding: '7px 12px', border: '1px solid #e2e8f0', borderRadius: 8, background: '#fff', fontSize: 12.5, fontWeight: 600, color: '#dc2626', cursor: 'pointer' }}>
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                  {schedule.imageUrl && (
                    <img src={schedule.imageUrl} alt="" style={{ width: 132, height: 84, objectFit: 'cover', borderRadius: 10, border: '1px solid #e2e8f0', flexShrink: 0 }} />
                  )}
                </div>
              </div>

              <div style={{ gridColumn: '1 / -1' }}>
                <label style={LABEL}>Intro Video — YouTube URL (shown on booking page)</label>
                <input value={schedule.videoUrl ?? ''} onChange={e => updateSchedule({ videoUrl: e.target.value })} placeholder="https://www.youtube.com/watch?v=…  (a short welcome video builds trust)"
                  style={INPUT} />
              </div>

              <div style={{ gridColumn: '1 / -1' }}>
                <label style={LABEL}>Description (shown on booking page)</label>
                <textarea value={schedule.description} onChange={e => updateSchedule({ description: e.target.value })} rows={3}
                  style={{ ...INPUT, resize: 'vertical' }} />
              </div>
            </div>

            <div style={{ marginTop: 20, padding: '13px 18px', backgroundColor: '#f0fdf4', borderRadius: 12, border: '1px solid #bbf7d0', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Check size={15} color="#16a34a" style={{ flexShrink: 0 }} />
              <p style={{ margin: 0, fontSize: 13, color: '#16a34a', fontWeight: 600 }}>Settings auto-save as you type</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The workspace's SMS sender, as this screen may know it: set or not set.
 *
 * ── What was here ──
 *
 * An "Also send SMS" switch with its own Twilio Account SID, auth token and
 * sending number. They were kept in `crm_schedule` — localStorage, synced in
 * plain text to the database — and resent with every publish into the booking
 * page's private blob. Nothing ever sent a text with them: the switch was not
 * read by anything on the server, and every SMS that does go out (Autopilot's
 * appointment reminders, an automation's text step) uses the workspace's own
 * sender, encrypted in `crm_sms_config`.
 *
 * ── What is here now ──
 *
 * That sender, through the same server action as Settings → Email & SMS: the
 * boxes post to `sms-send.php save`, which is session- and workspace-checked
 * and encrypts what it is given, and are emptied once it has. The screen is
 * told only whether a sender is saved and checked — never a value, not even
 * a tail. Blank boxes on save keep what is stored, and any save clears the
 * checked stamp, as everywhere else a credential is kept.
 *
 * No switch claims that a text goes out from here, because none does.
 */
function SmsSenderCard() {
  const [st, setSt] = useState<{ reachable: boolean; sms: SmsStatus | null } | null>(null);
  const [sid, setSid] = useState('');
  const [token, setToken] = useState('');
  const [from, setFrom] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = async () => {
    const r = await fetchSmsState();
    setSt(r);
    if (r.sms?.fromNumber) setFrom(f => f || r.sms!.fromNumber);
  };
  useEffect(() => { void load(); }, []);

  const set = !!st?.sms?.hasCredentials;
  const save = async () => {
    setBusy(true); setNote(null);
    const r = await saveSmsConfig({ accountSid: sid.trim(), authToken: token.trim(), fromNumber: from.trim() });
    setBusy(false);
    if (!r.success) { setNote({ ok: false, text: r.error ?? 'The sender could not be saved.' }); return; }
    /* Gone from the page the moment the server has them. */
    setSid(''); setToken('');
    setNote({ ok: true, text: 'Saved on the server. Check it with Test in Settings → Email & SMS before relying on it.' });
    await load();
  };

  const status = !st ? 'Checking…'
    : !st.reachable ? 'Could not ask the server whether a sender is saved.'
    : !set ? 'Not set — no texts can be sent from this workspace.'
    : st.sms?.verifiedAt ? `Set, and Twilio accepted it on ${new Date(st.sms.verifiedAt).toLocaleDateString()}.`
    : st.sms?.lastError ? `Set, but the last check failed: ${st.sms.lastError}`
    : 'Set, not checked yet.';
  const tone = !st || !st.reachable ? '#64748b' : !set ? '#b45309' : st.sms?.verifiedAt ? '#15803d' : st.sms?.lastError ? '#b42318' : '#64748b';

  return (
    <div style={{ border: '1px solid #e6e9f0', borderRadius: 14, padding: 18 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14, marginBottom: 12 }}>
        <MessageSquare size={18} color="#0d9488" style={{ flexShrink: 0, marginTop: 2 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a', marginBottom: 2 }}>SMS sender</div>
          <div style={{ fontSize: 12.5, color: '#64748b', lineHeight: 1.5 }}>
            The reminder above is not texted. When AI Autopilot is running for this workspace, it reminds a guest
            who left a phone number the day before, by text from this sender — the same one as Settings → Email &amp; SMS.
          </div>
          <div data-testid="sms-sender-status" style={{ fontSize: 12.5, fontWeight: 600, color: tone, marginTop: 8 }}>{status}</div>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(170px, 100%), 1fr))', gap: 10 }}>
        <div><label style={LABEL} htmlFor="sms-sid">Twilio Account SID</label>
          <input id="sms-sid" data-field="sms.accountSid" value={sid} onChange={e => setSid(e.target.value)} autoComplete="off"
            placeholder={set ? 'Saved — leave blank to keep' : 'AC…'} style={INPUT} /></div>
        <div><label style={LABEL} htmlFor="sms-token">Auth token</label>
          <input id="sms-token" data-field="sms.authToken" type="password" value={token} onChange={e => setToken(e.target.value)} autoComplete="new-password"
            placeholder={set ? 'Saved — leave blank to keep' : ''} style={INPUT} /></div>
        <div><label style={LABEL} htmlFor="sms-from">From number</label>
          <input id="sms-from" data-field="sms.from" value={from} onChange={e => setFrom(e.target.value)} placeholder="+15551234567" style={INPUT} /></div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12, flexWrap: 'wrap' }}>
        <button onClick={() => void save()} disabled={busy || (!sid.trim() && !token.trim() && from.trim() === (st?.sms?.fromNumber ?? ''))}
          style={{ padding: '8px 16px', borderRadius: 9, border: 'none', background: '#17191c', color: '#fff', fontSize: 13, fontWeight: 600, cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1 }}>
          {busy ? 'Saving…' : set ? 'Update sender' : 'Save sender'}
        </button>
        {note && <span role={note.ok ? 'status' : 'alert'} style={{ fontSize: 12.5, color: note.ok ? '#15803d' : '#b42318' }}>{note.text}</span>}
      </div>
    </div>
  );
}
