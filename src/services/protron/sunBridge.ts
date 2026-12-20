/**
 * How Protron's panel tells the sun dashboard what is happening, without the
 * two importing each other (the panel is its own chunk). Window events, like
 * PROTRON_OPEN and CURSOR_EVENT.
 *
 * ProtronPanel.tsx sends these three; ProtronSunPage.tsx listens.
 */

export const SUN_CAPTION = 'pc-protron-caption';
export const SUN_LIVE = 'pc-protron-live';
export const SUN_STEP = 'pc-protron-step';

export interface CaptionDetail { role: 'you' | 'protron'; text: string; final: boolean }
export interface LiveDetail { on: boolean }
export interface StepDetail { text: string; kind?: 'work' | 'done' | 'stop' }

const send = (name: string, detail: unknown) => { try { window.dispatchEvent(new CustomEvent(name, { detail })); } catch { /* no window */ } };

/** In LiveVoice's onCaption. */
export const emitCaption = (d: CaptionDetail) => send(SUN_CAPTION, d);
/** When live talk starts (state 'live') and ends ('ended', 'error', Stop). */
export const emitLive = (on: boolean) => send(SUN_LIVE, { on } satisfies LiveDetail);
/** Each action step the panel shows on its step cards (onStep), and when a run ends. */
export const emitStep = (d: StepDetail) => send(SUN_STEP, d);
