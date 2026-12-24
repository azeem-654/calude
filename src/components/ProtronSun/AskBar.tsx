import { useState, type FormEvent } from 'react';
import { Glyph } from './DetailPanel';
import TalkDisc from '../shared/TalkDisc';

export interface AskBarProps {
  talking: boolean;
  /** Talk live is not possible here (no mic support, live voice off): the button explains why. */
  talkUnavailable?: string;
  onSend: (text: string) => void;
  onTalk: (on: boolean) => void;
}

/** The bar floating over the foot of the map: typed requests, and Talk live (the main way in). */
export default function AskBar({ talking, talkUnavailable, onSend, onTalk }: AskBarProps) {
  const [text, setText] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    onSend(t);
    setText('');
  };
  return (
    <div className="ps-ask">
      <form onSubmit={submit} autoComplete="off">
        <input id="ps-ask-input" value={text} onChange={e => setText(e.target.value)} placeholder="Ask Protron or tell it what to do…" aria-label="Ask Protron or tell it what to do" />
        <button type="submit" className="ps-send" aria-label="Send"><Glyph name="pointer" size={18} /></button>
      </form>
      <button
        type="button"
        className={`ps-talk${talking ? ' ps-on' : ''}`}
        onClick={() => onTalk(!talking)}
        disabled={!!talkUnavailable && !talking}
        title={talkUnavailable}
        aria-pressed={talking}
      >
        <TalkDisc size={60} on={talking} />
        <small>{talking ? 'End talk' : 'Talk live'}</small>
      </button>
    </div>
  );
}
