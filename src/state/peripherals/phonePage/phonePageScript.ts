/*
 * The behaviour of a designed phone page. Static text, assembled from the
 * parts the page uses: what it knows about a control is in that control's
 * `data-` attributes, and no string becomes markup.
 *
 * Talking to the board. One queue (`Q`) holds every change and one change is
 * on its way at a time. A number still waiting is replaced by a newer one for
 * the same control, unless a press was queued after it; a press or release is
 * never replaced or moved. `ok` says whether the board is known to serve this
 * very page: 1 it is, 0 asking, -1 it is not answering or serves another.
 * Changes wait at 0 and are dropped at -1, so a page opened or shown again
 * after the board got a new sketch learns that before it drives anything.
 *
 * Replies. `/s` and `/set` answer with the same state, and either counts as a
 * poll. Every request takes a number (`N`), as does every change, and a reply
 * leaves a control alone while a finger holds it, while a change to it waits
 * or is on its way, and when it was asked for before that change was made.
 *
 * Pace. `next` alone sets the next poll: after the wait for what is on screen,
 * or three times the last answer's time when that is more, so a busy board is
 * asked less often. The answer to a change puts the poll off, being one itself,
 * except while a Spectrum shows: it carries no bars, and a drag would hold them
 * still. Changes never wait for a poll. A screen change counts the new screen's
 * wait from the last answer, so moving about while offline puts no retry off.
 *
 * Leaving. Hiding the page ends every gesture and sends what is left at once,
 * without waiting for replies and with `keepalive`, so nothing is left to
 * send later. A lost connection ends them too and sends nothing: the board
 * lets go of an unrepeated press by itself.
 */

import { RANGE_SCALE_LOG_JS, RANGE_TRAVEL_STEPS } from '../../rangeScale'
import { DISPLAY_MARQUEE_DEFAULT_SPEED } from '../../displays/displayRegistry'
import { PHONE_CANVAS } from '../../displays/phoneWidgets'
import { webRemoteDialJs, webRemotePositionJs } from '../webRemoteDialJs'
import { WEB_REMOTE_QUANTIZE_JS } from '../webRemotePageText'
import { CATCH_UP_JS, FORGET_LATEST_JS, phonePageLiveScript, POLL_MS, STOP_CHARTS_JS } from './phonePageLiveScript'
import type { PhonePagePart } from './phoneWidgetHtml'

/** The most the canvas is enlarged on a wide phone. */
const MAX_SCALE = 1.5
/** How long a request may go unanswered before the board counts as gone. */
const REPLY_TIMEOUT_MS = 5000
/** A held Button's repeat, well inside the board's 1.5 s release timeout. */
const HOLD_REPEAT_MS = 400
/** After a finger lifts from a drag the page ended: its last events are over. */
const CUT_CLEAR_MS = 500

/**
 * Moving text on the screen that opens: `t` is the text, `w` its box's width.
 * With live words `halt` stops one for its new text, and a Marquee goes on from
 * where the old text had come to, or from the right when it is too short to be
 * there.
 */
function rollScript(marquee: boolean, scroll: boolean, live: boolean): string[] {
  return [
    "function roll(){$('section:not([hidden]) .q').forEach(function(b){",
    "var t=b.firstChild,w=b.clientWidth,l=t.offsetWidth,m;if(b.on||!t.animate||!w||matchMedia('(prefers-reduced-motion:reduce)').matches)return;b.on=1;",
    `function run(a,z,ms){${live ? 'b.m=' : ''}m=t.animate([{transform:'translateX('+a+'px)'},{transform:'translateX('+z+'px)'}],{duration:ms,iterations:Infinity});}`,
    // A Marquee stands at the left edge, leaves, and enters from the right.
    ...(marquee ? [
      `if(b.dataset.q){run(w,-l,(w+l)/b.dataset.q*1000);m.currentTime=${live ? '(b.at===undefined?w:b.at<w+l?b.at:0)' : 'w'}/b.dataset.q*1000;${live ? 'b.d=w+l;' : ''}}`,
    ] : []),
    // A Text too long for its box goes round after a gap of three spaces.
    ...(scroll ? [
      "if('y' in b.dataset&&l>w){t.textContent+='\\u00a0\\u00a0\\u00a0';l=t.offsetWidth;",
      "var u=t.cloneNode(true);u.setAttribute('aria-hidden','true');t.appendChild(u);",
      `run(0,-l,Math.min(10000,Math.max(300,l/${DISPLAY_MARQUEE_DEFAULT_SPEED}*1000)));}`,
    ] : []),
    '});}',
    ...(live ? [
      `function halt(b){if(b.m){${marquee ? 'if(b.dataset.q)b.at=b.m.currentTime/1000*b.dataset.q%b.d;' : ''}b.m.cancel();b.m=0;}b.on=0;}`,
    ] : []),
  ]
}

export function phonePageScript(parts: ReadonlySet<PhonePagePart>): string {
  const has = (...any: PhonePagePart[]) => any.some((part) => parts.has(part))
  const range = has('slider', 'colour')
  const ranged = range || has('dial', 'step', 'choice')
  const drag = range || has('dial')
  const log = has('logSlider', 'logDial')
  const rolls = has('marquee', 'scroll')
  const place = has('logSlider') ? `c.dataset.g?Math.round(lp(c,x)*${RANGE_TRAVEL_STEPS}):x` : 'x'
  const ends = has('button') || drag
  const live = has('live')
  const spectrum = live && has('spectrum')
  const charts = live && has('chart')
  // Going to another screen changes how soon the next poll is due.
  const paced = live && has('goTo')
  // The browser has moved the range all the same, so the next answer sets it back.
  const ended = live ? "{c.v='';return;}" : 'return;'

  return [
    '(function(){',
    "var E=location.protocol==='about:',D=document,R=D.documentElement.dataset.r,F=D.getElementById('f'),P=D.getElementById('p'),O=D.getElementById('o'),",
    `Q=[],busy={},by={},cut={},beat={},fl={},mk={},sv={},nf=0,N=0,ok=0,ep=0,po=0,away=D.hidden,W=0${paced ? ',L=0' : ''},pt;`,
    'function $(s,e){return [].slice.call((e||D).querySelectorAll(s));}',
    "var cs=$('[data-i]');",
    // The keyboard of a Text Entry makes the page short, not turned.
    `function fit(){var w=innerWidth;${has('entry') ? "if(F.w===w&&(D.activeElement||0).type==='text')return;F.w=w;" : ''}`
      + `var s=Math.min(w>innerHeight?1:${MAX_SCALE},w/${PHONE_CANVAS.width});`,
    `P.style.transform='scale('+s+')';F.style.width=${PHONE_CANVAS.width}*s+'px';F.style.height=F.dataset.h*s+'px';}`,
    ...(ranged ? [WEB_REMOTE_QUANTIZE_JS] : []),
    ...(log ? [RANGE_SCALE_LOG_JS] : []),
    ...(drag || (live && has('bar', 'gauge', 'chart')) ? [webRemotePositionJs(log)] : []),
    ...(has('dial') ? [webRemoteDialJs(has('logDial'), true)] : []),
    ...(rolls ? rollScript(has('marquee'), has('scroll'), has('movingWords')) : []),
    ...(live ? [phonePageLiveScript(parts)] : []),

    // What a control shows.
    // `v` lets an answer pass over a control that shows its value already: with
    // live items they come several times a second.
    `function show(c,x){c.dataset.v=x;${live ? "c.v=''+x;" : ''}var k=c.dataset.k,e;`,
    ...(has('button') ? ["if(k==='press')c.classList.toggle('p',x>=0.5);"] : []),
    ...(has('toggle') ? ["if(k==='latch'){c.setAttribute('aria-pressed',x>=0.5);if(e=c.querySelector('.z'))e.textContent=x>=0.5?c.dataset.on:c.dataset.off;}"] : []),
    ...(has('choice') ? ["if(k==='choice')$('.o',c).forEach(function(b){b.setAttribute('aria-pressed',+b.dataset.o===Math.round(x));});"] : []),
    ...(has('entry') ? ["if(k==='text'&&D.activeElement!==(e=c.querySelector('input')))e.value=x;"] : []),
    ...(drag ? [`if(k==='range'||k==='hue'){c.style.setProperty('--p',dpos(c,+x));${range ? `if(e=c.querySelector('input'))e.value=${place};` : ''}`
      + `${has('logSlider') ? "if(e&&c.dataset.g)e.setAttribute('aria-valuetext',(+x).toFixed(+c.dataset.d));" : ''}}`] : []),
    ...(has('dial', 'step') ? ["if(e=c.querySelector('.v'))e.textContent=(+x).toFixed(+c.dataset.d);"] : []),
    ...(has('dial') ? ["if(c.querySelector('.dl'))ddraw(c,x);"] : []),
    '}',

    // Sending.
    'function wait(i){return fl[i]||Q.some(function(e){return e.i===i;});}',
    'function send(i,v,p){if(ok<0)return;mk[i]=++N;if(!p){if(sv[i]===v)return;sv[i]=v;',
    'for(var j=Q.length;j--&&!Q[j].p;)if(Q[j].i===i){Q[j].v=v;return;}}Q.push({i:i,v:v,p:p});pump();}',
    'function pump(){while(Q.length&&ok>0&&(!nf||away)){var e=Q.shift();',
    "if(E)parent.postMessage({fls:'wr',op:'set',i:e.i,v:e.v},'*');else{nf++;fl[e.i]=(fl[e.i]||0)+1;ask('/set',e);}}}",
    // `y` gets the reply, or nothing when none came. One from before the page
    // was hidden (`ep`) says nothing about now.
    'function ask(u,e){var g=ep,s=++N,t=Date.now(),a=new AbortController(),',
    `k=setTimeout(function(){a.abort();},${REPLY_TIMEOUT_MS}),y=function(v){clearTimeout(k);if(g!==ep)return;`,
    `W=v?3*(Date.now()-t):0;if(e){nf--;fl[e.i]--;}else po=0;if(v)apply(v,s);else lost();if(e)mk[e.i]=++N;pump();${spectrum ? 'if(!e||!v||!fs())' : ''}next();},`,
    "o={signal:a.signal,cache:'no-store'};",
    "if(e){o.method='POST';o.keepalive=true;o.headers={'Content-Type':'application/x-www-form-urlencoded'};o.body='i='+e.i+'&v='+encodeURIComponent(e.v);}",
    'fetch(u,o).then(function(r){if(!r.ok)throw 0;return r.json();}).then(y,function(){y();});}',
    paced
      ? `function next(g){var w=ok<0?${POLL_MS}:Math.max(pace(),W),t=Date.now();clearTimeout(pt);if(!g)L=t;if(!po&&!away)pt=setTimeout(poll,Math.min(w,L+w-t));}`
      : `function next(){clearTimeout(pt);if(!po&&!away)pt=setTimeout(poll,${live ? `ok<0?${POLL_MS}:Math.max(pace(),W)` : `Math.max(${POLL_MS},W)`});}`,
    `function poll(){clearTimeout(pt);if(po||away)return;if(E){parent.postMessage({fls:'wr',op:'get'${spectrum ? ',f:+fs()' : ''}},'*');next();return;}`
      + `po=1;ask('/s'${spectrum ? "+(fs()?'?f=1':'')" : ''});}`,

    // Receiving.
    `function lost(){ok=-1;O.hidden=false;${ends ? 'end();' : ''}Q=[];sv={};${charts ? FORGET_LATEST_JS : ''}}`,
    // The board serves another page: its control numbers are not these. Load
    // it, once; a second look at the same one is a stale copy of this page.
    'function apply(v,s){var r=String((v||0).r);if(r!==R){lost();',
    "if(!E&&history.state!==r){history.replaceState(r,'');location.reload();}return;}",
    'ok=1;if(!O.hidden)O.hidden=true;cs.forEach(function(c){var i=+c.dataset.i,x=(v.c||[])[i];',
    "if(!busy[i]&&!wait(i)&&!(mk[i]>s)&&(typeof x==='number'||typeof x==='string')){delete sv[i];"
      + `${live ? "if(c.v!==''+x)" : ''}show(c,x);}});`
      + `${live ? 'feed(v,s);' : ''}pump();}`,
    "if(E)addEventListener('message',function(e){if(e.source===parent&&e.data&&e.data.fls==='wr')apply(e.data.v,++N);});",

    // Gestures. `busy` is 1 from the touch and 2 once it has moved the value.
    ...(drag ? ['function slide(c,i,x){x=q(c,x);show(c,x);if(busy[i])busy[i]=2;send(i,x);}'] : []),
    ...(has('button') ? [
      // `by` is what holds the Button: a pointer's id, a key or a click. Only
      // that lets go of it, or the page itself, which names nothing.
      `function down(c,i,w){if(busy[i])return;busy[i]=1;by[i]=w;show(c,1);send(i,1,1);beat[i]=setInterval(function(){if(!wait(i))send(i,1,1);},${HOLD_REPEAT_MS});}`,
      `function up(c,i,w${has('goTo') ? ',g' : ''}){if(!busy[i]||w!==undefined&&w!==by[i])return;clearInterval(beat[i]);delete busy[i];show(c,0);send(i,0,1);${has('goTo') ? 'if(g&&c.dataset.go)go(+c.dataset.go);' : ''}}`,
    ] : []),
    ...(ends ? [
      "function end(){cs.forEach(function(c){var i=+c.dataset.i,b=busy[i];if(!b||c.dataset.k==='text')return;",
      ...(has('button') ? ["if(c.dataset.k==='press'){up(c,i);return;}"] : []),
      ...(drag ? ['cut[i]=++N;delete busy[i];if(b>1)send(i,+c.dataset.v);'] : []),
      '});}',
    ] : []),
    ...(has('goTo') ? [
      `function go(n){end();${spectrum ? "ls.forEach(function(e){if(e.k==='f'&&e.s.hidden)e.x=null;});" : ''}$('section').forEach(function(s,j){s.hidden=j!==n;if(j===n)s.focus({preventScroll:true});});${live ? 'draw();next(1);' : ''}${rolls ? 'roll();' : ''}}`,
    ] : []),

    'cs.forEach(function(c){var i=+c.dataset.i,k=c.dataset.k;',
    ...(has('button') ? [
      "if(k==='press'){c.addEventListener('pointerdown',function(e){if(e.button)return;c.setPointerCapture(e.pointerId);down(c,i,e.pointerId);});",
      "c.addEventListener('pointerup',function(e){up(c,i,e.pointerId,1);});",
      "['pointercancel','lostpointercapture','blur'].forEach(function(n){c.addEventListener(n,function(e){up(c,i,e.pointerId);});});",
      // The other screen is open before the browser turns the touch into mouse
      // events and a click, which would land on whatever is there now.
      ...(has('goTo') ? ["if(c.dataset.go)c.addEventListener('touchend',function(e){e.preventDefault();});"] : []),
      "c.addEventListener('keydown',function(e){if(e.key===' '||e.key==='Enter'){e.preventDefault();down(c,i,'k');}});",
      "c.addEventListener('keyup',function(e){if(e.key===' '||e.key==='Enter'){e.preventDefault();up(c,i,'k',1);}});",
      // A click no finger or key made: a screen reader's.
      "c.addEventListener('click',function(e){if(!e.detail){down(c,i,'c');up(c,i,'c',1);}});",
      "c.addEventListener('contextmenu',function(e){e.preventDefault();});}",
    ] : []),
    ...(has('toggle') ? ["if(k==='latch')c.addEventListener('click',function(){var x=+c.dataset.v>=0.5?0:1;show(c,x);send(i,x);});"] : []),
    ...(has('choice') ? ["if(k==='choice')$('.o',c).forEach(function(b){b.addEventListener('click',function(){var x=q(c,b.dataset.o);show(c,x);send(i,x);});});"] : []),
    ...(has('step') ? ["$('.m',c).forEach(function(b){b.addEventListener('click',function(){var x=q(c,+c.dataset.v+b.dataset.s*c.dataset.step);show(c,x);send(i,x);});});"] : []),
    ...(has('entry') ? [
      "if(k==='text'){var t=c.querySelector('input');t.addEventListener('focus',function(){busy[i]=1;});",
      // Left without confirming, the field goes back to the confirmed text.
      "t.addEventListener('blur',function(){delete busy[i];t.value=c.dataset.v;});",
      "c.querySelector('form').addEventListener('submit',function(e){e.preventDefault();show(c,t.value);send(i,t.value);t.blur();});}",
    ] : []),
    ...(has('dial') ? ["if(c.querySelector('.dl'))dial(c,i,c.querySelector('.dl'));"] : []),
    ...(range ? [
      "var r=c.querySelector('input[type=range]');if(r){",
      ...(has('logSlider') ? [
        // The twin of `logTravelValue`: a move too small to reach the next
        // step still moves one, or an arrow key could not leave the bottom.
        'var rv=function(){if(!c.dataset.g)return r.value;var v=+c.dataset.v,',
        `x=q(c,lv(c,r.value/${RANGE_TRAVEL_STEPS})),d=r.value-Math.round(lp(c,v)*${RANGE_TRAVEL_STEPS});return x===v&&d?v+(d>0?1:-1)*c.dataset.step:x;};`,
      ] : ['var rv=function(){return r.value;};']),
      "r.addEventListener('pointerdown',function(){busy[i]=1;cut[i]=0;});r.addEventListener('keydown',function(){cut[i]=0;});",
      // A drag the page ended stays ended until that finger is gone. A range
      // reports a last change just after the finger lifts, so not at once. A
      // screen reader then moves the range with nothing but these events.
      `['pointerup','pointercancel'].forEach(function(n){r.addEventListener(n,function(){var z=cut[i];if(z)setTimeout(function(){if(cut[i]===z)cut[i]=0;},${CUT_CLEAR_MS});});});`,
      `r.addEventListener('input',function(){if(cut[i])${ended}busy[i]=2;slide(c,i,rv());});`,
      `r.addEventListener('change',function(){if(cut[i])${ended}slide(c,i,rv());delete busy[i];});`,
      "['pointerup','pointercancel','blur'].forEach(function(n){r.addEventListener(n,function(){var b=busy[i];delete busy[i];if(b>1)send(i,+c.dataset.v);});});}",
    ] : []),
    '});',

    // Hiding, showing, turning.
    `function hide(){${ends ? 'end();' : ''}away=1;pump();Q=[];fl={};mk={};sv={};nf=po=ok=0;ep++;clearTimeout(pt);${charts ? STOP_CHARTS_JS : ''}}`,
    `function back(){if(away&&!D.hidden){away=0;${charts ? CATCH_UP_JS : ''}poll();}}`,
    "D.addEventListener('visibilitychange',function(){if(D.hidden)hide();else back();});",
    "addEventListener('pagehide',hide);addEventListener('pageshow',back);",
    `addEventListener('resize',fit);fit();${rolls ? 'roll();' : ''}poll();`,
    '})();',
  ].join('\n')
}
