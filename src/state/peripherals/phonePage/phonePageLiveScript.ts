/*
 * How a designed phone page shows its live items. Part of the page's script:
 * static text, only for the types in use, and a reading only ever becomes text,
 * a number in a style or a digit in a path.
 *
 * `ls` holds one record for each item: `b` its box, `s` its screen, `k` its
 * kind, `o` the words a reading replaces and `z` what they are without one, `x`
 * what it should show and `j` what it does show. `paint` returns before
 * touching the page when those are the same or the item is on another screen,
 * and `draw` paints every item once a screen opens.
 *
 * A chart keeps its own history in `x`, a reading for each interval of the wall
 * clock with null for a gap; `v` is the latest reading, forgotten when the board
 * or the phone is away. `tick` takes as many as the time since the last one is
 * worth, so a phone that was locked shows how long. `t` is the last point of the
 * chart's time grid, and the timer `h` always waits for the next one: hiding the
 * page stops the timer but never moves the grid.
 */

import { DISPLAY_SWATCH_DARK_INK_LUMA } from '../../displays/displayRegistry'
import { DEFAULT_NUMBER_FORMAT, DISPLAY_TEXT_NO_READING, DISPLAY_TEXT_OVERFLOW } from '../../displays/displayText'
import type { PhonePagePart } from './phoneWidgetHtml'

/** The wait between polls while only controls show, and after a failure. */
export const POLL_MS = 1000
/** The wait with a reading on screen, or a chart on any: it keeps its history. */
export const LIVE_POLL_MS = 250
/** The wait with a Spectrum on screen. */
const SPECTRUM_POLL_MS = 100

/** The board or the phone is away: a chart has nothing to read. */
export const FORGET_LATEST_JS = 'ls.forEach(function(e){e.v=null;});'
/** The page is hidden: no chart wakes the phone, and none has anything to read. */
export const STOP_CHARTS_JS = 'ls.forEach(function(e){e.v=null;clearTimeout(e.h);});'
/** The page is back: the time away goes into each chart before a new reading does. */
export const CATCH_UP_JS = 'ls.forEach(function(e){if(e.t)tick(e);});'

/**
 * `formatNumberText` without the prefix and suffix, which are on the page
 * already. Padding, a plus sign and the digits a field holds cannot be authored
 * on a widget, so they are the format's defaults here.
 */
const NUMBER_JS = [
  'function nt(x,d){var k=Math.pow(10,d),n=x<0?-Math.round(-x*k):Math.round(x*k),a=Math.abs(n),w=Math.floor(a/k);',
  `return isFinite(n)?w>=${10 ** DEFAULT_NUMBER_FORMAT.maxIntegerDigits}?'${DISPLAY_TEXT_OVERFLOW}':(n<0?'-':'')+w+(+d?'.'+('000'+a%k).slice(-d):''):'${DISPLAY_TEXT_NO_READING}';}`,
].join('\n')

/** `formatTimecodeText`. */
const TIMECODE_JS = [
  "function tc(x,h){x=Math.max(0,Math.floor(x));var H=Math.floor(x/3600),m=Math.floor(x%3600/60),p=function(n){return(n<10?'0':'')+n;};",
  "return(h||H?H+':'+p(m):m)+':'+p(x%60);}",
].join('\n')

export function phonePageLiveScript(parts: ReadonlySet<PhonePagePart>): string {
  const has = (...any: PhonePagePart[]) => any.some((part) => parts.has(part))
  const charts = has('chart')
  const spectrum = has('spectrum')
  const moving = has('movingWords')
  return [
    "var ls=$('[data-l]').map(function(b){var o=b.querySelector('.y'),k=b.dataset.k;",
    `return{b:b,s:b.parentNode,k:k,o:o,z:o&&o.textContent,x:${charts ? "k==='h'?[]:null" : 'null'},j:'null'${has('swatch') ? ",n:b.getAttribute('aria-label')" : ''}};}),ln=0${moving ? ',mv=0' : ''};`,
    ...(spectrum ? ["function fs(){return ls.some(function(e){return e.k==='f'&&!e.s.hidden;});}"] : []),
    `function pace(){return ${spectrum ? `fs()?${SPECTRUM_POLL_MS}:` : ''}ls.some(function(e){return ${charts ? "e.k==='h'||" : ''}!e.s.hidden;})?${LIVE_POLL_MS}:${POLL_MS};}`,
    ...(has('number') ? [NUMBER_JS] : []),
    ...(has('timecode') ? [TIMECODE_JS] : []),
    ...(has('bar', 'gauge') ? [
      "function meter(c,x,t){var a=+c.dataset.min,b=+c.dataset.max,l=Math.min(a,b);c.setAttribute('aria-valuenow',x===null?l:Math.min(Math.max(a,b),Math.max(l,x)));c.setAttribute('aria-valuetext',x===null?'No reading':t);}",
    ] : []),

    'function paint(e){var x=e.x,j=JSON.stringify(x),c=e.b,d=c.dataset,o=e.o,k=e.k,t=null,p;if(e.s.hidden||j===e.j)return;e.j=j;',
    ...(has('number') ? ["if((k==='n'||k==='g')&&x!==null)t=nt(x,d.d);"] : []),
    ...(has('timecode') ? ["if(k==='t'&&x!==null)t=tc(x,d.w);"] : []),
    ...(has('words') || moving ? ["if(k==='s')t=x;"] : []),
    ...(moving ? ["if(k==='s'&&o.parentNode.classList.contains('q')){halt(o.parentNode);mv=1;}"] : []),
    ...(has('status') ? ["if(k==='o'){c.classList.toggle('on',x>0);if(x>0)t=d.on;}"] : []),
    ...(has('browser') ? ["if(k==='p'){if(p=o.nextSibling)p.textContent=x?x[1]+' of '+x[2]:'0 of 0';t=x&&x[0];}"] : []),
    ...(has('swatch') ? [
      "if(k==='c'){p='';if(x!==null){p='#'+('00000'+x.toString(16)).slice(-6).toUpperCase();var r=x>>16,g=x>>8&255,b=x&255;",
      `o.style.color=r*2126+g*7152+b*722>=${DISPLAY_SWATCH_DARK_INK_LUMA}?'#000':'#fff';t=(d.f&1?[p]:[]).concat(d.f&2?r+', '+g+', '+b:[]).join('\\n');}`,
      "o.style.background=p;c.setAttribute('aria-label',e.n+(p&&' '+p));}",
    ] : []),
    ...(has('bar') ? [
      `if(k==='b'){c.style.setProperty('--p',x===null?0:dpos(c,x));${has('zones')
        ? "p=x!==null&&(d.lo&&x<d.lo||d.hi&&x>d.hi);c.classList.toggle('al',!!p);meter(c,x,x+(p?', warning':''));" : "meter(c,x,x);"}}`,
    ] : []),
    ...(charts ? [
      "if(k==='h'){t='';x.forEach(function(v,i){i+=d.n-x.length;if(v===null||+d.max<=+d.min){p=0;return;}v=dpos(c,v);",
      `t+=${has('columns') ? "d.b?'M'+(i+.1)+' 1v-'+v.toFixed(4)+'h.8V1z':" : ''}(p?'L':'M')+i+' '+(1-v).toFixed(4);p=1;});}`,
    ] : []),
    ...(spectrum ? ["if(k==='f')t=(x||[]).map(function(h,i){return'M'+(i+.1)+' 255v-'+h+'h.8V255z';}).join('');"] : []),
    ...(charts || spectrum ? ["if(p=c.querySelector('.ch path'))p.setAttribute('d',t);"] : []),
    'if(o&&o.textContent!==(t=t===null?e.z:t))o.textContent=t;',
    ...(has('gauge') ? [
      "if(k==='g'){c.querySelector('.dv').setAttribute('stroke-dasharray',270*(x===null?0:dpos(c,x))+' 360');meter(c,x,o.parentNode.textContent);}",
    ] : []),
    '}',
    `function draw(){ls.forEach(paint);${moving ? 'if(mv){mv=0;roll();}' : ''}}`,

    ...(charts ? [
      'function tick(e){if(away)return;var t=Date.now(),d=e.b.dataset,k=e.t?Math.floor((t-e.t)/d.t):1;',
      // The first reading sets the grid, and so does a clock set back.
      'if(e.t&&k>=0)e.t+=k*d.t;else e.t=t;clearTimeout(e.h);e.h=setTimeout(function(){tick(e);},e.t+ +d.t-t);',
      'for(k=Math.min(k,d.n);k-->0;)e.x.push(e.v);e.x=e.x.slice(-d.n);paint(e);}',
    ] : []),
    // An answer asked for before one already shown says nothing newer.
    'function feed(v,s){if(s>=ln){ln=s;ls.forEach(function(e){var x=(v.l||[])[e.b.dataset.l];if(x===undefined)x=null;',
    `${charts ? "if(e.k==='h'){e.v=x;if(!e.t)tick(e);}else " : ''}${spectrum ? "if(e.k!=='f')" : ''}e.x=x;});}`,
    ...(spectrum ? ["if(v.f!==undefined)ls.forEach(function(e){if(e.k==='f')e.x=v.f;});"] : []),
    'draw();}',
  ].join('\n')
}
