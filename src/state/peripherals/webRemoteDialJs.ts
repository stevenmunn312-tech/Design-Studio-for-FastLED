/*
 * A Dial on a Web Remote page: a 270 degree ring dragged up and down, its
 * markup, style and script. Kept apart from the list page so a second page
 * can draw the same Dial.
 *
 * The script is the twin of `dialValueFromDrag` and `stepDisplayControlValue`
 * (components/DisplayEditor/displayRunPreview.ts): 120 px of upward drag
 * crosses the whole range, measured along the Dial's scale, and the result
 * lands on its step.
 */

/** Degrees of ring the Dial travels, its gap at the bottom. */
const SWEEP = 270
/** Pixels of drag that cross the whole range. */
const TRAVEL_PX = 120

/** The track and the value arc, `position` (0 to 1) along it. */
export function webRemoteDialSvg(position: number): string {
  const held = Number.isFinite(position) ? Math.max(0, Math.min(1, position)) : 0
  const arc = (name: string, sweep: number) => `<circle class="${name}" cx="50" cy="50" r="44" pathLength="360"`
    + ` stroke-dasharray="${Math.round(sweep * 1e6) / 1e6} 360" transform="rotate(135 50 50)"></circle>`
  return `<svg viewBox="0 0 100 100" aria-hidden="true">${arc('dk', SWEEP)}${arc('dv', SWEEP * held)}</svg>`
}

export const WEB_REMOTE_DIAL_STYLE = [
  '.dl{grid-column:1/-1;justify-self:center;position:relative;width:160px;height:160px;border-radius:50%;cursor:ns-resize;touch-action:none;user-select:none;-webkit-user-select:none}',
  '.dl:focus-visible{outline:2px solid var(--accent)}',
  '.dl svg{display:block;width:100%;height:100%;fill:none;stroke-width:10}.dk{stroke:var(--line)}.dv{stroke:var(--accent)}',
  '.dl .o{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:24px;color:var(--text)}',
].join('')

/*
 * `dpos` is a value's place along the travel and `dval` the value at a place;
 * `ddraw` shows a value on the ring and `dial` wires one up. They expect the
 * page's `q`, `show`, `slide`, `send` and `busy`, and for a log Dial
 * (`data-g`) `lp` and `lv` from `RANGE_SCALE_LOG_JS`.
 */
export const WEB_REMOTE_DIAL_JS = [
  'function dpos(c,x){if(c.dataset.g)return lp(c,x);var lo=+c.dataset.min,hi=+c.dataset.max;',
  'return hi>lo?Math.min(1,Math.max(0,(x-lo)/(hi-lo))):0;}',
  'function dval(c,p){p=Math.min(1,Math.max(0,p));if(c.dataset.g)return lv(c,p);',
  'var lo=+c.dataset.min;return lo+p*(+c.dataset.max-lo);}',
  `function ddraw(c,x){c.querySelector('.dv').setAttribute('stroke-dasharray',${SWEEP}*dpos(c,+x)+' 360');`,
  "c.querySelector('[role=slider]').setAttribute('aria-valuenow',(+x).toFixed(+c.dataset.d));}",
  'function dial(c,i,el){var d=null;',
  "el.addEventListener('pointerdown',function(e){if(d||e.button)return;el.setPointerCapture(e.pointerId);",
  'busy[i]=1;d={id:e.pointerId,y:e.clientY,p:dpos(c,+c.dataset.v),v:q(c,c.dataset.v),moved:false};});',
  // A tap or sideways jitter writes nothing: it would put a value the board
  // has since changed back again.
  "el.addEventListener('pointermove',function(e){if(!d||e.pointerId!==d.id)return;",
  `var x=q(c,dval(c,d.p-(e.clientY-d.y)/${TRAVEL_PX}));if(x!==d.v)d.moved=true;if(d.moved)slide(c,i,x);});`,
  "['pointerup','pointercancel','lostpointercapture'].forEach(function(n){el.addEventListener(n,function(e){",
  'if(!d||e.pointerId!==d.id)return;var moved=d.moved;d=null;delete busy[i];if(moved)send(i,+c.dataset.v);});});',
  "el.addEventListener('keydown',function(e){var k=e.key,x=+c.dataset.v,s=+c.dataset.step;",
  "if(k==='ArrowUp'||k==='ArrowRight')x+=s;else if(k==='ArrowDown'||k==='ArrowLeft')x-=s;",
  "else if(k==='Home')x=+c.dataset.min;else if(k==='End')x=+c.dataset.max;else return;",
  'e.preventDefault();x=q(c,x);show(c,x);send(i,x);});',
  "el.addEventListener('contextmenu',function(e){e.preventDefault();});}",
].join('\n')
