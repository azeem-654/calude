/**
 * Builds public/office/scene.js from the owner's approved preview,
 * docs/office-mode/office-mode-v5.html (docs/claude/office.md).
 *
 *   node scripts/build-office-scene.mjs
 *
 * The preview is a walk-through with invented people, numbers and dialogue.
 * The app reuses its scene, walk mode, talk and screen views, so this script
 * takes the preview's `buildScene` and `pcLogo` and swaps every piece of
 * demo content for the real data the app passes in (`DATA`, below). Each
 * swap names the exact preview text it replaces and fails loudly if that
 * text is not there, so a new preview cannot silently keep a demo figure.
 * The scene's code otherwise stays the preview's, untouched — characters
 * by Quaternius and furniture by Kenney (both CC0), embedded as data.
 *
 * DATA (built by src/components/Office/sceneData.ts):
 *   brand, initials, ownerName
 *   stats     { atWork, waiting, workspaces }
 *   doors     five door plates [{ name, sub, color, needs }]; door 2 (r-10) is the open team floor
 *   desks     four desks [{ id, name, title, color, look, status, task, tasks: [{title, status}], waiting } | null]
 *   manager   { id, name, look, team, waiting, today, summary } | null
 *   reception { id, name, look } | null
 *   board     [{ col: 'todo' | 'doing' | 'needs' | 'done', title }]
 * The app mutates DATA in place; screens and panels redraw from it every
 * other frame, so the office shows work as it happens.
 */
import fs from 'node:fs';

const SRC = 'docs/office-mode/office-mode-v5.html';
const OUT = 'public/office/scene.js';
const html = fs.readFileSync(SRC, 'utf8');

const between = (s, a, b) => {
  const i = s.indexOf(a);
  const j = s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(`Not found in the preview: ${a.slice(0, 60)} … ${b.slice(0, 60)}`);
  return s.slice(i, j);
};
let logo = between(html, 'function pcLogo(', '\n\n/* calls drawn over');
let scene = between(html, 'function buildScene(THREE,mk){', '\n/*END*/');

/** Replace exactly one occurrence, or stop. */
const swap = (from, to) => {
  const n = scene.split(from).length - 1;
  if (n !== 1) throw new Error(`Expected one "${from.slice(0, 80)}" in buildScene, found ${n}`);
  scene = scene.replace(from, () => to);
};
/** Replace from `start` (inclusive) to `end` (exclusive), each found once. */
const swapRange = (start, end, to) => {
  const i = scene.indexOf(start);
  const j = scene.indexOf(end, i + start.length);
  if (i < 0 || j < 0 || scene.indexOf(start, i + 1) >= 0) throw new Error(`Range not found once: ${start.slice(0, 60)}`);
  scene = scene.slice(0, i) + to + scene.slice(j);
};

/* The mark: the workspace's initials (white label), not a fixed "PC". */
if (!logo.includes("x.fillText('PC',cx,cy+r*0.04)")) throw new Error('pcLogo text changed');
logo = logo.replace("x.fillText('PC',cx,cy+r*0.04)", 'x.fillText(LOGO_TEXT,cx,cy+r*0.04)');

/* Helpers the real-data drawers need, first thing inside buildScene. */
swap('function buildScene(THREE,mk){', `function buildScene(THREE,mk,DATA){
LOGO_TEXT=String(DATA.initials||'PC').slice(0,3);
/* The preview's scripted phone call is not in the app. */
const TL={call:[-99,-99]};
/* Eight looks a hire can choose (crm_staff.look 0–7). */
const LOOKS=[{sex:'f',dress:0xd06a55,s:0.95},{suit:0x5d6670,shirt:0xe8eef3},{sex:'f',dress:0x26324a,s:0.95},{suit:0x2b2d33,shirt:0xffffff,tie:0x2f4f7a},{sex:'f',dress:0x2f6a6a,s:0.95},{suit:0x3a4250,shirt:0xffffff,tie:0xd76a4e},{sex:'f',dress:0x5b4a7a,s:0.95},{suit:0x1f232b,shirt:0xffffff,tie:0xd76a4e}];
const lookOf=n=>LOOKS[((n|0)%LOOKS.length+LOOKS.length)%LOOKS.length];
function fit(x,s,w){s=String(s||'');if(x.measureText(s).width<=w)return s;while(s.length>1&&x.measureText(s+'…').width>w)s=s.slice(0,-1);return s+'…'}
const ST={queued:['Queued','#eef1f6','#5b6b85'],working:['Working…','#e3f4ea','#22704a'],waiting:['Waits for your OK','#fde7e1','#b9472f'],approved:['Approved','#e3f4ea','#22704a'],done:['Done','#f1efe9','#55525a'],rejected:['Set aside','#f1efe9','#77737c'],failed:['Could not finish','#fde7e1','#b9472f']};
const STL={working:['Working','#dff2e7','#22704a'],paused:['Paused','#eef1f6','#5b6b85'],on_leave:['On leave','#fde3da','#b9472f'],unpaid:['Starts when paid','#fff1d9','#8a5a12'],leaving:['Leaving','#fff1d9','#8a5a12']};`);

/* Monitors: each desk's real recent tasks; the manager's real board; reception's real counts. */
swapRange('const DRAW={', '\nconst screens=[];', `function drawWork(x,t,d){
 if(!d){x.fillStyle='#f6f4f1';x.fillRect(0,0,SW,SH);x.fillStyle='#8a8590';x.font=\`800 24px \${F}\`;x.fillText('Empty desk',22,60);x.font=\`600 17px \${F}\`;x.fillText('Hire someone from the Team page',22,92);return}
 x.font=\`800 19px \${F}\`;chrome(x,fit(x,d.title+' · '+d.name,SW-36),d.color);
 const rows=(d.tasks||[]).slice(0,6);
 if(!rows.length){x.fillStyle='#24232a';x.font=\`700 18px \${F}\`;x.fillText('No tasks yet.',22,80);x.fillStyle='#77737c';x.font=\`600 15px \${F}\`;x.fillText(fit(x,'Give '+d.name+' a task from their page.',SW-44),22,106);return}
 rows.forEach((r,i)=>{const y=50+i*44;x.fillStyle=i%2?'#ffffff':'#f8f6f3';x.fillRect(12,y,488,40);const st=ST[r.status]||ST.queued;x.font=\`700 13px \${F}\`;const lw=x.measureText(st[0]).width+18;
  x.fillStyle=st[1];rr(x,494-lw,y+10,lw,21,10);x.fill();x.fillStyle=st[2];x.fillText(st[0],494-lw+9,y+25);
  x.fillStyle='#24232a';x.font=\`600 15px \${F}\`;x.fillText(fit(x,r.title,470-lw-24),22,y+26)});
 if(rows[0].status==='working'&&Math.floor(t*2)%2){x.fillStyle='#24232a';x.fillRect(22,SH-18,2,12)}}
const DRAW={
 board(x,t){x.fillStyle='#ffffff';x.fillRect(0,0,SW,SH);x.fillStyle='#24232a';x.font=\`800 22px \${F}\`;x.fillText(fit(x,DATA.manager?DATA.manager.name+" · today's plan":'No manager yet',SW-36),18,34);
  const col=[['todo','To do','#eef1f6'],['doing','Doing','#e3f4ea'],['needs','Needs you','#fde7e1'],['done','Done','#f1efe9']];const cnt={todo:0,doing:0,needs:0,done:0};
  col.forEach(([k,n,c],i)=>{const X=12+i*125;x.fillStyle=c;rr(x,X,50,118,262,10);x.fill();x.fillStyle='#55525a';x.font=\`800 14px \${F}\`;x.fillText(n,X+10,72)});
  (DATA.board||[]).forEach(b=>{const ci=col.findIndex(c=>c[0]===b.col);if(ci<0||cnt[b.col]>=4)return;const X=12+ci*125+7,Y=84+cnt[b.col]++*58;x.fillStyle='#fff';rr(x,X,Y,104,50,8);x.fill();
   x.fillStyle='#24232a';x.font=\`700 12.5px \${F}\`;const w=String(b.title).split(' ');let l1='',k=0;while(k<w.length&&x.measureText((l1+' '+w[k]).trim()).width<92){l1=(l1+' '+w[k]).trim();k++}
   x.fillText(l1||fit(x,b.title,92),X+8,Y+21);x.fillText(fit(x,w.slice(l1?k:1).join(' '),92),X+8,Y+38)});
  if(!(DATA.board||[]).length){x.fillStyle='#77737c';x.font=\`600 13px \${F}\`;x.fillText('Nothing planned yet',22,110)}
  const pulse=0.5+0.5*Math.sin(t*4);x.strokeStyle=\`rgba(224,112,90,\${pulse})\`;x.lineWidth=3;rr(x,262,50,118,262,10);x.stroke()},
 welcome(x,t){x.fillStyle='#1d2733';x.fillRect(0,0,SW,SH);x.fillStyle='#fff';x.font=\`800 26px \${F}\`;x.fillText(fit(x,'Welcome to '+(DATA.brand||'your office'),SW-44),22,46);
  const s=DATA.stats||{};[['Staff at work',s.atWork|0,C.mint],['Waiting for your OK',s.waiting|0,C.coral],['Workspaces in the office',s.workspaces|0,0x8fa4c9]].forEach(([a,b,c],i)=>{const y=76+i*70;x.fillStyle='rgba(255,255,255,.08)';rr(x,18,y,476,58,10);x.fill();x.fillStyle='#'+c.toString(16).padStart(6,'0');x.beginPath();x.arc(48,y+29,12,0,7);x.fill();x.fillStyle='#fff';x.font=\`700 19px \${F}\`;x.fillText(a,72,y+36);x.font=\`800 24px \${F}\`;const w=x.measureText(String(b)).width;x.fillText(String(b),478-w,y+38)})},
 blank(x,t){const g=x.createLinearGradient(0,0,SW,SH);g.addColorStop(0,'#2d4a6b');g.addColorStop(1,'#7cc4a1');x.fillStyle=g;x.fillRect(0,0,SW,SH)}
};
for(let i=0;i<4;i++)DRAW['desk'+i]=(x,t)=>drawWork(x,t,DATA.desks&&DATA.desks[i]);`);

/* The cabin panel above each desk: who, what they are doing now, their last tasks, what needs the owner. */
swapRange('function cabinPanel(role,col,now,steps,needs){', '\n\n// ---------- welcome area', `function cabinPanel(i){return (x,W,H,t)=>{const d=DATA.desks&&DATA.desks[i];glassCard(x,W,H);if(!d)return;x.fillStyle=d.color;x.beginPath();x.arc(46,52,13,0,7);x.fill();
 const s=STL[d.status]||STL.working;x.font=\`700 22px \${F}\`;const cw=x.measureText(s[0]).width+24;chip(x,W-cw-34,30,s[0],s[1],s[2],22);
 x.fillStyle='#24232a';x.font=\`800 34px \${F}\`;x.fillText(fit(x,d.name+' · '+d.title,W-cw-120),70,64);
 x.fillStyle='#8a8590';x.font=\`700 22px \${F}\`;x.fillText('Now',34,118);x.fillStyle='#24232a';x.font=\`700 28px \${F}\`;x.fillText(fit(x,d.task||'No task yet',W-68),34,154);
 (d.tasks||[]).slice(0,3).forEach((r,k)=>{const y=226+k*40;const done=['waiting','approved','done'].includes(r.status);x.fillStyle=done?'#7cc4a1':'#e2ddd8';x.beginPath();x.arc(46,y-8,10,0,7);x.fill();x.fillStyle=done?'#24232a':'#8a8590';x.font=\`600 24px \${F}\`;x.fillText(fit(x,r.title,W-100),66,y)});
 if(d.waiting)chip(x,34,H-64,'Needs you: '+d.waiting+' to approve','#fde3da','#b9472f',22);else chip(x,34,H-64,'Nothing needs you','#e9f6ef','#22704a',22)}}`);

/* Reception: the hired receptionist, or nobody. */
swap("const recep=person({sex:'f',dress:0x3b4a63,s:0.95});", "const recep=person(DATA.reception?lookOf(DATA.reception.look):{sex:'f',dress:0x3b4a63,s:0.95});recep.g.visible=!!DATA.reception;");

/* The lobby screen: real counts, the owner's own name. */
swapRange('const lobbyPanel=panel(', '\n\n// ---------- corridor', `const lobbyPanel=panel(3.4,1.7,-3.6,4.2,4.45,0,(x,W,H,t)=>{glassCard(x,W,H);pcLogo(x,70,70,34);x.fillStyle='#24232a';x.font=\`800 46px \${F}\`;x.fillText(fit(x,DATA.ownerName?'Welcome back, '+DATA.ownerName:'Welcome back',W-150),124,86);
 x.fillStyle='#8a8590';x.font=\`600 26px \${F}\`;x.fillText('Your AI office right now',124,124);const s=DATA.stats||{};
 [['At work',String(s.atWork|0),'#7cc4a1'],['Need you',String(s.waiting|0),'#ec8366'],['Workspaces',String(s.workspaces|0),'#e6b45e']].forEach(([k,v,c],i)=>{const X=40+i*(W-80)/3,w=(W-80)/3-24;x.fillStyle='#fff';rr(x,X,160,w,150,24);x.fill();
  x.fillStyle=c;rr(x,X+20,182,10,40,5);x.fill();x.fillStyle='#8a8590';x.font=\`700 24px \${F}\`;x.fillText(k,X+44,210);x.fillStyle='#24232a';x.font=\`800 64px \${F}\`;x.fillText(v,X+24,288)});},700);`);

/* The sign over reception: the workspace's own brand. */
swap("{let fs=84;do{x.font=`800 ${fs}px ${F}`;fs-=2}while(x.measureText('PROTECTED CENTRAL').width>750&&fs>40)}x.fillText('PROTECTED CENTRAL',250,140);",
  "const BU=String(DATA.brand||'').toUpperCase();{let fs=84;do{x.font=`800 ${fs}px ${F}`;fs-=2}while(x.measureText(BU).width>750&&fs>40)}x.fillText(BU,250,140);");

/* Door plates: the real workspaces. */
swapRange('const PL={', '\nDOORS.forEach(', `const PL={};['l-4','r-10','l-12','l-20','r-22'].forEach((k,i)=>{const d=(DATA.doors||[])[i]||{name:'+ New workspace',sub:'Ask Protron to set one up',color:'#9aa3ad',needs:0};PL[k]=[d.name,d.sub,d.color,d.needs|0]});`);
swap('c.fillText(n,76,84)', 'c.fillText(fit(c,n,540),76,84)');
swap('c.fillText(sub,40,140)', 'c.fillText(fit(c,sub,560),40,140)');

/* The team floor: four desks, each the real staff member or empty. */
swapRange('const ROLES=[', '\nconst CX=[3.4,6.6,9.8,13.0];', `const ROLES=[0,1,2,3].map(i=>{const d=DATA.desks&&DATA.desks[i];return d?[d.title,d.color,lookOf(d.look)]:null});
const deskPeople=[];`);
swap('CX.forEach((cx,i)=>{const [name,hex,look,kind,now,steps,needs]=ROLES[i];', "CX.forEach((cx,i)=>{const R=ROLES[i];const kind='desk'+i;");
swap(' const p=person(look);p.g.position.set(cx+0.05,0,-18.62);p.g.rotation.y=Math.PI;seat(p);p.g.position.y=-0.43;workers.push(p);\n panel(2.5,1.42,cx,3.55,-19.3,0,cabinPanel(name,hex,now,steps,needs))});',
  ' if(R){const p=person(R[2]);p.g.position.set(cx+0.05,0,-18.62);p.g.rotation.y=Math.PI;seat(p);p.g.position.y=-0.43;workers.push(p);deskPeople[i]=p;\n panel(2.5,1.42,cx,3.55,-19.3,0,cabinPanel(i))}});');

/* The manager's office: the hired manager, or an empty chair. */
swap("const mgr=person({suit:0x1f232b,shirt:0xffffff,tie:0xd76a4e});", "const mgr=person(DATA.manager?lookOf(DATA.manager.look):{suit:0x1f232b,shirt:0xffffff,tie:0xd76a4e});mgr.g.visible=!!DATA.manager;");
swapRange('const mgrPanel=panel(', '\n// coffee and water corner', `const mgrPanel=panel(3.0,1.85,12.6,3.75,-8.6,-0.25,(x,W,H,t)=>{glassCard(x,W,H);const m=DATA.manager;x.fillStyle='#2f3442';x.beginPath();x.arc(46,52,13,0,7);x.fill();x.fillStyle='#24232a';x.font=\`800 36px \${F}\`;x.fillText(fit(x,m?m.name+' · manager':'Manager’s office',W-110),70,64);
 const rows=m?[['Team','#ecebf3','#4b4f6a',(m.team|0)+' staff report to '+m.name],['Needs you','#fde3da','#b9472f',m.waiting?m.waiting+' drafts to approve':'Nothing right now'],['Today','#dff2e7','#22704a',m.today||'Give me a goal'],['Summary','#fff1d9','#8a5a12',m.summary||'Every morning at 9 AM']]
  :[['Empty','#ecebf3','#4b4f6a','No manager hired yet'],['Hire','#dff2e7','#22704a','Team page, then Hire a manager']];
 rows.forEach(([k,bg,fg,s],i)=>{const y=104+i*78;x.fillStyle='#fff';rr(x,30,y,W-60,64,18);x.fill();chip(x,46,y+12,k,bg,fg,22);x.fillStyle='#24232a';x.font=\`600 27px \${F}\`;x.fillText(fit(x,s,W-260),200,y+42)})},760);`);

/* The meeting room's screen: today's real plan. */
swapRange('function drawMeet(x,t){', '\ndrawMeet(meetTV.x,0);', `function drawMeet(x,t){const W=960,H=540;x.fillStyle='#fbf7f4';x.fillRect(0,0,W,H);x.fillStyle='#24232a';x.font=\`800 46px \${F}\`;x.fillText("Today's plan",48,84);
 x.fillStyle='#8a8590';x.font=\`600 28px \${F}\`;x.fillText(fit(x,DATA.manager?'Handed out by '+DATA.manager.name:'Hire a manager to plan the day',W-96),48,128);
 const rows=(DATA.board||[]).filter(b=>b.col==='todo'||b.col==='doing').slice(0,3);const cs=['#7cc4a1','#ec8366','#e6b45e'];
 if(!rows.length){x.fillStyle='#b7b0aa';x.font=\`700 32px \${F}\`;x.fillText('Nothing planned yet',48,240)}
 rows.forEach((b,i)=>{const y=190+i*96;x.fillStyle='#ffffff';rr(x,48,y,W-96,74,20);x.fill();x.fillStyle=cs[i];rr(x,70,y+20,12,34,6);x.fill();x.fillStyle='#24232a';x.font=\`700 32px \${F}\`;x.fillText(fit(x,b.title,W-180),104,y+48)})}`);

/* Comments that name the preview's demo business. */
scene = scene.split('// ---------- the Al-Azeem team floor ----------').join('// ---------- the team floor ----------');

/* The preview's tour captions (unused in the app; the walk is the owner's). */
swapRange('\n CAP:[[0,', '\nfunction jump(T)', '\n CAP:[]};');

/* A guard the preview did not need: it always had a third worker. */
swap('if(tlk){workers[2]', 'if(tlk&&workers[2]){workers[2]');

/* Who you can talk to: Protron and the real staff. The preview's scripted
   answers and its background people's lines are gone — the people at the
   coffee corner, kitchen, lounge, game corner and meeting room stay as the
   office's life, and say nothing. */
swapRange('const AG=[];', '\nconst WALK=(()=>{', `const AG=[];
const ag=(id,p,name,o={})=>{AG.push(Object.assign({id,p,name,now:'',qa:[]},o));p.g.userData.agent=id};
ag('protron',pro,'Protron · your assistant');
if(DATA.reception)ag('st:'+DATA.reception.id,recep,DATA.reception.name+' · Receptionist',{stand:[3.0,6.85]});
deskPeople.forEach((p,i)=>{if(p)ag('st:'+DATA.desks[i].id,p,DATA.desks[i].name+' · '+DATA.desks[i].title,{screen:[CX[i]+0.06,1.33,-19.62],eye:[CX[i]+0.58,1.52,-18.62]})});
if(DATA.manager)ag('st:'+DATA.manager.id,mgr,DATA.manager.name+' · Manager',{stand:[11.15,-5.55],screen:[12.3,1.3,-4.7],eye:[12.5,1.75,-3.0]});`);

/* Nothing from the demo may survive. */
const demo = /Azeem|Al-Azeem|Lahore|Multan|Merch Million|Amigos|Sahiwal|Faisalabad|Sialkot|INV-0142|Steel sheds|shed|Visitors today|Next quarter/;
const left = scene.match(demo) || logo.match(demo);
if (left) throw new Error(`Demo content left in the scene: "${left[0]}" near ${scene.slice(Math.max(0, scene.indexOf(left[0]) - 80), scene.indexOf(left[0]) + 40)}`);
if (/document\.|\$\(/.test(scene)) throw new Error('buildScene must not touch the page; the app mounts it');

const out = `/* Office mode's 3D scene — generated by scripts/build-office-scene.mjs from
 * docs/office-mode/office-mode-v5.html. Do not edit by hand: change the
 * preview or the script and run it again. The app (src/components/Office/
 * OfficeView.tsx) loads three.js r128 (three.min.js beside this file, MIT)
 * and then this, only when Office mode is opened.
 * 3D models: characters by Quaternius and furniture by Kenney, both CC0. */
(function(){
let LOGO_TEXT='PC';
${logo}
${scene}
window.PCOfficeScene={buildScene,pcLogo,version:1};
})();
`;
fs.mkdirSync('public/office', { recursive: true });
fs.writeFileSync(OUT, out);
console.log(`Wrote ${OUT} (${(out.length / 1024).toFixed(0)} KB)`);
