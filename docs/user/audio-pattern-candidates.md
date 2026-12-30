# Audio pattern release candidates

The Audio Reactive shelf holds 133 bundled candidates for audition (`bundled-audio-1` to
`bundled-audio-133`, in `AUDIO_BUNDLED_PATTERNS`; a test pins the count and the ids).
The final release selection is 50 app patterns and 50 community patterns; that split has
not been made.

The first 72 ids are unchanged. Fourteen saved library patterns follow (73-86), then
fourteen new musical scenes (87-100) and the thirty patterns of the bonus pack (101-130), then three game scenes (131-133). Exact copies of the promoted saved patterns are
deduplicated when the library loads; their disk files are kept. A saved personal copy of
a promoted pattern that the bundled version has since diverged from stays in the library
beside it.

## Energy response

Every candidate ends with a shared energy stage, except twelve of the fourteen promoted
patterns. Peacock Mosaic Drift and Prism Fracture carry it, saved in their graphs. While
the music is quiet the pattern rests subdued; as it gets louder it gains colour, then full
brightness. The response follows smoothed loudness, not individual beats or the
peak-relative Energy output. Patterns that already dim in quiet passages rest brighter in
that stage so the two do not multiply into black. The stage is ordinary editable nodes
(`dynEnergy`, `dynColor`, `dynGlitter`, `dynBrightness`) at the right of each graph when
it is instantiated as a copy. The tuning table is `src/state/patterns/energyDynamics.ts`.

## Promoted saved patterns (73-86)

They keep their original ports, graphs and settings; promotion does not retrofit the newer
audio rig into these user-authored graphs (except the energy stage on the two named above).

| Id | Pattern | Id | Pattern |
|---|---|---|---|
| `bundled-audio-73` | Aurora Voice | `bundled-audio-80` | Neon Prism EQ |
| `bundled-audio-74` | Cascade Surge | `bundled-audio-81` | Citrus Spectrum Bars |
| `bundled-audio-75` | Cinder Storm | `bundled-audio-82` | Peacock Mosaic Drift |
| `bundled-audio-76` | Event Horizon | `bundled-audio-83` | Polar Bloom |
| `bundled-audio-77` | Fractal Voyage | `bundled-audio-84` | Prism Fracture |
| `bundled-audio-78` | Monsoon Echo | `bundled-audio-85` | Psydance |
| `bundled-audio-79` | Sunset Bloom Spectrum | `bundled-audio-86` | Ultraviolet Kaleido Pulse |

## New musical scenes (87-100)

Each scene has a smoothed energy response, a scene-specific buildup gesture, a visible
drop gesture with a decaying envelope, and a short fade into silence. The shared
brightness stage leaves headroom for accents; the shared energy stage adds only its colour
lift here, because the scenes' own exposure already rests low. Graphs are ordinary
editable nodes when instantiated as copies.

| Id | Scene | Best on | Key drivers |
|---|---|---|---|
| `bundled-audio-87` | Noctilucent Origami | matrix, ring | bass opens and shuts the folds, energy slides the sheet; build deepens the shadows, drop spreads the coral side |
| `bundled-audio-88` | Copper Circuit Tide | matrix | treble detail; build bends circuits, drop reconnects the maze |
| `bundled-audio-89` | Chromafluid Cathedral | matrix | loudness moves the colours through pointed arches, bass bends them; build crowds more arches in, drop throws them wide |
| `bundled-audio-90` | Mycelium Crescendo | matrix | build accelerates structure, drop seeds a new organism |
| `bundled-audio-91` | Harmonic Lantern Loom | matrix | energy slides the weave, vocals widen its lanterns, pitch tints them; builds swell them, drops open them wide |
| `bundled-audio-92` | Abyssal Julia Bloom | matrix | vocals reshape islands, build dives, drop pulls back |
| `bundled-audio-93` | Opal Resonance Basin | matrix | beat ripples, energy sets how fast the bands travel; build extends the resonance |
| `bundled-audio-94` | Resonant Velvet | matrix | loudness draws the folds along, bass swings them; build brings out the sheen, drop throws the folds wide |
| `bundled-audio-95` | Silk Attractor | matrix | energy draws the cloth along, each beat deepens its folds, stereo balance tilts; build raises the sheen, drop opens it |
| `bundled-audio-96` | Moonflower Release | matrix, ring | bass breath, bar-synchronised texture |
| `bundled-audio-97` | Interference Loom | matrix | confident pitch selects Lissajous ratios |
| `bundled-audio-98` | String Meteor Pact | string | bass spikes and drops launch meteors |
| `bundled-audio-99` | String Stereo Lanterns | string | left and right levels drive separate scanners |
| `bundled-audio-100` | String Harmonic Tide | string | confident key colours the tide, bar phase scrolls the palette |

## Audio behaviour and fallbacks

- Audio Features supplies energy (relative to the recent peak), absolute loudness and
  vocals. Smooth nodes keep instant changes from jerking continuous motion.
- Song Structure supplies buildup progress, downbeats, mood and drop events. A drop event
  drives an attack-and-decay envelope so a one-frame detection reads as a gesture, and the
  detected drop impact is held for it: stronger drops respond more.
- Vibe supplies relative band levels and spikes. They are explicitly clamped and mapped;
  they are not assumed to fit 0-1.
- Pitch and key controls check confidence and fall back to musical defaults or held notes,
  so unpitched percussion does not force arbitrary pitch changes.
- Frequency Band isolates a range. Stereo scenes use channel levels and balance; mono
  sources use the normal channel fallback.
- Beat Phase supplies beat and bar timing, with an energy-driven motion floor between beats.
- Recordings made before the structure, pitch or Vibe payloads keep those nodes' defaults.
  Energy-driven output works; build and drop gestures need the matching detector payload.

## Bonus pack (101-130)

Thirty matrix patterns built in `src/state/patterns/bundledAudioPack.ts` on one rig
(`audioPackBuilder.ts`). A slow mood signal, smoothed loudness on the room scale, tells
calm music from driving music and sets each pattern's pace. One beat response follows the
mids on calm music and the bass on driving music, slight when calm and stronger when
driving. In true silence a pattern rests dim; it does not go black. The shared energy
stage rests brighter here (light floor 0.8), so the calm look keeps its colour. These
patterns have no buildup or drop gesture, and the regression fixtures below do not cover
them. They are tuned on a 32x32 matrix.

| Ids | Patterns |
|---|---|
| 101-110 | Two looks in one pattern, calm and driving, crossing over with the mood: Silk and Thunder, Mist and Neon, Velvet and Voltage, Petal and Shard, Tide and Storm, Whisper and Roar, Shell and Vortex, Dawn and Blaze, Drift and Drive, Lullaby and Riot |
| 111-115 | Sub Bloom, Prism Tunnel, Aurora Curtain, Hex Reactor, Liquid Chrome |
| 116-120 | Rose Window Spectrum, Orbit Halo, Shock Lattice, Neon Rain, Hyperdrive |
| 121-125 | Moire Drums, Twin Halo, Ember Storm, Jewel Box, Circuit Pulse |
| 126-130 | Silk Current, Ghost Crystal, Lissajous Loom, Stained Cells, Drum Garden |

Road Hoppers (131) is a small game scene on the same rig, drawn by one Code node whose C++
lives in `src/state/patterns/roadHoppersCode.ts`. Green frogs cross a road of cars and
trucks, one leap a cell on the beat (Code input A, the beat hit), scattered so they pop
rather than march. Each frog looks ahead before it leaps and dodges forward, sideways or
back; now and then one leaps without looking, so most frogs cross and some are run over.
The mood (input B) opens more lanes and sends more frogs out. Quiet music with no beat
walks them across slowly. It scales its cells to the panel: one pixel a cell on 16x16, two
on 32x32.

Sky Siege (132) is a fixed-shooter scene, also one Code node (`skySiegeCode.ts`), with its
own small block sprites. A fleet of drones marches one step on each beat, steps down at
each edge and drops bombs; the last third of a fleet marches on the off-beat too. A cannon
behind three shields dodges bombs, slides under the nearest drone and fires on the beat;
hits burst into sparks in the drone's colour. The mood brings a third rank, more bombs, a
second shot in the air and a saucer across the top. The cannon nearly always clears the
wave; if the fleet reaches the ground it blinks and a new wave flies in. It needs at least
16x16: 5x4 sprites from 24 rows up, 3x2 below, and every unit doubles on 64x64.

Maze Grazer (133) is a maze-chase scene, also one Code node (`mazeGrazerCode.ts`). Every
level is a freshly generated maze with no dead ends, so there is always a way round. A
grazer (a gold block) eats the dots, steering for the nearest dot it can reach before any
hunter (hollow coloured frames) and taking a corner power pellet when one closes in; then
it turns on the hunters for five seconds. Each hunter hunts its own way, and every so often
they all ease off to their corners. The walls and dots glow on the beat, the grazer runs
two rooms a beat, and the mood lets out a third and fourth hunter and quickens the chase.
It is caught about once a maze. Rooms are 2 pixels on 32x32, 4 on 64x64 and 1 on 16x16.

## Auditioning the final fifty

- Use the same LED dimensions, master brightness and music source for every comparison.
  Audition matrix-tagged patterns on a matrix and string-tagged ones on a string.
- Use a relaxing track, a vocal track, percussion-heavy music and a track with a clear
  buildup and drop. Let simulations run at least 20 seconds. Listen through a full phrase,
  not a thumbnail.
- Judge visual identity, energy contrast, musical timing, palette, readability at the target
  resolution and fit beside the other selections, including quiet breathing space.
- Confirm the shortlist on the intended hardware: a successful firmware build does not
  measure frame rate on every board.

Deterministic regression fixtures cover quiet, energetic, buildup, drop and silence
sections. They compare image content before the shared brightness stage as well as final
pixels, so a brightness-only drop cannot pass as a scene gesture. They test the response
to detector outputs, not live detection quality or the final artistic ranking.
