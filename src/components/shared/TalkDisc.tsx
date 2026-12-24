import './talkDisc.css';

/**
 * The Talk live disc: milky glass lit pink and blue, a thin lilac microphone
 * (the owner's picture, 2026-12-24). One drawing for the sun dashboard's bar,
 * Protron's talk window and its side rail, so talking looks the same wherever
 * it starts. A picture only: the button around it carries the name and state.
 */
export default function TalkDisc({ size = 60, on = false, muted = false }: { size?: number; on?: boolean; muted?: boolean }) {
  return (
    <span className="talk-disc" data-on={on ? '1' : '0'} data-muted={muted ? '1' : '0'} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 48 48" width={size * 0.46} height={size * 0.46} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <rect x="17" y="5" width="14" height="24" rx="7" /><path d="M11 22v3a13 13 0 0 0 26 0v-3M24 38v5M17 43h14" />
        {muted && <path className="talk-disc-off" d="M8 6l32 36" />}
      </svg>
    </span>
  );
}
