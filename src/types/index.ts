import type { ContentSource } from './provenance';
import type { BookingPoint } from '../../worker/src/lib/bookingContent';

export interface Contact {
  id: string;
  name: string;
  email: string;
  phone: string;
  status: 'lead' | 'prospect' | 'customer' | 'churned';
  tags: string[];
  source: string;
  createdAt: string;
  lastActivity: string;
  value: number;
  avatar?: string;
  firstName?: string;
  lastName?: string;
  company?: string;
  jobTitle?: string;
  linkedin?: string;
  twitter?: string;
  website?: string;
  address?: string;
  notes?: ContactNote[];
  tasks?: ContactTask[];
  activities?: ContactActivity[];
  customFields?: Record<string, string>;
  /** IANA timezone; when unset it is inferred from the phone number's country. */
  timezone?: string;
  assignedTo?: string;
  /** Explicit lifecycle stage; when unset the command center infers one. */
  lifecycle?: 'Subscriber' | 'Lead' | 'MQL' | 'SQL' | 'Opportunity' | 'Customer' | 'Evangelist';
}

export interface Conversation {
  id: string;
  contactId: string;
  contactName: string;
  channel: 'sms' | 'email' | 'call' | 'chat' | 'whatsapp';
  lastMessage: string;
  lastMessageTime: string;
  unread: number;
  status: 'open' | 'closed' | 'pending';
  messages: Message[];
}

export interface Message {
  id: string;
  content: string;
  sender: 'contact' | 'agent';
  timestamp: string;
  type: 'text' | 'email' | 'sms' | 'whatsapp';
}

export interface AppointmentReminder {
  /** ISO instant the reminder should fire. */
  at: string;
  channel: 'email';
  /** Minutes before the meeting, kept so the UI can label it. */
  minutesBefore: number;
  sentAt?: string;
}

export interface Appointment {
  id: string;
  title: string;
  contactId: string;
  contactName: string;
  /** Owner-timezone calendar date, YYYY-MM-DD. */
  date: string;
  /** Owner-timezone wall-clock time, 24h HH:MM. Older records may hold 12h. */
  time: string;
  duration: number;
  status: 'scheduled' | 'completed' | 'cancelled' | 'no-show';
  type: string;
  notes?: string;
  /** IANA zone the owner's calendar runs in. */
  ownerTimezone?: string;
  /** IANA zone the contact is in, so both sides see their own clock. */
  contactTimezone?: string;
  location?: string;
  eventTypeId?: string;
  reminders?: AppointmentReminder[];
  /** What happened, recorded when the meeting is closed out. */
  outcome?: string;
  cancelReason?: string;
  rescheduledFrom?: { date: string; time: string };
  createdAt?: string;
  /** Post-meeting follow-up actions already run, so they run once. */
  followUpDone?: boolean;
}

/**
 * Something the owner put in their own calendar.
 *
 * Distinct from an Appointment on purpose. An appointment is a meeting with
 * somebody — online or in person — and is what the public booking page creates.
 * An event is the owner's own working time: a follow-up to make, a block to
 * prepare, a reminder. Both appear on the calendar; only one of them is a
 * meeting, and conflating them would mean every personal reminder showed up as
 * a bookable meeting with a contact who does not exist.
 */
export interface CalendarEvent {
  id: string;
  title: string;
  /** Owner-timezone calendar date, YYYY-MM-DD. */
  date: string;
  /** Owner-timezone wall-clock time, 24h HH:MM. */
  time: string;
  duration: number;
  /** What kind of work this is, shown as the card's second line. */
  type: string;
  /**
   * Whether it takes the slot out of circulation.
   *
   * "Call the surveyor" does; "remember to send the quote" does not, and
   * treating every reminder as unavailable would empty the booking page.
   */
  busy: boolean;
  status: 'pending' | 'confirmed' | 'done' | 'cancelled';
  /** Optional link to whoever it concerns, so the card can show their face. */
  contactId?: string;
  contactName?: string;
  notes?: string;
  location?: string;
  colour?: string;
  createdAt: string;
}

export interface ContactActivity {
  id: string;
  type: 'email_sent' | 'email_opened' | 'note' | 'task_completed' | 'meeting' | 'tag_added' | 'stage_change' | 'form_submitted' | 'link_clicked' | 'call';
  description: string;
  timestamp: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface ContactNote {
  id: string;
  content: string;
  createdAt: string;
}

export interface ContactTask {
  id: string;
  title: string;
  dueDate: string;
  done: boolean;
  createdAt: string;
}

export interface DayAvailability {
  enabled: boolean;
  from: string;
  to: string;
  /** Unbookable times inside the hours, e.g. lunch (worker/src/lib/bookingTime.ts, openSegments). */
  breaks?: { from: string; to: string }[];
}

/** A bookable meeting type (Calendly-style event type). */
export interface EventType {
  id: string;
  name: string;
  duration: number;          // minutes
  description: string;
  location: string;          // Zoom/Meet link or address
  color: string;
}

/** Calendly-style workflow settings for the booking page. */
export interface SchedulingAutomations {
  confirmEmail: boolean;       // send guest a confirmation email on booking
  ownerNotify: boolean;        // notify the owner of new/cancelled bookings
  ownerEmail: string;
  reminderEmail: boolean;      // email reminder before the meeting
  reminderMinutes: number;     // how long before (minutes)
  /* No Twilio fields. The SID, auth token and sending number used to live here
     — in localStorage and, through sync, in plain text in the database — and
     no sender ever read them. Texts go from the workspace's sender, which is
     kept encrypted on the server (services/smsStore.ts); this screen only
     learns whether one is set. */
  followupEmail: boolean;      // thank-you email after the meeting
  followupText: string;
}

export interface ScheduleAvailability {
  userId: string;
  title: string;
  duration: number;
  bufferBefore: number;
  bufferAfter: number;
  dailyLimit: number;
  timezone: string;
  slug: string;
  description: string;
  location: string;
  /** Minimum notice before a slot can be booked (minutes). */
  minNoticeMin?: number;
  /** Rolling booking window (days into the future). */
  windowDays?: number;
  /** A short intro video on the booking page: a YouTube, Vimeo or Loom link (videoEmbedOf). */
  videoUrl?: string;
  /**
   * A picture across the top of the booking page — a photo of the person, the
   * premises, the work. A URL or a data: URI.
   *
   * Shown above the video when both are set: a still loads instantly and a
   * visitor decides whether to stay in about a second, which is less time than
   * an embed takes to appear.
   */
  imageUrl?: string;
  /** The host's own photo, round, beside their name — an upload (/api/booking-media.php). */
  photoUrl?: string;
  /** The business's logo at the top of the page — an upload. */
  logoUrl?: string;
  /** A short clip uploaded to the page (needs the VIDEO bucket); shown in place of `videoUrl` when both are set. */
  videoFileUrl?: string;
  /** Whose diary this is, as the page says it ("Dr Amira Lee"); the business name when empty. */
  hostName?: string;
  /**
   * What the visitor gets from the meeting, one line each — the page before
   * points had icons. Read as ticks (`pointsOf`); the editor now writes `points`.
   */
  bullets?: string[];
  /** The page's points: an icon from a fixed list, a bold line and a small line (at most eight). */
  points?: BookingPoint[];
  /** The heading over the points; "This call is for you if you want to:" when empty. */
  pointsTitle?: string;
  /** "What we can discuss" — short topics, ticked (at most eight). */
  discuss?: string[];
  /** Topic pills under the host (at most four). */
  tags?: string[];
  /** One line under the business's name in the header band. */
  tagline?: string;
  /** The host's role beside their name ("Founder"). */
  hostRole?: string;
  /** The page's colour, `#rrggbb`, over the theme's own; the theme's when empty. */
  accent?: string;
  /** The page's colour theme (BOOKING_THEMES); empty is the look pages had before themes ('light'). */
  theme?: string;
  /** Measured from the logo at upload: whether its ink is dark or light on a see-through ground, or it has its own. */
  logoTone?: 'dark' | 'light' | 'opaque' | '';
  /** The logo's width over its height. */
  logoRatio?: number;
  /** The owner's own customer's words — only ever typed by the owner; never filled in for them. */
  testimonial?: { quote: string; name: string; role: string; photoUrl: string } | null;
  /** Where "Need help?" goes: an email address or an https page. Not drawn when empty. */
  help?: string;
  /** Bookable meeting types; when present visitors pick one first. */
  eventTypes?: EventType[];
  automations?: SchedulingAutomations;
  weekly: {
    mon: DayAvailability;
    tue: DayAvailability;
    wed: DayAvailability;
    thu: DayAvailability;
    fri: DayAvailability;
    sat: DayAvailability;
    sun: DayAvailability;
  };
}

export interface Booking {
  id: string;
  slotDate: string;
  slotTime: string;
  guestName: string;
  guestEmail: string;
  guestPhone?: string;
  notes?: string;
  status: 'confirmed' | 'cancelled' | 'completed' | 'rescheduled';
  timezone: string;
  createdAt: string;
  appointmentId?: string;
  /** Which event type was booked (Calendly-style). */
  eventTypeId?: string;
  eventTypeName?: string;
  duration?: number;
  location?: string;
  /** Present when the booking lives on the server (cross-device). */
  remote?: boolean;
}

export interface FunnelBlock {
  id: string;
  type:
    | 'heading' | 'text' | 'image' | 'button' | 'form' | 'divider' | 'video' | 'countdown' | 'spacer'
    | 'hero' | 'features' | 'testimonials' | 'pricing' | 'columns' | 'cta' | 'stats' | 'faq' | 'navbar' | 'footer' | 'gallery';
  content: string;
  settings: {
    align?: 'left' | 'center' | 'right';
    size?: 'sm' | 'md' | 'lg' | 'xl';
    color?: string;
    bgColor?: string;
    bgGradient?: string;
    bgImage?: string;
    textColor?: string;
    url?: string;
    buttonText?: string;
    buttonColor?: string;
    buttonTextColor?: string;
    secondaryButtonText?: string;
    secondaryButtonUrl?: string;
    formFields?: { label: string; type: string; required: boolean }[];
    /**
     * The engagement form this block collects into.
     *
     * Empty means the block is a *drawing* of a form and says so rather than
     * pretending. That is not a small distinction: before this existed, a form
     * block on a page had no submit handler at all — a visitor filled it in,
     * pressed the button and nothing whatsoever happened, with no error and no
     * record anywhere. Every lead that page ever collected was lost.
     *
     * Binding it to a real form means the submission takes the same public
     * path the hosted form page takes: consent, the content gate, the contact,
     * the deal, and any automation listening for it.
     */
    formSlug?: string;
    redirectUrl?: string;
    imageUrl?: string;
    imageAlt?: string;
    padding?: number;
    fontWeight?: string;
    subheading?: string;
    subtitle?: string;
    minHeight?: number;
    overlay?: boolean;
    overlayOpacity?: number;
    columns?: number;
    iconColor?: string;
    imagePosition?: 'left' | 'right';
    listItems?: string[];
    layout?: string;
    borderRadius?: number;
    shadow?: boolean;
    fullWidth?: boolean;
    featureItems?: { icon: string; title: string; desc: string }[];
    /** `placeholder`: a slot for a real review the customer has not added yet — drawn as one, never as a review. */
    testimonialItems?: { quote: string; author: string; role: string; stars?: number; avatar?: string; placeholder?: boolean }[];
    pricingPlans?: { name: string; price: string; period: string; features: string[]; highlighted?: boolean; buttonText?: string }[];
    statItems?: { value: string; label: string; icon?: string }[];
    faqItems?: { q: string; a: string }[];
    galleryImages?: string[];
    navLogo?: string;
    /** An image to show instead of the `navLogo` text — the client's logo. */
    navLogoImage?: string;
    navLinks?: { label: string; url: string }[];
    footerColumns?: { heading: string; links: { label: string; url: string }[] }[];
    footerCopyright?: string;
    /** Small kicker/badge text shown above a section's heading, e.g. "WHY CHOOSE US". */
    eyebrow?: string;
    /**
     * Which generation of the shared renderer's styling the block is drawn in.
     * `modern` (inset rounded hero, pill nav, glassy cards; set by
     * shared/pageTemplates.ts) is opt-in per block so pages built before it
     * existed — some of them published — keep looking exactly as they did.
     */
    look?: 'modern';
  };
}

export interface FunnelStep {
  id: string;
  name: string;
  type: 'landing' | 'optin' | 'sales' | 'thankyou' | 'order' | 'webinar' | 'custom' | 'checkout' | 'upsell' | 'downsell' | 'survey';
  slug: string;
  blocks: FunnelBlock[];
  visitors: number;
  conversions: number;
}

export interface SubTask {
  id: string;
  title: string;
  done: boolean;
  assignedTo?: string;
  dueDate?: string;
  priority?: 'urgent' | 'high' | 'normal' | 'low';
  createdAt: string;
  /** Optional blocker note shown under the sub-task (e.g. "Waiting for sitemap"). */
  blocker?: string;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface DealActivity {
  id: string;
  text: string;
  timestamp: string;
}

export interface Deal {
  id: string;
  title: string;
  contactId: string;
  contactName: string;
  value: number;
  stage: string;
  probability: number;
  expectedClose: string;
  assignedTo: string;
  createdAt: string;
  priority?: 'urgent' | 'high' | 'normal' | 'low';
  labels?: { color: string; text: string }[];
  description?: string;
  checklist?: ChecklistItem[];
  activity?: DealActivity[];
  status?: 'active' | 'won' | 'lost';
  lostReason?: string;
  closedAt?: string;
  source?: string;
  lastStageChangedAt?: string;
  contactPhone?: string;
  contactEmail?: string;
  subtasks?: SubTask[];
  timeTracked?: number;
  relationships?: string[];
}

export interface Pipeline {
  id: string;
  name: string;
  stages: Stage[];
}

/** A task a deal should carry while it is sitting in a given stage. */
export interface StageTask {
  id: string;
  text: string;
}

export interface Stage {
  id: string;
  name: string;
  color: string;
  deals: Deal[];
  /**
   * What to do while a deal is here.
   *
   * A real relationship rather than a note in the stage name: a deal created in
   * this stage starts with these on its checklist, and the board can say how
   * many steps a column expects. Optional, because every pipeline that existed
   * before this was added has none.
   */
  playbook?: StageTask[];
}

export interface CampaignStep {
  id: string;
  day: number;
  waitUnit: 'hours' | 'days';
  subject: string;
  subjectB?: string;
  abTest: boolean;
  body: string;
  condition: string;
  /** The line an inbox shows after the subject. Optional: steps written before
   *  this existed have none, and falling back to the body's first words is what
   *  every mail client does anyway. */
  preheader?: string;
  /** What this email is for, in the writer's own words. A note to whoever is
   *  editing — never sent, never rendered into the message. */
  purpose?: string;
}

export interface Campaign {
  id: string;
  name: string;
  /** Set when a setup created this, never inferred from the name. */
  source?: ContentSource;
  description?: string;
  type: 'email' | 'sms' | 'sequence';
  status: 'draft' | 'active' | 'paused' | 'completed' | 'scheduled';
  goal?: string;
  audience?: string;
  /** When `audience` is 'list': which contact list, and its name at the time it was chosen. */
  audienceListId?: string;
  audienceListName?: string;
  fromName?: string;
  fromEmail?: string;
  replyTo?: string;
  openTracking?: boolean;
  clickTracking?: boolean;
  stopOnReply?: boolean;
  stopOnBounce?: boolean;
  sendDays?: string[];
  sendHoursFrom?: string;
  sendHoursTo?: string;
  subject?: string;
  previewText?: string;
  emailBody?: string;
  smsBody?: string;
  steps?: CampaignStep[];
  sent: number;
  opened: number;
  clicked: number;
  replied: number;
  bounced?: number;
  unsubscribed?: number;
  createdAt: string;
  scheduledAt?: string;
  /** The real sequence-engine record actually carrying out a scheduled send
   *  or a multi-step flow's follow-ups — a proper reference, not a name match,
   *  so the detail view can show what really happened rather than a guess. */
  sequenceId?: string;
  /**
   * Who it actually went to, recorded at launch.
   *
   * The detail view used to *recompute* this from the segment name — "leads"
   * against today's contacts. So a campaign sent last month to three leads
   * showed whichever fifty people are leads now, none of whom received it, and
   * a campaign sent to a typed list showed the entire CRM because 'manual'
   * matches no status at all. A list of recipients is a fact about the past and
   * has to be stored as one.
   *
   * Capped — see RECIPIENT_CAP in the wizard. `recipientCount` is the true
   * total either way, so a big send still reports its real size.
   */
  recipients?: { id: string; name: string; email: string }[];
  recipientCount?: number;
}

export interface Funnel {
  id: string;
  name: string;
  /** Set when a setup created this, never inferred from the name. */
  source?: ContentSource;
  goal?: string;
  steps: number;
  visitors: number;
  conversions: number;
  revenue: number;
  status: 'active' | 'draft';
  slug?: string;
  /** The company's short name in its public address (/s/<urlName>/<page>; services/pageAddress.ts). */
  urlName?: string;
  pages?: FunnelStep[];
  createdAt?: string;
}

export interface Website {
  id: string;
  name: string;
  /** Set when a setup created this, never inferred from the name. */
  source?: ContentSource;
  description?: string;
  domain?: string;
  subdomain?: string;
  status: 'published' | 'draft';
  template?: string;
  /** The company's short name in its public address (/s/<urlName>/<page>; services/pageAddress.ts). */
  urlName?: string;
  pages?: FunnelStep[];
  favicon?: string;
  seoTitle?: string;
  seoDescription?: string;
  seoKeywords?: string;
  ogImage?: string;
  visitors: number;
  pageViews: number;
  createdAt?: string;
}

export interface Review {
  id: string;
  platform: 'google' | 'facebook' | 'yelp';
  rating: number;
  author: string;
  content: string;
  date: string;
  replied: boolean;
}

export interface Stats {
  totalContacts: number;
  newLeads: number;
  openDeals: number;
  revenue: number;
  appointments: number;
  conversionRate: number;
}

/* ─── AI Shorts Engine ─── */

export interface Caption {
  id: string;
  startTime: number;
  endTime: number;
  text: string;
  emoji?: string;
  highlighted?: boolean;
  style?: { fontSize?: number; color?: string; position?: 'top' | 'middle' | 'bottom'; fontWeight?: string };
}

export interface BRollClip {
  id: string;
  keyword: string;
  thumbnail: string;
  duration: number;
  title: string;
  source: string;
  /** AI Image B-Roll: real image (via img-proxy.php) burned into exports as a cutaway card. */
  imageUrl?: string;
}

/** A single source range used to build a clip (clips are montages of these). */
export interface ClipSegment {
  start: number;
  end: number;
  /** The exact sentence(s) spoken in this segment (for sentence-aligned captions). */
  text?: string;
}

/** Corner/edge placement for logo and brand-text overlays on a short. */
export type BrandPosition = 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right';

export interface VideoClip {
  id: string;
  projectId: string;
  title: string;
  description: string;
  /** Full English name of the language title/description/transcript are in, e.g. "Turkish". */
  language?: string;
  /** English translation of the title, present only when `language` isn't English. */
  titleTranslated?: string;
  /** English translation of the description, present only when `language` isn't English. */
  descriptionTranslated?: string;
  hashtags: string[];
  startTime: number;
  endTime: number;
  duration: number;
  /** Montage segments cut from different parts of the source (in play order).
      When absent or single, the clip is one continuous [startTime,endTime] cut. */
  segments?: ClipSegment[];
  thumbnailGradient: string;
  /** Composed custom thumbnail (small JPEG data URL); editable in the clip editor. */
  thumbnailUrl?: string;
  viralityScore: number;
  transcript: string;
  captions: Caption[];
  aspectRatio: '9:16' | '1:1' | '16:9';
  status: 'liked' | 'disliked' | 'neutral';
  focus: 'emotional' | 'educational' | 'funny';
  musicTrack: string;
  hasVoiceover: boolean;
  /** Caption rendering style (AI Captions). */
  captionStyle?: 'classic' | 'karaoke' | 'bold' | 'minimal' | 'neon';
  /** AI Reframe focal point (0-1 within the source frame); defaults to center. */
  focusX?: number;
  focusY?: number;
  /** Enhance Speech: apply a cleanup audio chain (high-pass + compressor + gain) on export. */
  enhanceSpeech?: boolean;
  /** AI Sound Effect mixed into exports. */
  sfx?: 'none' | 'riser' | 'whoosh' | 'pops';
  /** AI Hook line applied as the opening caption. */
  hook?: string;
  /** Optional intro/outro title cards burned onto the export. */
  intro?: string;
  outro?: string;
  /** Branding: logo image (data URL) burned onto every frame. */
  logoUrl?: string;
  logoPosition?: BrandPosition;
  /** Logo width as a fraction of frame width (0.06–0.35). */
  logoScale?: number;
  logoOpacity?: number;
  /** Branding: website/handle/CTA text burned onto every frame. */
  brandText?: string;
  brandTextPosition?: BrandPosition;
  /** Visual treatment for the brand text bar. */
  brandTextStyle?: 'pill' | 'bar' | 'plain';
  brandTextColor?: string;
  brandTextBg?: string;
  /** Whether the music track was auto-picked from the clip's mood. */
  musicAuto?: boolean;
  /** Script-to-Video: per-scene background image URLs aligned to captions. */
  sceneImages?: (string | null)[];
  broll: BRollClip[];
  publishedTo: {
    platform: 'youtube' | 'tiktok' | 'instagram' | 'facebook' | 'linkedin';
    scheduledAt?: string;
    publishedAt?: string;
    status: 'scheduled' | 'published' | 'failed';
    title?: string;
    description?: string;
  }[];
  views: number;
  createdAt: string;
}

export interface VideoProject {
  id: string;
  name: string;
  sourceType: 'upload' | 'youtube' | 'url';
  sourceName: string;
  sourceUrl?: string;
  sourceBlobUrl?: string;
  duration: number;
  thumbnailGradient: string;
  status: 'uploading' | 'processing' | 'ready' | 'failed';
  progress: number;
  processingStep: string;
  error?: string;
  isDemo?: boolean;
  /** Full English name of the detected spoken language of the video, e.g. "Turkish". */
  language?: string;
  clips: VideoClip[];
  trashedClips: VideoClip[];
  settings: {
    maxClipDuration: 30 | 45 | 60;
    focus: 'emotional' | 'educational' | 'funny' | 'all';
    aspectRatio: '9:16' | '1:1' | '16:9';
    autoCaption: boolean;
  };
  contactId?: string;
  /** The Video Studio project Quick Shorts uploaded the file into (src/services/quickShorts.ts) — a retry analyses it again rather than uploading twice. */
  studioProjectId?: string;
  totalViews: number;
  createdAt: string;
}
