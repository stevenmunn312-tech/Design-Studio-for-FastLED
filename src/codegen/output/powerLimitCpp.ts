/**
 * The Board's power limit as setup lines, shared by every generator.
 *
 * `FastLED.setMaxPowerInVoltsAndMilliamps` budgets volts x milliamps but
 * estimates each LED with its own model, which defaults to a WS2812 at 5 V:
 * 80 + 55 + 75 mW, 210 mW at full white. The app sizes a supply from
 * `ledFullWhiteDraw` instead (300 mW for a 5 V RGB LED, 720 mW for a 12 V
 * WS2811 pixel), so on the default model the limiter let through 1.4 to 3.4
 * times the current the user set. The model emitted here is that same
 * full-white figure, so the limit and the wiring plan agree.
 *
 * The budget is the LEDs' own: the Board's cap already leaves the controller
 * its share of the supply (`supplyPowerCapMa`). FastLED 3.10.10 charges the
 * controller's draw to the budget as well, up to 500 mW by chip, which would
 * dim the LEDs twice for one draw, so that charge is set to none. The guard is
 * for a sketch built in the Arduino IDE against an older FastLED.
 *
 * The model is global. Outputs that differ take the heaviest LED, which dims
 * earliest and so errs toward protecting the supply.
 */
import type { StudioNode } from '../../state/graphStore'
import { ledLoads } from '../../build/power/powerCap'
import { outputForm } from '../../state/output/ledOutputForm'
import { HUB75_CHIPSET } from '../../state/nodeLibrary'

/** What the model charges each LED at any brightness, in mW: its chip's idle draw. */
const LED_IDLE_MW = 5

/** A model channel is a byte of milliwatts. */
const MAX_CHANNEL_MW = 255

const NO_CONTROLLER_CHARGE = [
  '#if FASTLED_VERSION >= 3010010',
  '  FastLED.setMcuPowerMilliWatts(0);  // the limit below is for the LEDs alone',
  '#endif',
]

/** The loads FastLED throttles. A HUB75 panel registers no FastLED controller, so the limiter never sees it. */
function limitedLoads(nodes: readonly StudioNode[]) {
  return ledLoads(nodes).filter(({ node, leds }) => {
    const props = node.data.properties as Record<string, unknown>
    return leds > 0 && outputForm(props) !== 'hub75' && props.chipset !== HUB75_CHIPSET
  })
}

/**
 * The current the LED chips draw with every LED off, at `volts`. FastLED
 * switches the LEDs off altogether when the limit is no higher than this.
 */
export function ledIdleMilliamps(nodes: readonly StudioNode[], volts: number): number {
  return limitedLoads(nodes).reduce((sum, { leds }) => sum + leds * LED_IDLE_MW, 0) / volts
}

/** Full-white milliwatts of the heaviest addressable LED the limiter throttles; null with none. */
export function heaviestLedMilliwatts(nodes: readonly StudioNode[]): number | null {
  const perLed = limitedLoads(nodes).map(({ leds, fullWhiteMw }) => fullWhiteMw / leds)
  return perLed.length ? Math.max(...perLed) : null
}

export function powerLimitSetupCpp(nodes: readonly StudioNode[], volts: number, milliamps: number): string[] {
  return powerLimitLinesCpp(heaviestLedMilliwatts(nodes), volts, milliamps)
}

/** The same lines for a generator that carries the LED figure in its own config (the SD player). */
export function powerLimitLinesCpp(ledMw: number | null, volts: number, milliamps: number): string[] {
  if (ledMw === null) return [...NO_CONTROLLER_CHARGE, `  FastLED.setMaxPowerInVoltsAndMilliamps(${volts}, ${milliamps});`]
  const channelMw = Math.ceil(ledMw / 3)
  // An LED past what three bytes can state keeps the largest model and gives
  // up the rest from the budget, which limits to the same current.
  const budget = channelMw > MAX_CHANNEL_MW
    ? Math.max(1, Math.floor(milliamps * (3 * MAX_CHANNEL_MW) / ledMw))
    : milliamps
  const channel = Math.min(MAX_CHANNEL_MW, channelMw)
  return [
    ...NO_CONTROLLER_CHARGE,
    `  FastLED.setPowerModel(PowerModelRGB(${channel}, ${channel}, ${channel}, ${LED_IDLE_MW}));  // full-white draw of this build's LEDs`,
    `  FastLED.setMaxPowerInVoltsAndMilliamps(${volts}, ${budget});`,
  ]
}
