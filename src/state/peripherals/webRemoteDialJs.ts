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

/** The list page's ring, in its own 100 unit square; its stroke is in the style. */
const LIST_RING = { size: 100, radius: 44, inside: '' }

interface Ring {
  size: number
  radius: number
  inside: string
  /** Turn the two arcs as one group, so they cannot be painted apart. */
  grouped?: boolean
}

/**
 * The track and the value arc, `position` (0 to 1) along it. A page that
 * draws its own ring gives its size and radius, and what else goes in it.
 */
export function webRemoteDialSvg(position: number, { size, radius, inside, grouped }: Ring = LIST_RING): string {
  const held = Number.isFinite(position) ? Math.max(0, Math.min(1, position)) : 0
  const centre = size / 2
  // The list page turns each arc itself, and serves the bytes it always has.
  const turn = `transform="rotate(135 ${centre} ${centre})"`
  const arc = (name: string, sweep: number) => `<circle class="${name}" cx="${centre}" cy="${centre}" r="${radius}" pathLength="360"`
    + ` stroke-dasharray="${Math.round(sweep * 1e6) / 1e6} 360"${grouped ? '' : ` ${turn}`}></circle>`
  const arcs = `${arc('dk', SWEEP)}${arc('dv', SWEEP * held)}`
  return `<svg viewBox="0 0 ${size} ${size}" aria-hidden="true">${grouped ? `<g ${turn}>${arcs}</g>` : arcs}${inside}</svg>`
}

export const WEB_REMOTE_DIAL_STYLE = [
  '.dl{grid-column:1/-1;justify-self:center;position:relative;width:160px;height:160px;border-radius:50%;cursor:ns-resize;touch-action:none;user-select:none;-webkit-user-select:none}',
  '.dl:focus-visible{outline:2px solid var(--accent)}',
  '.dl svg{display:block;width:100%;height:100%;fill:none;stroke-width:10}.dk{stroke:var(--line)}.dv{stroke:var(--accent)}',
  '.dl .o{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:24px;color:var(--text)}',
].join('')

/**
 * `dpos(c, x)`: a value's place along its control's travel, 0 to 1. With a
 * log control (`data-g`) the page also carries `RANGE_SCALE_LOG_JS`.
 */
export function webRemotePositionJs(log: boolean): string {
  return [
    `function dpos(c,x){${log ? 'if(c.dataset.g)return lp(c,x);' : ''}var lo=+c.dataset.min,hi=+c.dataset.max;`,
    'return hi>lo?Math.min(1,Math.max(0,(x-lo)/(hi-lo))):0;}',
  ].join('\n')
}

/**
 * `dval` is the value at a place along the travel, `ddraw` shows a value on
 * the ring and `dial` wires one up. They expect `dpos` and the page's `q`,
 * `show`, `slide`, `send` and `busy`; `log` is whether a Dial on the page is.
 *
 * With `endable` the page can end a drag under the finger by clearing its
 * `busy`: the rest of that touch then does nothing.
 */
export function webRemoteDialJs(log: boolean, endable = false): string {
  const held = endable ? '(d&&(busy[i]||(d=null)))' : 'd'
  return [
    `function dval(c,p){p=Math.min(1,Math.max(0,p));${log ? 'if(c.dataset.g)return lv(c,p);' : ''}`,
    'var lo=+c.dataset.min;return lo+p*(+c.dataset.max-lo);}',
    `function ddraw(c,x){c.querySelector('.dv').setAttribute('stroke-dasharray',${SWEEP}*dpos(c,+x)+' 360');`,
    "c.querySelector('[role=slider]').setAttribute('aria-valuenow',(+x).toFixed(+c.dataset.d));}",
    'function dial(c,i,el){var d=null;',
    `el.addEventListener('pointerdown',function(e){if(${held}||e.button)return;el.setPointerCapture(e.pointerId);`,
    'busy[i]=1;d={id:e.pointerId,y:e.clientY,p:dpos(c,+c.dataset.v),v:q(c,c.dataset.v),moved:false};});',
    // A tap or sideways jitter writes nothing: it would put a value the board
    // has since changed back again.
    `el.addEventListener('pointermove',function(e){if(!${held}||e.pointerId!==d.id)return;`,
    `var x=q(c,dval(c,d.p-(e.clientY-d.y)/${TRAVEL_PX}));if(x!==d.v)d.moved=true;if(d.moved)slide(c,i,x);});`,
    "['pointerup','pointercancel','lostpointercapture'].forEach(function(n){el.addEventListener(n,function(e){",
    `if(!${held}||e.pointerId!==d.id)return;var moved=d.moved;d=null;delete busy[i];if(moved)send(i,+c.dataset.v);});});`,
    "el.addEventListener('keydown',function(e){var k=e.key,x=+c.dataset.v,s=+c.dataset.step;",
    "if(k==='ArrowUp'||k==='ArrowRight')x+=s;else if(k==='ArrowDown'||k==='ArrowLeft')x-=s;",
    "else if(k==='Home')x=+c.dataset.min;else if(k==='End')x=+c.dataset.max;else return;",
    'e.preventDefault();x=q(c,x);show(c,x);send(i,x);});',
    "el.addEventListener('contextmenu',function(e){e.preventDefault();});}",
  ].join('\n')
}
