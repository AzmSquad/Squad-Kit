import fs from 'node:fs';
import { createHmac, randomBytes } from 'node:crypto';
import type { Hono } from 'hono';
import { readTicket, type BoardPaths } from '../../board/store.js';
import { allowedFile, ticketFolders } from '../../engine/conversations.js';
import { timingSafeEqualHex } from '../auth.js';

/** Signs mockup links for this run of the board only. */
const MOCKUP_SECRET = randomBytes(32);

function mockupKey(id: string, file: string): string {
  return createHmac('sha256', MOCKUP_SECRET).update(`${id}\0${file}`).digest('hex');
}

/** An HTML file inside the ticket's own folders, at most 5 MB, or null. */
function mockupFile(bp: BoardPaths, id: string, asked: string): string | null {
  const t = readTicket(bp, id);
  if (!t || !/\.html?$/i.test(asked)) return null;
  const file = allowedFile(asked.replace(/^file:\/\//, ''), ticketFolders(t, bp));
  return file && fs.statSync(file).size <= 5 * 1024 * 1024 ? file : null;
}

/**
 * Added at the very end of every mockup page: Esc pressed inside it closes the board's viewer (components/MockupViewer.tsx).
 * The page stays sealed, so it can only tell the frame around it, with no words of its own; the viewer listens to that
 * one frame. A mockup that uses Esc itself (it calls preventDefault) keeps it.
 */
export const MOCKUP_ESCAPE = `<script>addEventListener('keydown',function(e){if(e.key==='Escape'&&!e.defaultPrevented)parent.postMessage({squadKit:'mockup-escape'},'*')})</script>`;

/**
 * Pins on the mockup (BUG-4.1), next to MOCKUP_ESCAPE. The page is sealed, so only a script inside it can see what was
 * clicked. It says `mockup-ready` to its own frame; the board answers with `mockup-pins`: comment mode on or off and the
 * pins to draw. In comment mode a click does not press the mockup's own buttons: it reports `mockup-pin` with its place
 * on the page, its place inside the element and the element (its words, its kind, the part of the screen it sits in, its
 * id and its path). It draws each pin on its element, found again by its id, then its words, then its place in the page,
 * so a pin stays on its label when the label moved on a new mockup; sent pins it cannot find come back as
 * `mockup-found` `missing`. The board checks every field again (components/MockupPins.tsx, board/mockup-pins.ts).
 */
export const MOCKUP_PINS = `<script>(function(){
var host=null,root=null,box=null,comment=false,pins=[],missing='',timer=0;
function send(m){parent.postMessage(m,'*')}
function clip(s,n){s=String(s==null?'':s).replace(/\\s+/g,' ').trim();return s.length>n?s.slice(0,n-1)+'\\u2026':s}
function pc(v){v=Math.round(+v*10)/10;return v>=0?(v>100?100:v):0}
function words(el){var a=el.getAttribute&&(el.getAttribute('aria-label')||el.getAttribute('alt')||el.getAttribute('placeholder')||el.getAttribute('title'));
if(a)return clip(a,80);if(el.tagName==='INPUT'||el.tagName==='TEXTAREA'||el.tagName==='SELECT')return clip(el.value,80);
if(el===document.body||el===document.documentElement)return '';return clip(el.innerText==null?el.textContent:el.innerText,80)}
var LAND={HEADER:'header',NAV:'navigation',FOOTER:'footer',ASIDE:'side panel',MAIN:'main area',FORM:'form',DIALOG:'dialog'};
var PLAIN=/^(flex|grid|row|col|cols|container|wrapper|wrap|inner|outer|box|clearfix|active|open|show|hidden|dark|light)$/;
function name(a){var c='';if(typeof a.className==='string'){var cs=a.className.split(/\\s+/);for(var i=0;i<cs.length;i++)if(/^[A-Za-z][A-Za-z_-]{2,40}$/.test(cs[i])&&!PLAIN.test(cs[i])){c=cs[i];break}}
return clip(String(a.getAttribute('aria-label')||(a.id&&/^[A-Za-z][A-Za-z_-]{2,40}$/.test(a.id)?a.id:'')||c).replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[-_]+/g,' ').toLowerCase(),60)}
function area(el){for(var a=el.parentElement;a&&a!==document.body&&a!==document.documentElement;a=a.parentElement){var land=LAND[a.tagName],nm=name(a);
if(land)return nm&&nm.indexOf(land)<0?nm+' '+land:(nm||land);if(nm)return nm}return ''}
function tag(el){var t=el.tagName.toLowerCase();return /^[a-z][a-z0-9-]{0,30}$/.test(t)?t:'div'}
function path(el){if(el===document.documentElement)return 'html';var p=[];for(var e=el;e&&e.nodeType===1;e=e.parentElement){var t=e.tagName.toLowerCase();if(e===document.body){p.unshift('body');break}
if(e===document.documentElement||!/^[a-z][a-z0-9-]*$/.test(t))return '';var k=1;for(var s=e.previousElementSibling;s;s=s.previousElementSibling)if(s.tagName===e.tagName)k++;p.unshift(t+':nth-of-type('+k+')')}
var r=p.join('>');return r.length>400?'':r}
function describe(el){var d={tag:tag(el)},w=words(el),r=el.getAttribute('role'),a=area(el),p=path(el);if(w)d.text=w;if(r&&/^[a-z][a-z-]{0,30}$/.test(r))d.role=r;if(a)d.area=a;
if(el.id&&el.id.length<=100)d.id=el.id;if(p)d.path=p;return d}
function find(e){var el=null,i;if(!e||!e.tag)return null;
if(e.id){el=document.getElementById(e.id);if(el&&el.tagName.toLowerCase()!==e.tag)el=null}
if(!el&&e.text){var all=document.getElementsByTagName(e.tag);for(i=0;i<all.length;i++)if(words(all[i])===e.text){el=all[i];break}}
if(!el&&e.path){try{el=document.querySelector(e.path)}catch(x){el=null}if(el&&el.tagName.toLowerCase()!==e.tag)el=null}
return el}
function ensure(){if(host)return;host=document.createElement('squad-kit-pins');host.style.cssText='all:initial;position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none';
root=host.attachShadow?host.attachShadow({mode:'closed'}):host;var st=document.createElement('style');
st.textContent='.p{position:absolute;transform:translate(-50%,-50%);pointer-events:none;font:700 12px/1 system-ui,sans-serif}'+
'.b{display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:#2f6feb;color:#fff;border:2px solid #fff;box-shadow:0 1px 5px rgba(0,0,0,.45)}'+
'.s .b{background:#8a929c}.t{position:absolute;left:28px;top:5px;padding:2px 5px;border-radius:4px;background:#8a929c;color:#fff;font-size:10px;font-weight:600;white-space:nowrap}'+
'.h{position:absolute;outline:2px dashed #2f6feb;outline-offset:1px;pointer-events:none;border-radius:3px}';
root.appendChild(st);document.documentElement.appendChild(host)}
function draw(report){ensure();while(root.childNodes.length>1)root.removeChild(root.lastChild);var gone=[],d=document.documentElement,W=Math.max(d.scrollWidth,1),H=Math.max(d.scrollHeight,1);
for(var i=0;i<pins.length;i++){var p=pins[i];if(!p||typeof p.n!=='number')continue;var el=find(p.el),x,y;
if(el){var r=el.getBoundingClientRect();x=r.left+scrollX+r.width*(+p.dx||0)/100;y=r.top+scrollY+r.height*(+p.dy||0)/100}
else if(p.sent){gone.push(p.n);continue}else{x=W*(+p.x||0)/100;y=H*(+p.y||0)/100}
var g=document.createElement('div');g.className='p'+(p.sent?' s':'');g.style.left=x+'px';g.style.top=y+'px';var b=document.createElement('div');b.className='b';b.textContent=String(p.n);g.appendChild(b);
if(p.sent){var t=document.createElement('div');t.className='t';t.textContent='sent';g.appendChild(t)}root.appendChild(g)}
if(box&&comment)root.appendChild(box);var m=gone.join(',');if(report||m!==missing){missing=m;send({squadKit:'mockup-found',missing:gone})}}
function stop(e){if(!comment)return;e.preventDefault();e.stopImmediatePropagation()}
['pointerdown','pointerup','mousedown','mouseup','dblclick','auxclick','contextmenu','submit'].forEach(function(t){addEventListener(t,stop,true)});
addEventListener('click',function(e){if(!comment)return;e.preventDefault();e.stopImmediatePropagation();var el=e.target;if(el&&el.nodeType!==1)el=el.parentElement;if(!el||el===host)return;
var d=document.documentElement,W=Math.max(d.scrollWidth,1),H=Math.max(d.scrollHeight,1),r=el.getBoundingClientRect();
send({squadKit:'mockup-pin',x:pc(e.pageX/W*100),y:pc(e.pageY/H*100),dx:pc(r.width?(e.clientX-r.left)/r.width*100:50),dy:pc(r.height?(e.clientY-r.top)/r.height*100:50),el:describe(el)})},true);
addEventListener('mousemove',function(e){if(!comment||!e.target||e.target.nodeType!==1||e.target===host)return;ensure();if(!box){box=document.createElement('div');box.className='h'}
var r=e.target.getBoundingClientRect();box.style.left=r.left+scrollX+'px';box.style.top=r.top+scrollY+'px';box.style.width=r.width+'px';box.style.height=r.height+'px';if(box.parentNode!==root)root.appendChild(box)},true);
addEventListener('message',function(e){var m=e.data;if(e.source!==parent||!m||m.squadKit!=='mockup-pins')return;comment=!!m.comment;pins=Array.isArray(m.pins)?m.pins.slice(0,100):[];
d0().classList.toggle('squad-kit-commenting',comment);if(!comment&&box&&box.parentNode)box.parentNode.removeChild(box);clearInterval(timer);timer=pins.length?setInterval(function(){draw(false)},600):0;draw(true)});
function d0(){return document.documentElement}
var cur=document.createElement('style');cur.textContent='html.squad-kit-commenting,html.squad-kit-commenting *{cursor:crosshair!important}';(document.head||d0()).appendChild(cur);
addEventListener('resize',function(){if(pins.length)draw(false)});addEventListener('scroll',function(){if(pins.length)draw(false)},true);addEventListener('load',function(){if(pins.length)draw(false)});
send({squadKit:'mockup-ready'})})()</script>`;

/**
 * An HTML mockup an agent made, shown in a sandboxed frame. The frame gets a key for that one file, never the board's
 * token, because the mockup's own scripts can read their address.
 */
export function mountMockupApi(app: Hono, bp: BoardPaths): void {
  app.get('/api/v1/tickets/:id/mockup-link', (c) => {
    const id = c.req.param('id');
    const file = mockupFile(bp, id, c.req.query('path') ?? '');
    if (!file) return c.json({ error: 'not found' }, 404);
    return c.json({ url: `/mockup/${encodeURIComponent(id)}?path=${encodeURIComponent(file)}&k=${mockupKey(id, file)}` });
  });

  // Outside /api, so no token: the key proves the board handed out this link. Sent with its own sealed policy.
  app.get('/mockup/:id', (c) => {
    const id = c.req.param('id');
    const file = mockupFile(bp, id, c.req.query('path') ?? '');
    const k = c.req.query('k') ?? '';
    if (!file || !timingSafeEqualHex(k, mockupKey(id, file))) return c.text('not found', 404);
    return new Response(Buffer.concat([fs.readFileSync(file), Buffer.from(`\n${MOCKUP_PINS}\n${MOCKUP_ESCAPE}\n`)]), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store' } });
  });
}
