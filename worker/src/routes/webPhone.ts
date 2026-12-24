/**
 * GET /api/web-phone.php?t=<token> — one web phone of a customer journey.
 *
 *   as a page       the phone itself: rings, answers, speaks, shows texts
 *   as a WebSocket  its line to lib/webPhone.ts
 *
 * No sign-in and no app bundle: the person playing the customer opens a link
 * on their own phone and must not need an account, or the testing site's
 * password (lib/stagingGate.ts lets this address through). The link is the
 * permission: 128 random bits, one side of one journey, for three days.
 *
 * The page is written here in full rather than as a React route so that a
 * phone on mobile data has it in one small answer, and so that what the lock
 * lets through is this page and nothing else.
 */
import { fail } from '../lib/http';
import type { Env } from '../lib/db';
import { rateLimit } from '../lib/rateLimit';
import { loadCallSettings, type JourneyRow } from '../lib/callQueue';
import { LINK_MS, lineOf, type Side } from '../lib/webLine';

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export async function handleWebPhone(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'GET') return fail('Open this address in a browser.', 405);
  const token = (new URL(req.url).searchParams.get('t') ?? '').toLowerCase();
  const ip = req.headers.get('CF-Connecting-IP') ?? '';
  const lim = await rateLimit(env, { what: 'web-phone', who: ip || token.slice(0, 32), max: 240, windowSeconds: 3600 });
  if (!lim.allowed) return fail('Too many requests. Try again in a while.', 429);
  const j = /^[0-9a-f]{32}$/.test(token)
    ? await env.DB.prepare("SELECT * FROM crm_journeys WHERE (owner_line = ? OR customer_line = ?) AND line = 'web' AND created_at > ? LIMIT 1")
      .bind(token, token, new Date(Date.now() - LINK_MS).toISOString()).first<JourneyRow>()
    : null;
  const line = j ? lineOf(env, j.id) : null;
  const socket = (req.headers.get('Upgrade') ?? '').toLowerCase() === 'websocket';
  if (!j || !line) return socket ? new Response('gone', { status: 404 }) : page('This phone link has ended', '', '', 404);
  const side: Side = token === j.owner_line ? 'owner' : 'customer';
  if (socket) {
    return (line as unknown as { fetch(u: string, i: RequestInit): Promise<Response> }).fetch('https://line/', {
      headers: { Upgrade: 'websocket', 'X-Line-Side': side, 'X-Line-Journey': j.id, 'X-Line-Account': j.account_id },
    });
  }
  const s = await loadCallSettings(env, j.account_id);
  return page(side === 'owner' ? `${s.ownerName || 'The owner'}’s phone` : `${j.name || 'The customer'}’s phone`, side, s.company || 'the business', 200);
}

function page(title: string, side: Side | '', company: string, status: number): Response {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(12))));
  const body = !side ? `<main class="mid"><h1>${esc(title)}</h1><p>Ask for a new link.</p></main>` : `
<header><b>${esc(title)}</b><span id="net" role="status">Off</span></header>
<main>
  <section id="off" class="mid"><h1>${esc(title)}</h1><p>This page is a phone. Keep it open: calls and messages from ${esc(company)} arrive here.</p>
    <button id="on" class="go">Switch on this phone</button><p id="why" class="bad" role="alert"></p>
    <p class="small">Your browser asks for the microphone. Keep the two phones a few metres apart, or use headphones, so they do not echo.</p></section>
  <section id="home" class="mid" hidden><p id="last" role="status">Ready. Waiting for a call.</p>
    ${side === 'customer' ? `<button id="ring" class="go">Call ${esc(company)}</button>` : ''}</section>
  <section id="call" class="mid" hidden><p id="state" class="small" role="status"></p><h1 id="from"></h1><p id="clock"></p><div id="caps" aria-live="polite"></div>
    <p id="quiet" class="warn" hidden>No sound is coming from your microphone. Check that it is not muted.</p>
    <div class="row"><button id="no" class="stop">Decline</button><button id="yes" class="go">Answer</button><button id="mute">Mute</button><button id="end" class="stop">End call</button></div></section>
  <section id="msgs" hidden><h2>Messages</h2><div id="list"></div></section>
  <section id="quote" hidden></section>
</main>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}${side ? `<script nonce="${nonce}">${JS}</script>` : ''}</body></html>`;
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}' blob:; worker-src blob:; style-src 'unsafe-inline'; connect-src 'self' ws: wss:; media-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    },
  });
}

const CSS = `*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;min-height:100dvh;background:#10141c;color:#f3f5f9;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;display:flex;flex-direction:column}
header{display:flex;justify-content:space-between;gap:12px;padding:14px 18px;border-bottom:1px solid #252b38}#net{color:#9aa5b8;font-size:14px}#net.on{color:#5fd39a}
main{flex:1;width:100%;max-width:560px;margin:0 auto;padding:18px;display:flex;flex-direction:column;gap:18px}.mid{text-align:center;display:grid;gap:12px;justify-items:center;padding:22px 0}
h1{font-size:28px;line-height:1.2;margin:0;overflow-wrap:anywhere}h2{font-size:15px;margin:0 0 8px;color:#c4ccda}p{margin:0;overflow-wrap:anywhere}.small{font-size:14px;color:#a9b3c5}.bad{color:#ff9d92}.warn{color:#ffcc7a;font-size:14px}
button{font:inherit;font-weight:650;color:#f3f5f9;background:#2a3140;border:0;border-radius:14px;padding:14px 22px;min-height:50px;cursor:pointer}button:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid #8fb4ff;outline-offset:2px}button:disabled{opacity:.55}.go{background:#1d8a57}.stop{background:#c23b34}
.row{display:flex;gap:12px;flex-wrap:wrap;justify-content:center}#clock{font-variant-numeric:tabular-nums;color:#c4ccda}
#caps{width:100%;text-align:left;display:grid;gap:8px;max-height:42dvh;overflow:auto}#caps p{padding:9px 13px;border-radius:13px;background:#202736;justify-self:start;max-width:88%}#caps p.you{background:#24508f;justify-self:end}
#list{display:grid;gap:8px}#list div{background:#202736;border-radius:13px;padding:11px 13px;overflow-wrap:anywhere}#list time{display:block;font-size:12px;color:#a9b3c5}#list button{margin-top:9px;min-height:44px;padding:9px 16px}
#quote{background:#fff;color:#131820;border-radius:16px;padding:18px;display:grid;gap:12px}#quote h2{color:#131820;font-size:20px;margin:0}#quote .l{display:flex;justify-content:space-between;gap:14px}#quote .t{font-weight:750;border-top:1px solid #d6dbe4;padding-top:10px}#quote input[type=text]{font:inherit;width:100%;padding:12px;border:1px solid #a7b0c0;border-radius:10px;color:#131820;background:#fff}#quote label{display:grid;gap:5px;font-size:14px}#quote label.c{display:flex;align-items:flex-start;gap:9px}#quote .bad{color:#b42318}#quote .small{color:#4b5563}
.ringing h1{animation:r 1s infinite alternate}@keyframes r{to{opacity:.55}}@media(prefers-reduced-motion:reduce){.ringing h1{animation:none}}`;

/* Plain browser code. No template marks inside: this string is itself in one. */
const JS = String.raw`(function(){
var $=function(i){return document.getElementById(i)},ws=null,ctx=null,mic=null,live=null,muted=false,nextAt=0,playing=[],marks=[],t0=0,lock=null,retry=0,on=false,ringer=null,loud=0,room=false;
function show(id,v){var e=$(id);if(e)e.hidden=!v}
function net(t,ok){$('net').textContent=t;$('net').className=ok?'on':''}
/* mu-law, as a phone line carries it */
var DEC=new Float32Array(256);for(var u=0;u<256;u++){var x=~u&255,s=((x&15)<<3)+132<<((x&112)>>4);DEC[u]=((x&128)?132-s:s-132)/32768}
function enc(f){var v=Math.max(-32635,Math.min(32635,Math.round(f*32767))),sg=v<0?128:0;if(v<0)v=-v;v+=132;var e=7;for(var m=16384;e>0&&!(v&m);m>>=1)e--;return ~(sg|(e<<4)|((v>>(e+3))&15))&255}
var WORK='registerProcessor("mic",class extends AudioWorkletProcessor{constructor(){super();this.r=sampleRate/8000;this.n=0;this.a=0;this.c=0;this.o=[]}process(i){var d=i[0][0];if(!d)return true;for(var k=0;k<d.length;k++){this.a+=d[k];this.c++;this.n++;if(this.n>=this.r){this.n-=this.r;this.o.push(this.a/this.c);this.a=0;this.c=0;if(this.o.length===160){this.port.postMessage(new Float32Array(this.o));this.o=[]}}}return true}})';
function send(m){if(ws&&ws.readyState===1)ws.send(JSON.stringify(m))}
async function start(){
  $('on').disabled=true;$('why').textContent='';
  try{
    ctx=new (window.AudioContext||window.webkitAudioContext)();await ctx.resume();
    mic=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}});
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORK],{type:'text/javascript'})));
    var n=new AudioWorkletNode(ctx,'mic'),z=ctx.createGain();z.gain.value=0;ctx.createMediaStreamSource(mic).connect(n);n.connect(z);z.connect(ctx.destination);
    n.port.onmessage=function(ev){var f=ev.data,b=new Uint8Array(160),p=0;for(var i=0;i<160;i++){var a=Math.abs(f[i]);if(a>p)p=a;b[i]=muted?255:enc(f[i])}if(p>.03)loud=Date.now();if(live&&live.state==='live'&&ws&&ws.readyState===1)ws.send(b)};
  }catch(e){$('on').disabled=false;$('why').textContent=e&&e.name==='NotAllowedError'?'The microphone is blocked. Allow it from the icon beside the web address, then press again.':e&&e.name==='NotFoundError'?'No microphone was found on this device.':'The microphone could not be opened. Close other apps that use it and press again.';return}
  try{if('speechSynthesis' in window)speechSynthesis.speak(new SpeechSynthesisUtterance(' '))}catch(e){}
  on=true;show('off',false);show('home',true);connect();awake();
}
function awake(){try{navigator.wakeLock&&navigator.wakeLock.request('screen').then(function(l){lock=l},function(){})}catch(e){}}
document.addEventListener('visibilitychange',function(){if(!document.hidden&&on){awake();ctx&&ctx.resume();if(!ws||ws.readyState>1)connect()}});
function connect(){
  net('Connecting');var w=new WebSocket(location.href.replace(/^http/,'ws'));w.binaryType='arraybuffer';ws=w;
  w.onopen=function(){retry=0;net('On',true)};
  w.onmessage=function(ev){typeof ev.data==='string'?got(JSON.parse(ev.data)):play(new Uint8Array(ev.data))};
  w.onclose=function(ev){if(ws!==w)return;if(ev.code===4000){net('Opened somewhere else');over('This phone was opened in another window.');return}net('Reconnecting');setTimeout(connect,Math.min(8000,500*Math.pow(2,retry++)))};
}
setInterval(function(){send({t:'ping'})},20000);
function got(m){
  if(m.t==='hello'){$('list').textContent='';(m.texts||[]).forEach(text);if(!m.call){if(live)over('The call ended.')}else if(m.call.state==='ringing')ring(m.call);else if(!live)begin(m.call.sid,m.call.from)}
  else if(m.t==='ring')ring(m);
  else if(m.t==='live'){begin(m.sid,live?live.from:'')}
  else if(m.t==='say')say(m);
  else if(m.t==='clear')clear();
  else if(m.t==='mark')mark(m);
  else if(m.t==='caption')cap(m.who,m.text);
  else if(m.t==='room'){room=true;$('state').textContent=m.both?'You are both on the line':'On the line. Waiting for the other person.';if(m.both){cap('ai','You are both on the line now.',true);buzz(80)}}
  else if(m.t==='text'){text(m);buzz(150);beep(880,.12)}
  else if(m.t==='refused'){$('last').textContent=m.why;$('last').className='bad'}
  else if(m.t==='ended'&&live&&m.sid===live.sid)over(m.outcome==='no answer'?'Missed call.':'Call ended.');
}
function buzz(p){try{navigator.vibrate&&navigator.vibrate(p)}catch(e){}}
function beep(f,d){try{var o=ctx.createOscillator(),g=ctx.createGain();o.frequency.value=f;g.gain.value=.12;o.connect(g);g.connect(ctx.destination);o.start();o.stop(ctx.currentTime+d)}catch(e){}}
function ring(m){live={sid:m.sid,from:m.from,state:'ringing'};room=false;$('caps').textContent='';$('from').textContent=m.from;$('state').textContent=m.out?'Calling':'Incoming call from the AI assistant';$('clock').textContent='';show('home',false);show('call',true);$('call').classList.toggle('ringing',!m.out);['yes','no'].forEach(function(i){show(i,!m.out)});['mute','end'].forEach(function(i){show(i,!!m.out)});
  quiet();if(!m.out){var f=function(){beep(660,.35);setTimeout(function(){beep(550,.35)},420);buzz([400,200,400])};f();ringer=setInterval(f,2400);$('yes').focus()}}
function quiet(){clearInterval(ringer);ringer=null}
function begin(sid,from){quiet();live={sid:sid,from:from,state:'live'};t0=Date.now();loud=0;nextAt=0;$('from').textContent=from;$('state').textContent='On the call';$('call').classList.remove('ringing');show('home',false);show('call',true);show('yes',false);show('no',false);show('mute',true);show('end',true)}
function over(why){quiet();live=null;room=false;clear();try{speechSynthesis.cancel()}catch(e){}show('call',false);show('home',true);show('quiet',false);$('last').className='';$('last').textContent=why+' Waiting for the next call.'}
setInterval(function(){if(!live||live.state!=='live')return;var s=Math.floor((Date.now()-t0)/1000);$('clock').textContent=Math.floor(s/60)+':'+('0'+s%60).slice(-2);show('quiet',!muted&&s>12&&Date.now()-loud>12000&&!loud)},500);
function play(b){if(!live||!ctx)return;var n=b.length,k=3,buf=ctx.createBuffer(1,n*k,8000*k),d=buf.getChannelData(0),p=DEC[b[0]];for(var i=0;i<n;i++){var c=DEC[b[i]];for(var j=0;j<k;j++)d[i*k+j]=p+(c-p)*(j+1)/k;p=c}
  var s=ctx.createBufferSource(),now=ctx.currentTime;s.buffer=buf;s.connect(ctx.destination);
  /* A room is two people talking: sound that has fallen behind is dropped, or the gap only grows. */
  if(room&&nextAt>now+.6)return;
  if(nextAt<now+.02)nextAt=now+(room?.09:.12);s.start(nextAt);nextAt+=buf.duration;playing.push(s);s.onended=function(){playing=playing.filter(function(q){return q!==s})}}
function clear(){playing.forEach(function(s){try{s.stop()}catch(e){}});playing=[];nextAt=0;marks.forEach(function(m){clearTimeout(m.id);m.go()});marks=[]}
function mark(m){var e={go:function(){send({t:'mark',sid:m.sid,name:m.name})}};e.id=setTimeout(function(){marks=marks.filter(function(q){return q!==e});e.go()},Math.max(0,(nextAt-ctx.currentTime)*1000)+80);marks.push(e)}
function say(m){cap('ai',m.text,true);var done=false,end=function(){if(done)return;done=true;send({t:'said',sid:m.sid})};try{var s=new SpeechSynthesisUtterance(m.text);s.lang='en-US';s.onend=end;s.onerror=end;speechSynthesis.cancel();speechSynthesis.speak(s)}catch(e){end()}}
var lastWho='',lastP=null;
function cap(who,t,whole){if(!live)return;if(!lastP||lastWho!==who||whole||!lastP.isConnected){lastP=document.createElement('p');if(who==='you')lastP.className='you';$('caps').appendChild(lastP)}lastWho=whole?'':who;lastP.textContent+=t;$('caps').scrollTop=1e6}
function text(m){show('msgs',true);var d=document.createElement('div'),h=document.createElement('time');h.textContent=new Date(m.at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});d.appendChild(h);var q=/https?:\/\/[^\s]+\/sq\/([0-9a-f]{32})/.exec(m.body);d.appendChild(document.createTextNode(q?m.body.replace(q[0],'').replace(/ {2,}/g,' '):m.body));
  if(q){var b=document.createElement('button');b.className='go';b.style.display='block';b.textContent='Open the quotation';b.onclick=function(){quote(q[1])};d.appendChild(b)}$('list').prepend(d)}
/* The quotation, from the same public address its own page reads. */
var qt='',poll=null;
async function ask(o){var r=await fetch('/api/service-quote.php'+(o?'':'?t='+qt),o?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.assign({t:qt},o))}:{});return r.json()}
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
async function quote(t){qt=t;var r=await ask().catch(function(){return{}});draw(r)}
function draw(r,bad){var b=$('quote'),q=r.quote;b.textContent='';b.hidden=false;if(!q){b.append(el('p','bad',r.error||'The quotation could not be opened. Check your connection and try again.'));return}
  b.append(el('h2','',q.company.name),el('p','small','Quotation '+q.number+(q.demo?' (demo)':'')+' for '+q.customer),el('p','',q.title));
  q.lines.forEach(function(l){var d=el('div','l');d.append(el('span','',l.item),el('span','',l.amount));b.append(d)});
  var tt=el('div','l t');tt.append(el('span','','Total'),el('span','',q.total));b.append(tt);
  if(q.advance){var a=el('div','l');a.append(el('span','','To pay in advance ('+q.advancePct+'%)'),el('span','',q.advance));b.append(a)}
  if(q.startDate)b.append(el('p','','Work starts '+new Date(q.startDate+'T00:00').toLocaleDateString([],{weekday:'long',day:'numeric',month:'long'})));
  if(q.terms)b.append(el('p','small',q.terms));
  var e=el('p','bad',bad||'');e.setAttribute('role','alert');
  if(q.status==='sent'&&!q.expired){var l=el('label','','Your full name'),i=el('input');i.type='text';i.autocomplete='name';l.append(i);var c=el('label','c'),k=el('input');k.type='checkbox';c.append(k,el('span','','I accept this quotation and its terms'));var g=el('button','go','Accept');g.onclick=async function(){g.disabled=true;var x=await ask({action:'accept',name:i.value,agree:k.checked}).catch(function(){return{error:'No connection. Try again.'}});g.disabled=false;if(x.success)draw(x);else e.textContent=x.error};b.append(l,c,e,g)}
  else if(q.status==='accepted'){b.append(el('p','','Accepted by '+q.acceptedName+'.'));
    if(q.advancePaid)b.append(el('p','','The advance of '+q.advance+' is paid. Thank you.'));
    else if(q.payReady){var y=el('button','go','Pay '+q.advance+' online');y.onclick=async function(){y.disabled=true;var x=await ask({action:'pay'}).catch(function(){return{error:'No connection. Try again.'}});y.disabled=false;if(x.url){window.open(x.url,'_blank','noopener')||(location.href=x.url)}else e.textContent=x.error};b.append(e,y);clearInterval(poll);poll=setInterval(async function(){if(document.hidden)return;var x=await ask().catch(function(){return{}});if(x.quote&&x.quote.advancePaid){clearInterval(poll);draw(x)}},5000)}
    else if(q.advance)b.append(el('p','small','Online payment is not switched on for this business yet. They will tell you how to pay.'))}
  else b.append(el('p','small',q.expired?'This quotation has expired. Ask for a new one.':''));
  b.scrollIntoView({behavior:'smooth',block:'start'})}
$('on').onclick=start;if($('ring'))$('ring').onclick=function(){$('last').className='';$('last').textContent='Calling';send({t:'call'})};
$('yes').onclick=function(){ctx.resume();send({t:'answer',sid:live.sid});quiet()};$('no').onclick=$('end').onclick=function(){if(live)send({t:'hangup',sid:live.sid});over('Call ended.')};
$('mute').onclick=function(){muted=!muted;$('mute').textContent=muted?'Unmute':'Mute';$('mute').setAttribute('aria-pressed',muted)};
})();`;
