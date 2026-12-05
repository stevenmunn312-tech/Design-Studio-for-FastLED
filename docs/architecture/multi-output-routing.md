# LED output routing

Each `MatrixOutput` node (the LED output) is an explicit hardware route. Its incoming `frame` cable selects the frame-producing branch for that controller. The node owns the controller's pins, chipset, color order, physical dimensions, XY layout and brightness. Several routes render in one firmware loop and present with one synchronized `FastLED.show()`. `src/state/output/outputRouting.ts` owns the pass plan.

## Route modes

| `routeMode` | Meaning |
| --- | --- |
| `native` (default, also for missing or unknown values) | The output renders the graph at its own dimensions. |
| `fit` | The output box-filters the shared composition canvas into its grid. |
| `crop` | The output takes a wrapping, output-sized viewport of the canvas from `routeX`, `routeY`. |

- The **composition canvas** is the largest configured size on each axis among the `fit` and `crop` routes, including a 2x supersampled route. Native routes do not vote on it. An output with nothing wired into its Frame input does not vote either.
- A 60-LED strip and a 16x16 matrix on one graph each render at their own size (60x1 and 16x16). A single shared canvas would distort one of them: fit squeezes, crop shows only a window. Use `fit` or `crop` only when several outputs are windows onto one picture, such as a video wall.
- Two devices daisy-chained on one pin are one output with a `custom` or `panels` layout, not two outputs. This note covers outputs on separate pins.

## Preview and firmware share the plan

Preview and firmware must agree, so both read the same pass plan.

- Native routes group by supersampled render dimensions. Outputs of identical dimensions share one pass.
- The preview runs one `evaluateGraphFull` per pass under stable, shape-keyed state namespaces. It publishes node thumbnails from the focused output's pass and each output's physical preview from its own pass. With more than one output, the Route selector chooses which result the panel shows.
- A normal generated sketch emits one templated render body and instantiates it once per distinct shape. Each instance namespaces its function-local static evaluator state. The global `buf_` and `field_` arrays are declared once at the largest pass's pixel count, and the loop runs each pass in turn before one `FastLED.show()`. A second shape therefore adds frame time, not flash or intermediate buffers.
- Stateful nodes (`Fire`, `Particles`, `Trails`) key state by node id. A pass must not advance one simulation twice or share a buffer sized for another shape. The per-pass `instancePrefix` used by record/capture applies here too.

## Shared validation

- All GPIO consumers share one resource namespace. Graph Health and deploy validation reject reuse between outputs, and between an output and microphone, SD, button, potentiometer or encoder pins. Layout validation runs per output.
- Power estimates sum physical LEDs and configured caps. RAM estimates count every physical LED array plus the union of frame branches on the canvas.

## Data lanes (experimental)

One LED output can be fed from several data pins without becoming several
outputs. Its chain is cut into equal **lanes**; the output keeps one `leds`
array, one render, one XY map, and its preview, RAM and power figures are
unchanged. Each lane is its own FastLED controller over a slice of that array,
`addLeds<...>(leds, offset, count)`, so FastLED sends the lanes at once where
the board's driver can (`parallelOutputs` in `src/build/ledDrivers.ts`) and one
after another where it cannot.

The contract, owned by `src/state/output/dataLanes.ts`:

- `dataLanes` is a whole number of lanes, default 1; `lanePins` lists the data
  pins of lanes 2..N in chain order, and lane 1 keeps `dataPin`.
- Lanes are equal, and a lane boundary falls on a whole row (matrix or custom
  layout; a whole column on a matrix whose first run is vertical), a whole
  panel (panels layout), or anywhere on a single chain
  (string, ring, corkscrew). `offeredDataLaneCounts` lists the counts up to
  `MAX_DATA_LANES` (8) that satisfy this; every UI and fix offers only those.
- Clockless chipsets only. A clocked (SPI) chipset would need a clock line per
  lane, and HUB75 has its own ribbon, so neither splits.
- `dataLanePlan` is what firmware drives. A request that is not offered or is
  missing a pin falls back to one pin, and `findDataLaneIssues` (deploy and
  Graph Health) blocks the build until it is fixed. A parallel mirror cannot
  be split on either side: the mirror shares one data line.
- Every requested lane pin is a pin claim (`collectPinUses`, key
  `lanePins.<i>`), so collisions, board compatibility, allocation and the pin
  pickers see it.

`fastledSetupCpp` (`src/codegen/output/ledHardwareCpp.ts`) is the one place
lanes are emitted, so the normal sketch, the multi-output routes, the show and
player generators, the stream receiver and the wiring diagnostic all get them.
Named controllers become `<name>`, `<name>_lane2`, …, and per-controller
correction, temperature and dither apply to every lane. The wiring diagnostic
adds a first step that lights each lane in turn with its first LED white.

The Build Diagram draws each lane as its own run (`buildMatrixOutputItems` in
`src/build/hardwareManifest.ts`): lane 1 keeps the output's item id, lanes 2..N
are `output:<id>:lane<k>`, each with its own data wire, level-shifter channel,
resistor and, where the output uses a data extender, its own TX/RX pair. The
current cap is split by LED count, so power totals are the fixture's own.

The **Split across pins** fix is `splitAcrossPinsFix` (pure, from a pin list)
and `splitAcrossPinsForGraph` (`src/build/pins/splitAcrossPins.ts`, from the
board's allocator). The wire-time card (`wireTimeFixes` in
`src/utils/wireTime.ts`) offers it only where the board sends more than one
output at once and the board has free output pins for every new lane; the
repair is `splitOutputAcrossPins` in the graph store. The hardware panel's
Data lanes section sets the count and assigns pins the same way.
