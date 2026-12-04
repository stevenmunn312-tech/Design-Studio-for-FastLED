import type { NodePort } from '../../types'
import { PART_CATALOGUE, memoByCatalogue, partById, type PartDmxFixtureSpec } from '../../build/parts/partCatalogue'
import { DMX_FIXTURE_MAX_CHANNELS, DMX_FIXTURE_ROLE_LABELS } from '../../build/parts/manifest/dmxFixtureBlock'
import type { StudioNode } from '../graphStore'
import { parseIpv4, type Ipv4 } from '../../utils/ipv4'
import { DMX_CHANNEL_COUNT, clampDmxUniverse } from './dmx'
import { dmx512Inputs, dmxTransceiverIn } from './dmxTransceiver'

/**
 * A DMX fixture: a par can, a bar, a dimmer pack.
 *
 * The `DmxFixture` node is a sink. It sends each of its inputs as one DMX
 * channel, starting at the fixture's address, on the DMX512 line through the
 * DMX transceiver on the bench, which then drives the line instead of
 * listening to it, or over the network by Art-Net or sACN (`sendOver`).
 *
 * Which channels a fixture has is a library part with a `dmxFixture` block,
 * named by the node's `fixturePartId`: one part for each mode of a fixture,
 * because a mode is a different channel list. With no part named the node is a
 * plain run of `channelCount` channels, for a fixture the library does not
 * have. The fixture is no bench part: it has no controller pins, and it is
 * powered from the mains, not from the build's supplies.
 */
export const DMX_FIXTURE_NODE_TYPE = 'DmxFixture'
export const DMX_FIXTURE_PART_PROPERTY = 'fixturePartId'
export const DMX_FIXTURE_COUNT_PROPERTY = 'channelCount'
export const DMX_FIXTURE_COUNT = { min: 1, max: DMX_FIXTURE_MAX_CHANNELS, step: 1 } as const

/** The facts of a fixture part, or null for a part that carries no such block. */
export function dmxFixtureSpec(partId: unknown): PartDmxFixtureSpec | null {
  return typeof partId === 'string' && partId ? partById(partId)?.dmxFixture ?? null : null
}

/** Every fixture part the catalogue holds, in catalogue order. */
export const dmxFixturePartIds: () => readonly string[] = memoByCatalogue(() =>
  Object.values(PART_CATALOGUE).filter((entry) => entry.dmxFixture).map((entry) => entry.partId))

/** The fixture part a node names; empty when it names none. */
export function dmxFixturePartId(properties: Record<string, unknown>): string {
  const value = properties[DMX_FIXTURE_PART_PROPERTY]
  return typeof value === 'string' ? value.trim() : ''
}

/** Whether the node names a fixture part this version does not have. */
export function dmxFixturePartMissing(properties: Record<string, unknown>): boolean {
  const partId = dmxFixturePartId(properties)
  return partId !== '' && dmxFixtureSpec(partId) === null
}

/** One channel of a fixture: its input port and the byte sent while nothing is wired into it. */
export interface DmxFixtureChannel {
  id: string
  label: string
  defaultByte: number
  /**
   * The part of the fixture's Colour input this channel takes while its own
   * input is not wired: set on every red, green and blue channel of a part
   * that has all three (`dmxFixtureHasColour`).
   */
  colour?: 'r' | 'g' | 'b'
}

/** The input a colour reaches a fixture's red, green and blue channels through. */
export const DMX_FIXTURE_COLOUR_PORT = 'color'

const COLOUR_ROLES = { red: 'r', green: 'g', blue: 'b' } as const

/** The input a fixture's channel `index` (from 0) is wired into. */
export function dmxFixtureChannelId(index: number): string {
  return `ch${index + 1}`
}

function genericChannelCount(properties: Record<string, unknown>): number {
  const value = Math.round(Number(properties[DMX_FIXTURE_COUNT_PROPERTY]))
  return Number.isFinite(value) ? Math.max(DMX_FIXTURE_COUNT.min, Math.min(DMX_FIXTURE_COUNT.max, value)) : DMX_FIXTURE_COUNT.min
}

/**
 * The channels a node's properties give it: the named part's, or a plain run.
 * Null when it names a part this version does not have, whose channels are
 * unknown; the node then keeps the ports it was saved with.
 *
 * A part's channel is named by its label, else by its role. Two channels that
 * would read the same are numbered, so no two ports share a name.
 */
export function dmxFixtureChannels(properties: Record<string, unknown>): DmxFixtureChannel[] | null {
  const partId = dmxFixturePartId(properties)
  if (partId === '') {
    return Array.from({ length: genericChannelCount(properties) }, (_, index) => ({
      id: dmxFixtureChannelId(index), label: `Channel ${index + 1}`, defaultByte: 0,
    }))
  }
  const spec = dmxFixtureSpec(partId)
  if (!spec) return null
  const names = spec.channels.map((channel) => channel.label ?? DMX_FIXTURE_ROLE_LABELS[channel.role])
  const roles = new Set(spec.channels.map((channel) => channel.role))
  const coloured = Object.keys(COLOUR_ROLES).every((role) => roles.has(role as keyof typeof COLOUR_ROLES))
  return spec.channels.map((channel, index) => {
    const repeated = names.filter((name) => name === names[index]).length > 1
    const ordinal = names.slice(0, index + 1).filter((name) => name === names[index]).length
    const colour = coloured && channel.role in COLOUR_ROLES ? COLOUR_ROLES[channel.role as keyof typeof COLOUR_ROLES] : undefined
    return {
      id: dmxFixtureChannelId(index),
      label: repeated ? `${names[index]} ${ordinal}` : names[index],
      defaultByte: channel.default ?? 0,
      ...(colour ? { colour } : {}),
    }
  })
}

/**
 * Whether a fixture takes a Colour input: its part has red, green and blue
 * channels. The colour fills every one of them (each cell of a multi-cell
 * bar); a channel wired on its own overrides its part of the colour.
 */
export function dmxFixtureHasColour(channels: readonly DmxFixtureChannel[]): boolean {
  return channels.some((channel) => channel.colour)
}

/** The node's inputs, or null where they are whatever the file saved. A Colour input comes first where the part has one. */
export function dmxFixtureInputs(properties: Record<string, unknown>): NodePort[] | null {
  const channels = dmxFixtureChannels(properties)
  if (!channels) return null
  return [
    ...(dmxFixtureHasColour(channels) ? [{ id: DMX_FIXTURE_COLOUR_PORT, label: 'Colour', dataType: 'color' } as NodePort] : []),
    ...channels.map(({ id, label }): NodePort => ({ id, label, dataType: 'float' })),
  ]
}

/** The byte a colour's part is sent as: the colour is held to 0 to 255 and rounded, as the sketch's CRGB holds it. */
export function dmxColourByte(value: number): number {
  return value > 0 ? (value < 255 ? Math.round(value) : 255) : 0
}

/**
 * The channels of a node as it stands: its properties' channels, or for a part
 * this version does not have, one for each port the file saved, resting at 0.
 */
export function dmxFixtureNodeChannels(node: Pick<StudioNode, 'data'>): DmxFixtureChannel[] {
  const known = dmxFixtureChannels(node.data.properties as Record<string, unknown>)
  if (known) return known
  // A saved Colour input is no channel: with the part unknown, nothing says which channels it fills.
  const saved = Array.isArray(node.data.inputs)
    ? (node.data.inputs as { id: string; label?: string }[]).filter((port) => port.id !== DMX_FIXTURE_COLOUR_PORT)
    : []
  return saved.map((port, index) => ({ id: String(port.id), label: String(port.label ?? `Channel ${index + 1}`), defaultByte: 0 }))
}

/** The fixture's DMX address: the channel its first input is sent on, 1 to 512. */
export function dmxFixtureAddress(properties: Record<string, unknown>): number {
  const value = Math.round(Number(properties.address))
  return Number.isFinite(value) ? Math.max(1, Math.min(DMX_CHANNEL_COUNT, value)) : 1
}

/** The DMX fixtures in `nodes`. */
export function dmxFixtures<T extends Pick<StudioNode, 'data'>>(nodes: readonly T[]): T[] {
  return nodes.filter((node) => node.data.nodeType === DMX_FIXTURE_NODE_TYPE)
}

/**
 * How a fixture is reached: the DMX512 cable from the transceiver on the
 * bench, or a network node by Art-Net or sACN (E1.31) over the board's Wi-Fi
 * or Ethernet. Art-Net is broadcast on the local network unless the fixture
 * names a node's address (`sendTo`); sACN is multicast to the universe's
 * group, so it has no address to type.
 */
export const DMX_FIXTURE_SEND_PROPERTY = 'sendOver'
export const DMX_FIXTURE_SEND_MODES = ['DMX line', 'Art-Net', 'sACN'] as const
export type DmxFixtureSendMode = typeof DMX_FIXTURE_SEND_MODES[number]
export type DmxNetworkProtocol = Exclude<DmxFixtureSendMode, 'DMX line'>

export function dmxFixtureSendMode(properties: Record<string, unknown>): DmxFixtureSendMode {
  const mode = properties[DMX_FIXTURE_SEND_PROPERTY]
  return (DMX_FIXTURE_SEND_MODES as readonly unknown[]).includes(mode) ? mode as DmxFixtureSendMode : 'DMX line'
}

/** The highest sACN universe; Art-Net's port-address reaches 32767. */
export const SACN_MAX_UNIVERSE = 63999

/**
 * The universe a network fixture is sent on. Art-Net numbers from 0; sACN
 * from 1, so 0 is sent on 1 there, as a DMX node set to sACN listens.
 */
export function dmxFixtureUniverse(properties: Record<string, unknown>): number {
  const raw = Math.round(Number(properties.universe ?? 0))
  if (dmxFixtureSendMode(properties) !== 'sACN') return clampDmxUniverse(raw)
  return Number.isFinite(raw) ? Math.max(1, Math.min(SACN_MAX_UNIVERSE, raw)) : 1
}

/** The fixtures on the DMX512 cable. */
export function dmxLineFixtures<T extends Pick<StudioNode, 'data'>>(nodes: readonly T[]): T[] {
  return dmxFixtures(nodes).filter((node) => dmxFixtureSendMode(node.data.properties as Record<string, unknown>) === 'DMX line')
}

/** Whether a node is a fixture sent over the network, which the board's network then carries. */
export function dmxFixtureUsesNetwork(node: Pick<StudioNode, 'data'>): boolean {
  return node.data.nodeType === DMX_FIXTURE_NODE_TYPE
    && dmxFixtureSendMode(node.data.properties as Record<string, unknown>) !== 'DMX line'
}

/** One universe the sketch sends over the network: its protocol, number and fixtures. */
export interface DmxNetworkUniverse<T> {
  protocol: DmxNetworkProtocol
  universe: number
  fixtures: T[]
}

/** The network universes the fixtures in `nodes` are sent on, Art-Net first, each in number order. */
export function dmxNetworkUniverses<T extends Pick<StudioNode, 'data'>>(nodes: readonly T[]): DmxNetworkUniverse<T>[] {
  const byKey = new Map<string, DmxNetworkUniverse<T>>()
  for (const node of dmxFixtures(nodes).filter(dmxFixtureUsesNetwork)) {
    const properties = node.data.properties as Record<string, unknown>
    const protocol = dmxFixtureSendMode(properties) as DmxNetworkProtocol
    const universe = dmxFixtureUniverse(properties)
    const key = `${protocol}:${universe}`
    const entry = byKey.get(key) ?? { protocol, universe, fixtures: [] }
    entry.fixtures.push(node)
    byKey.set(key, entry)
  }
  return [...byKey.values()].sort((a, b) => (a.protocol === b.protocol ? a.universe - b.universe : a.protocol === 'Art-Net' ? -1 : 1))
}

/**
 * Where an Art-Net fixture's universe is sent: empty broadcasts it to
 * 255.255.255.255, or an IPv4 address names the one node to send it to
 * (unicast, which Art-Net 4 prefers). sACN has no target: it is multicast.
 */
export const DMX_FIXTURE_TARGET_PROPERTY = 'sendTo'

/** The address a fixture names, or null when it broadcasts or names nothing an address can be. */
export function dmxFixtureArtNetTarget(properties: Record<string, unknown>): Ipv4 | null {
  const ip = parseIpv4(properties[DMX_FIXTURE_TARGET_PROPERTY])
  return ip && ip.some((part) => part !== 0) ? ip : null
}

/** Whether an Art-Net fixture names a target that is no address (validation refuses it). */
export function dmxFixtureTargetInvalid(properties: Record<string, unknown>): boolean {
  if (dmxFixtureSendMode(properties) !== 'Art-Net') return false
  const text = String(properties[DMX_FIXTURE_TARGET_PROPERTY] ?? '').trim()
  return text !== '' && dmxFixtureArtNetTarget(properties) === null
}

/** Where an Art-Net fixture is sent, said on its node: "broadcast" or "to 192.168.1.60"; empty for any other. */
export function dmxFixtureTargetLabel(properties: Record<string, unknown>): string {
  if (dmxFixtureSendMode(properties) !== 'Art-Net') return ''
  const target = dmxFixtureArtNetTarget(properties)
  return target ? `to ${target.join('.')}` : 'broadcast'
}

export const ART_NET_BROADCAST: Ipv4 = [255, 255, 255, 255]

/**
 * Where the sketch sends an Art-Net universe's packet. Every fixture on it
 * shares one packet, so it goes once to each address they name; if any of
 * them broadcasts, it is broadcast only, which every node on the network
 * hears already.
 */
export function dmxArtNetDestinations(universe: DmxNetworkUniverse<Pick<StudioNode, 'data'>>): Ipv4[] {
  const targets = universe.fixtures.map((node) => dmxFixtureArtNetTarget(node.data.properties as Record<string, unknown>))
  if (targets.some((target) => target === null)) return [ART_NET_BROADCAST]
  const seen = new Set<string>()
  return (targets as Ipv4[]).filter((target) => {
    const key = target.join('.')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** The universe a fixture is on, said for a message: the DMX line, or "Art-Net universe 0". */
export function dmxFixtureLineLabel(properties: Record<string, unknown>): string {
  const mode = dmxFixtureSendMode(properties)
  return mode === 'DMX line' ? 'the DMX line' : `${mode} universe ${dmxFixtureUniverse(properties)}`
}

/**
 * Every node that uses the board's DMX512 line: the DMX nodes that read it and
 * the fixtures sent on it. Any of them makes the sketch open the transceiver's
 * UART.
 */
export function dmxLineUsers<T extends Pick<StudioNode, 'data'>>(nodes: readonly T[]): T[] {
  return [...dmx512Inputs(nodes), ...dmxLineFixtures(nodes)]
}

/**
 * The fixtures the sketch sends on the DMX line. A transceiver drives the line
 * or listens to it, never both, so there are none without a transceiver and
 * none while a DMX node reads the line (validation refuses that build).
 */
export function dmxSentFixtures<T extends Pick<StudioNode, 'data'>>(nodes: readonly T[]): T[] {
  return dmxTransceiverIn(nodes) !== null && dmx512Inputs(nodes).length === 0 ? dmxLineFixtures(nodes) : []
}

/** The byte a level from 0 to 1 is sent as. Anything else, NaN included, is held to the range. */
export function dmxLevelByte(level: number): number {
  return level > 0 ? (level < 1 ? Math.floor(level * 255 + 0.5) : 255) : 0
}

/** The last DMX channel a fixture takes. Past 512 it does not fit the universe. */
export function dmxFixtureLastChannel(node: Pick<StudioNode, 'data'>): number {
  return dmxFixtureAddress(node.data.properties as Record<string, unknown>) + dmxFixtureNodeChannels(node).length - 1
}

/** The channels a fixture takes, said for the node body and the Build Diagram: "DMX 5–11". */
export function dmxFixtureChannelsLabel(node: Pick<StudioNode, 'data'>): string {
  const first = dmxFixtureAddress(node.data.properties as Record<string, unknown>)
  const last = dmxFixtureLastChannel(node)
  return `DMX ${last > first ? `${first}–${last}` : first}`
}

/** Fewer slots than this and the packet is shorter than DMX512 allows between two breaks. */
const MIN_PACKET_SLOTS = 24

/** How many slots the sketch sends on the line: up to the last channel any fixture on it takes. */
export function dmxSentSlots(nodes: readonly Pick<StudioNode, 'data'>[]): number {
  const last = Math.max(0, ...dmxLineFixtures(nodes).map(dmxFixtureLastChannel))
  return Math.max(MIN_PACKET_SLOTS, Math.min(DMX_CHANNEL_COUNT, last))
}

/**
 * How many slots a network universe's packet carries: up to the last channel
 * any fixture on it takes. Art-Net wants an even count of at least 2; sACN
 * takes any count from 1.
 */
export function dmxNetworkSlots(universe: DmxNetworkUniverse<Pick<StudioNode, 'data'>>): number {
  const last = Math.min(DMX_CHANNEL_COUNT, Math.max(1, ...universe.fixtures.map(dmxFixtureLastChannel)))
  return universe.protocol === 'Art-Net' ? Math.max(2, last + (last % 2)) : last
}

export interface DmxAddressIssue {
  id: 'range' | 'overlap'
  nodeIds: string[]
  title: string
  detail: string
  fix: string
}

/**
 * What is wrong with the fixtures' addresses: a fixture that runs past channel
 * 512, and two fixtures on the same channel of one universe (the DMX line, or
 * one Art-Net or sACN universe), which would each overwrite what the other
 * sends. `label` names a node in the messages.
 */
export function dmxAddressIssues<T extends Pick<StudioNode, 'data' | 'id'>>(
  nodes: readonly T[],
  label: (node: T) => string,
): DmxAddressIssue[] {
  const issues: DmxAddressIssue[] = []
  const fixtures = dmxFixtures(nodes).map((node) => ({
    node,
    first: dmxFixtureAddress(node.data.properties as Record<string, unknown>),
    last: dmxFixtureLastChannel(node),
  }))
  for (const { node, first, last } of fixtures) {
    if (last <= DMX_CHANNEL_COUNT) continue
    const count = last - first + 1
    issues.push({
      id: 'range', nodeIds: [node.id],
      title: `${label(node)} runs past channel ${DMX_CHANNEL_COUNT}`,
      detail: `Its ${count} channels from address ${first} end at ${last}, and a DMX universe has ${DMX_CHANNEL_COUNT}.`,
      fix: `Set its address to ${DMX_CHANNEL_COUNT - count + 1} or lower.`,
    })
  }
  const line = (node: T) => dmxFixtureLineLabel(node.data.properties as Record<string, unknown>)
  for (const [index, a] of fixtures.entries()) {
    for (const b of fixtures.slice(index + 1)) {
      if (line(a.node) !== line(b.node) || a.first > b.last || b.first > a.last) continue
      const from = Math.max(a.first, b.first)
      const to = Math.min(a.last, b.last, DMX_CHANNEL_COUNT)
      issues.push({
        id: 'overlap', nodeIds: [a.node.id, b.node.id],
        title: `${label(a.node)} and ${label(b.node)} share DMX channels`,
        detail: `Both send on ${from === to ? `channel ${from}` : `channels ${from} to ${to}`} of ${line(a.node)}, so each overwrites the other.`,
        fix: `Give ${label(b.node)} address ${a.last + 1} or higher, and set the same address on the fixture itself.`,
      })
    }
  }
  return issues
}
