import type { NodePort } from '../../types'
import { PART_CATALOGUE, memoByCatalogue, partById, type PartDmxFixtureSpec } from '../../build/parts/partCatalogue'
import { DMX_FIXTURE_MAX_CHANNELS, DMX_FIXTURE_ROLE_LABELS } from '../../build/parts/manifest/dmxFixtureBlock'
import type { StudioNode } from '../graphStore'
import { DMX_CHANNEL_COUNT } from './dmx'
import { dmx512Inputs, dmxTransceiverIn } from './dmxTransceiver'

/**
 * A DMX fixture on the board's DMX512 line: a par can, a bar, a dimmer pack.
 *
 * The `DmxFixture` node is a sink. It sends each of its inputs as one DMX
 * channel, starting at the fixture's address, through the DMX transceiver on
 * the bench, which then drives the line instead of listening to it.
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
}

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
  return spec.channels.map((channel, index) => {
    const repeated = names.filter((name) => name === names[index]).length > 1
    const ordinal = names.slice(0, index + 1).filter((name) => name === names[index]).length
    return {
      id: dmxFixtureChannelId(index),
      label: repeated ? `${names[index]} ${ordinal}` : names[index],
      defaultByte: channel.default ?? 0,
    }
  })
}

/** The node's inputs, or null where they are whatever the file saved. */
export function dmxFixtureInputs(properties: Record<string, unknown>): NodePort[] | null {
  return dmxFixtureChannels(properties)?.map(({ id, label }) => ({ id, label, dataType: 'float' })) ?? null
}

/**
 * The channels of a node as it stands: its properties' channels, or for a part
 * this version does not have, one for each port the file saved, resting at 0.
 */
export function dmxFixtureNodeChannels(node: Pick<StudioNode, 'data'>): DmxFixtureChannel[] {
  const known = dmxFixtureChannels(node.data.properties as Record<string, unknown>)
  if (known) return known
  const saved = Array.isArray(node.data.inputs) ? node.data.inputs as { id: string; label?: string }[] : []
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
 * Every node that uses the board's DMX512 line: the DMX nodes that read it and
 * the fixtures sent on it. Any of them makes the sketch open the transceiver's
 * UART.
 */
export function dmxLineUsers<T extends Pick<StudioNode, 'data'>>(nodes: readonly T[]): T[] {
  return [...dmx512Inputs(nodes), ...dmxFixtures(nodes)]
}

/**
 * The fixtures the sketch sends to. A transceiver drives the line or listens
 * to it, never both, so there are none without a transceiver and none while a
 * DMX node reads the line (validation refuses that build).
 */
export function dmxSentFixtures<T extends Pick<StudioNode, 'data'>>(nodes: readonly T[]): T[] {
  return dmxTransceiverIn(nodes) !== null && dmx512Inputs(nodes).length === 0 ? dmxFixtures(nodes) : []
}

/** The byte a level from 0 to 1 is sent as. Anything else, NaN included, is held to the range. */
export function dmxLevelByte(level: number): number {
  return level > 0 ? (level < 1 ? Math.floor(level * 255 + 0.5) : 255) : 0
}

/** The last DMX channel a fixture takes. Past 512 it does not fit the universe. */
export function dmxFixtureLastChannel(node: Pick<StudioNode, 'data'>): number {
  return dmxFixtureAddress(node.data.properties as Record<string, unknown>) + dmxFixtureNodeChannels(node).length - 1
}

/** Fewer slots than this and the packet is shorter than DMX512 allows between two breaks. */
const MIN_PACKET_SLOTS = 24

/** How many slots the sketch sends: up to the last channel any fixture takes. */
export function dmxSentSlots(nodes: readonly Pick<StudioNode, 'data'>[]): number {
  const last = Math.max(0, ...dmxFixtures(nodes).map(dmxFixtureLastChannel))
  return Math.max(MIN_PACKET_SLOTS, Math.min(DMX_CHANNEL_COUNT, last))
}

export interface DmxAddressIssue {
  id: 'range' | 'overlap'
  nodeIds: string[]
  title: string
  detail: string
  fix: string
}

/**
 * What is wrong with the fixtures' addresses on one line: a fixture that runs
 * past channel 512, and two fixtures on the same channel, which would each
 * overwrite what the other sends. `label` names a node in the messages.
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
  for (const [index, a] of fixtures.entries()) {
    for (const b of fixtures.slice(index + 1)) {
      if (a.first > b.last || b.first > a.last) continue
      const from = Math.max(a.first, b.first)
      const to = Math.min(a.last, b.last, DMX_CHANNEL_COUNT)
      issues.push({
        id: 'overlap', nodeIds: [a.node.id, b.node.id],
        title: `${label(a.node)} and ${label(b.node)} share DMX channels`,
        detail: `Both send on ${from === to ? `channel ${from}` : `channels ${from} to ${to}`}, so each overwrites the other.`,
        fix: `Give ${label(b.node)} address ${a.last + 1} or higher, and set the same address on the fixture itself.`,
      })
    }
  }
  return issues
}
