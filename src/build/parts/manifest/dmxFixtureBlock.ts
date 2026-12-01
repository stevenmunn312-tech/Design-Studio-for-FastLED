// The vocabulary of a `dmxFixture` block, shared by blockSpecs.ts and the
// fixture reader (state/peripherals/dmxFixture.ts).

/**
 * What a fixture's DMX channel controls. The role names the channel where the
 * part gives it no label of its own; the sketch treats every role alike, as a
 * level from 0 to 255.
 */
export const DMX_FIXTURE_ROLES = [
  'dimmer', 'red', 'green', 'blue', 'white', 'amber', 'uv', 'coolWhite', 'warmWhite',
  'strobe', 'pan', 'tilt', 'speed', 'mode', 'other',
] as const
export type DmxFixtureRole = (typeof DMX_FIXTURE_ROLES)[number]

export const DMX_FIXTURE_ROLE_LABELS: Record<DmxFixtureRole, string> = {
  dimmer: 'Dimmer',
  red: 'Red',
  green: 'Green',
  blue: 'Blue',
  white: 'White',
  amber: 'Amber',
  uv: 'UV',
  coolWhite: 'Cool White',
  warmWhite: 'Warm White',
  strobe: 'Strobe',
  pan: 'Pan',
  tilt: 'Tilt',
  speed: 'Speed',
  mode: 'Mode',
  other: 'Channel',
}

/** The most channels one fixture mode may take: the node draws a port for each. */
export const DMX_FIXTURE_MAX_CHANNELS = 32

/** The longest label a part may give a channel; it is drawn beside a port. */
export const DMX_FIXTURE_LABEL_MAX_LENGTH = 24
