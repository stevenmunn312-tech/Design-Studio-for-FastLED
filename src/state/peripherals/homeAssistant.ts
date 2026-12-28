/**
 * Home Assistant: the board as an MQTT light that Home Assistant adds by
 * itself (MQTT discovery).
 *
 * The node's outputs are what Home Assistant last set: power, brightness and
 * the effect chosen from the node's own list of names. The firmware half is
 * codegen/peripherals/homeAssistantCpp.ts; the broker it talks to is kept on
 * this machine (mqttBroker.ts). The browser has no MQTT client, so the
 * preview takes all three from controls on the node, through
 * `homeAssistantOutputs`, which the firmware mirrors line for line.
 *
 * Wired into a show's Controls, the light takes its effects from the show:
 * the list is the show's patterns (`homeAssistantShowEffects`), choosing one
 * plays that pattern, and the effect Home Assistant sees is the pattern the
 * show is on. In the preview the choice travels as a position in the
 * `playercontrols` bundle (`patternChoice`), and the show applies it as it
 * applies a step. "Choice" is this module's word for it throughout: a "pick"
 * is the show's own draw of its next pattern (state/patterns/patternPick.ts).
 *
 * Nothing survives a restart: the board comes back at its start values and
 * tells Home Assistant so.
 */
import type { StudioNode } from '../graphStore'
import { controlChainDestinations, type ControlChainEdge, type ControlChainNode } from '../player/controlChain'

export const HOME_ASSISTANT_NODE_TYPE = 'HomeAssistantInput'

/** Home Assistant's default discovery prefix; the sketch announces itself under it. */
export const HOME_ASSISTANT_DISCOVERY_PREFIX = 'homeassistant'
/** Every topic of the light sits under this and the chip's MAC address. */
export const HOME_ASSISTANT_TOPIC_ROOT = 'fls'
/** What the discovery message gives as the device's maker and as its own origin. */
export const HOME_ASSISTANT_APPLICATION = 'Design Studio for FastLED'

export const HOME_ASSISTANT_DEFAULT_NAME = 'LED Lights'
export const HOME_ASSISTANT_NAME_MAX = 40
/** Enough for a show's worth of patterns, and it bounds the discovery message. */
export const HOME_ASSISTANT_EFFECTS_MAX = 32
export const HOME_ASSISTANT_EFFECT_NAME_MAX = 32
/** Home Assistant's brightness scale: a level is a whole number up to this. */
export const HOME_ASSISTANT_LEVEL_MAX = 255
/** The output that carries the pattern chosen to a show. */
export const HOME_ASSISTANT_CONTROLS_PORT = 'controls'
/** A show's patterns, all of them: the positions one byte of a choice can hold. */
export const HOME_ASSISTANT_SHOW_EFFECTS_MAX = 255

export interface HomeAssistantSettings {
  /** The device's name in Home Assistant. */
  name: string
  /** The effect names offered, in order: Effect reads a name's position, from 0. */
  effects: string[]
  /** Power before Home Assistant says anything, and whenever the broker is away at boot. */
  startOn: boolean
  /** Brightness before Home Assistant says anything, as a level from 0 to 255. */
  startLevel: number
}

/** One line of text: control characters out, runs of space closed up, cut to `max` characters. */
function oneLine(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim()
  // By code point, so a cut never leaves half an emoji.
  return Array.from(text).slice(0, max).join('').trim()
}

/**
 * The effect names a stored list offers: each cleaned to one line, empty ones
 * and repeats dropped, capped. A repeat is dropped because Home Assistant
 * sends the name back, and two alike could not be told apart.
 */
export function homeAssistantEffects(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const names: string[] = []
  for (const entry of value) {
    const name = oneLine(entry, HOME_ASSISTANT_EFFECT_NAME_MAX)
    if (!name || names.includes(name)) continue
    names.push(name)
    if (names.length === HOME_ASSISTANT_EFFECTS_MAX) break
  }
  return names
}

/**
 * The effect names a show's patterns give the light, position for position: a
 * choice is a position, so no pattern is left out and none moves. A pattern
 * with no name is called by its number, and a name already taken gets a
 * count, because Home Assistant sends the name back and two alike could not
 * be told apart.
 */
export function homeAssistantShowEffects(patternNames: readonly unknown[]): string[] {
  const names: string[] = []
  for (const [index, entry] of patternNames.slice(0, HOME_ASSISTANT_SHOW_EFFECTS_MAX).entries()) {
    const base = oneLine(entry, HOME_ASSISTANT_EFFECT_NAME_MAX) || `Pattern ${index + 1}`
    let name = base
    for (let count = 2; names.includes(name); count++) name = `${base} (${count})`
    names.push(name)
  }
  return names
}

/** The node's effect box, one name a line, as the list it stores. */
export function homeAssistantEffectsFromText(text: string): string[] {
  return homeAssistantEffects(text.split(/\r?\n/))
}

function levelOf(value: unknown, fallback: number): number {
  const number = value === '' || value == null ? NaN : Number(value)
  const unit = Math.max(0, Math.min(1, Number.isFinite(number) ? number : fallback))
  return Math.round(unit * HOME_ASSISTANT_LEVEL_MAX)
}

export function homeAssistantSettings(props: Record<string, unknown>): HomeAssistantSettings {
  return {
    name: oneLine(props.name, HOME_ASSISTANT_NAME_MAX) || HOME_ASSISTANT_DEFAULT_NAME,
    effects: homeAssistantEffects(props.effects),
    startOn: props.startOn !== false,
    startLevel: levelOf(props.startBrightness, 1),
  }
}

export function homeAssistantNodesIn<T extends Pick<StudioNode, 'data'>>(nodes: readonly T[]): T[] {
  return nodes.filter((node) => node.data.nodeType === HOME_ASSISTANT_NODE_TYPE)
}

/** The engines that play a collection one pattern at a time, and so can play one chosen. */
const SHOW_ENGINE_TYPES: ReadonlySet<string> = new Set(['PatternSlideshow', 'PatternMaster'])

/**
 * The shows a light's Controls reach, straight or through Player Controls, in
 * node order. The first is the one whose patterns the light lists; more than
 * one is a graph fault validation reports.
 */
export function homeAssistantShowEngines<T extends ControlChainNode>(
  nodes: readonly T[], edges: readonly ControlChainEdge[], lightId: string,
): T[] {
  const reached = controlChainDestinations(lightId, edges, new Map(nodes.map((node) => [node.id, node])))
  return nodes.filter((node) => reached.has(node.id) && SHOW_ENGINE_TYPES.has(node.data.nodeType))
}

/** The show whose patterns are the light's effects, or null when its Controls drive none. */
export function homeAssistantShowEngine<T extends ControlChainNode>(
  nodes: readonly T[], edges: readonly ControlChainEdge[], lightId: string,
): T | null {
  return homeAssistantShowEngines(nodes, edges, lightId)[0] ?? null
}

/**
 * `edges` without the lights' Controls wires. A sketch that plays no show is
 * built from these: the wire carries only the pattern chosen for a show, so
 * whatever it reaches is built as if it were not wired, with no idle bundle
 * to read.
 */
export function withoutHomeAssistantControls<E extends ControlChainEdge>(
  nodes: readonly ControlChainNode[], edges: readonly E[],
): E[] {
  const lights = new Set(nodes.filter((node) => node.data.nodeType === HOME_ASSISTANT_NODE_TYPE).map((node) => node.id))
  return edges.filter((edge) => !(lights.has(edge.source) && edge.sourceHandle === HOME_ASSISTANT_CONTROLS_PORT))
}

/**
 * How far a light goes with the show a sketch is built around. It always
 * lists the show's patterns as its effects.
 * - `list`: no further. A show of one pattern has nothing to follow or choose.
 * - `follow`: it also reports the pattern the show is on. Sequence order walks
 *   its own list of steps, so it plays none chosen.
 * - `choose`: it also plays the pattern chosen on the light.
 */
export type HomeAssistantShowLink = 'list' | 'follow' | 'choose'

/**
 * The link a show's patterns and order allow; `sequenceOrder` is the order the
 * show plays in, once resolved. Each sketch generator starts here and knows
 * the cases of its own where the show holds still.
 */
export function homeAssistantShowLink(patternCount: number, sequenceOrder: boolean): HomeAssistantShowLink {
  return patternCount < 2 ? 'list' : sequenceOrder ? 'follow' : 'choose'
}

/** The show a sketch is built around, as a light needs it. */
export interface HomeAssistantShow {
  engineId: string
  /** Its patterns' names, in order. */
  patternNames: readonly string[]
  link: HomeAssistantShowLink
}

/** What a light takes from the show it follows in a sketch. */
export interface HomeAssistantFollowing {
  /** The show's patterns, as the light's effects. */
  effects: string[]
  link: HomeAssistantShowLink
}

/**
 * What the light takes from the show a sketch is built around, or null when
 * its Controls do not drive that show or the show has no patterns. The
 * firmware's struct, the choice it hands the show and its report all ask
 * here, so they cannot disagree about whether the light follows the show.
 */
export function homeAssistantFollowing(
  nodes: readonly ControlChainNode[], edges: readonly ControlChainEdge[], lightId: string, show: HomeAssistantShow | null | undefined,
): HomeAssistantFollowing | null {
  if (!show || !homeAssistantShowEngines(nodes, edges, lightId).some((engine) => engine.id === show.engineId)) return null
  const effects = homeAssistantShowEffects(show.patternNames)
  return effects.length > 0 ? { effects, link: show.link } : null
}

/**
 * A choice as one number: how many choices there have been in its high byte
 * and the position chosen in its low byte. The count is what makes choosing
 * the same effect twice two events. The sketch keeps the same pair in one
 * 16-bit field, written by the MQTT task and read by `loop()`.
 */
export function homeAssistantChoiceValue(previous: number | undefined, position: number): number {
  const count = ((Math.trunc(previous ?? 0) >> 8) + 1) & 0xff
  return (count << 8) | (Math.max(0, Math.trunc(position)) & 0xff)
}

/** A choice value's two halves. */
export function homeAssistantChoiceOf(value: number): { count: number; position: number } {
  const whole = Math.trunc(value)
  return { count: (whole >> 8) & 0xff, position: whole & 0xff }
}

/** What Home Assistant has set so far; a field it has not touched is absent. */
export interface HomeAssistantLive {
  on?: boolean
  /** Brightness from 0 to 1. */
  brightness?: number
  /** Position in the effect list. */
  effect?: number
}

export interface HomeAssistantOutputs {
  on: boolean
  brightness: number
  effect: number
}

/**
 * The node's three outputs, for the preview and as the rule the sketch
 * follows. Brightness steps in 255ths, as Home Assistant sends it, and reads
 * 0 while the light is off, so one wire into an LED output's Brightness makes
 * a light that turns off. Effect stays inside the list.
 */
export function homeAssistantOutputs(settings: HomeAssistantSettings, live: HomeAssistantLive = {}): HomeAssistantOutputs {
  const on = live.on ?? settings.startOn
  const level = live.brightness === undefined ? settings.startLevel : levelOf(live.brightness, 0)
  const last = Math.max(0, settings.effects.length - 1)
  const effect = Number.isFinite(live.effect) ? Math.max(0, Math.min(last, Math.round(live.effect as number))) : 0
  return { on, brightness: on ? level / HOME_ASSISTANT_LEVEL_MAX : 0, effect }
}

/**
 * The preview control keys in `hardwareInputStore`: power under the node's id
 * in `button`, these in `pot`. `choice` holds a `homeAssistantChoiceValue`.
 */
export function homeAssistantPreviewKey(nodeId: string, control: 'brightness' | 'effect' | 'choice'): string {
  return `${nodeId}:ha-${control}`
}
