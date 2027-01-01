/**
 * Building the message itself.
 *
 * Split out from the SMTP client because the provider APIs need the same
 * headers — a List-Unsubscribe that only appears on the SMTP route means a
 * campaign's deliverability depends on which transport happened to carry it.
 */
import { headerSafe } from './http';

export interface MessageInput {
  fromName: string;
  fromEmail: string;
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
  /** RFC 8058 one-click opt-out. Gmail and Yahoo have required it on bulk
   *  mail since 2024; without it a campaign is filtered before anybody gets
   *  to decide whether they wanted it. */
  unsubscribeUrl?: string;
  /** The same words without markup. Somebody writing to one person sends both; HTML alone is how bulk mail looks. */
  text?: string;
  /** Known to the sender before it goes, so the answer can be matched to it. */
  messageId?: string;
  /** The Message-ID this follows, so it lands in the same conversation. */
  inReplyTo?: string;
  /** Our own signature for the From domain (lib/dkim.ts), put on by lib/deliver.ts when it sends over SMTP. */
  dkim?: { domain: string; key: string };
  /** Files sent with the message: a problem report's screenshots
   *  (routes/supportReport.ts), what a customer attaches to an answer
   *  (lib/clientReplies.ts). Bulk mail never carries any. */
  attachments?: MailAttachment[];
}

/** One attached file: its name, type and bytes as plain (unwrapped) base64. */
export interface MailAttachment { filename: string; mime: string; base64: string }

/** A filename safe in a header and in every provider's JSON. */
export const attachmentName = (n: string): string =>
  (n.replace(/[^\w.\- ]+/g, '_').trim().slice(0, 80) || 'file');

const enc = new TextEncoder();

function b64(s: string): string {
  const bytes = enc.encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** RFC 2047, so a subject with an em dash or an emoji survives the wire. */
function encodeHeader(value: string): string {
  return /^[\x20-\x7E]*$/.test(value) ? value : `=?UTF-8?B?${b64(value)}?=`;
}

/** Split base64 into the 76-character lines the transfer encoding requires. */
function chunk(s: string, n = 76): string {
  const out: string[] = [];
  for (let i = 0; i < s.length; i += n) out.push(s.slice(i, i + n));
  return out.join('\r\n');
}

export function buildMime(msg: MessageInput, helloHost: string): string {
  const msgId = `${crypto.randomUUID()}@${helloHost.replace(/[^a-z0-9.\-]/gi, '') || 'localhost'}`;
  const subject = encodeHeader(headerSafe(msg.subject, 300) || '(no subject)');
  const fromName = encodeHeader(headerSafe(msg.fromName, 120));
  const reply = msg.replyTo || msg.fromEmail;

  let head =
    `From: ${fromName} <${msg.fromEmail}>\r\n` +
    `To: <${msg.to}>\r\n` +
    `Subject: ${subject}\r\n` +
    `Date: ${new Date().toUTCString()}\r\n` +
    `Message-ID: <${msg.messageId || msgId}>\r\n` +
    `Reply-To: <${reply}>\r\n`;

  if (msg.unsubscribeUrl) {
    head += `List-Unsubscribe: <${msg.unsubscribeUrl}>\r\n`;
    head += 'List-Unsubscribe-Post: List-Unsubscribe=One-Click\r\n';
  }

  if (msg.inReplyTo) head += `In-Reply-To: <${msg.inReplyTo}>\r\nReferences: <${msg.inReplyTo}>\r\n`;

  head += 'MIME-Version: 1.0\r\n';
  const files = msg.attachments ?? [];
  let body: string;
  if (!files.length && msg.text) {
    const boundary = `pc_${crypto.randomUUID().replace(/-/g, '')}`;
    head += `Content-Type: multipart/alternative; boundary="${boundary}"\r\n\r\n`;
    const part = (type: string, s: string) => `--${boundary}\r\nContent-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${chunk(b64(s))}\r\n`;
    body = `${part('text/plain', msg.text)}${part('text/html', msg.html)}--${boundary}--`;
  } else if (!files.length) {
    head +=
      'Content-Type: text/html; charset=UTF-8\r\n' +
      'Content-Transfer-Encoding: base64\r\n' +
      '\r\n';
    body = chunk(b64(msg.html));
  } else {
    /* multipart/mixed: the words first (both ways when there are both), then each file. The boundary is random
       so no byte of a base64 body can collide with it. */
    const boundary = `pc_${crypto.randomUUID().replace(/-/g, '')}`;
    head += `Content-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n`;
    const words = (type: string, s: string) => `Content-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${chunk(b64(s))}`;
    const inner = `${boundary}_a`;
    const parts = [
      `--${boundary}\r\n${msg.text ? `Content-Type: multipart/alternative; boundary="${inner}"\r\n\r\n--${inner}\r\n${words('text/plain', msg.text)}\r\n--${inner}\r\n${words('text/html', msg.html)}\r\n--${inner}--` : words('text/html', msg.html)}`,
      ...files.map(f => {
        const name = attachmentName(f.filename);
        const type = /^[\w.+-]+\/[\w.+-]+$/.test(f.mime) ? f.mime : 'application/octet-stream';
        return `--${boundary}\r\nContent-Type: ${type}; name="${name}"\r\nContent-Disposition: attachment; filename="${name}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${chunk(f.base64.replace(/\s+/g, ''))}`;
      }),
    ];
    body = `${parts.join('\r\n')}\r\n--${boundary}--`;
  }

  /* Dot-stuffing: a line consisting of a single dot ends the DATA block, so a
     body that happens to contain one has to be escaped or the message is
     truncated there and the rest is read as SMTP commands. */
  return (head + body).replace(/^\.$/gm, '..');
}
