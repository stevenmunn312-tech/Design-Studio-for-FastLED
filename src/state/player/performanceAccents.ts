/*
 * The Performance Generator's beat accents: how many accent beats flash the
 * frame white and how many throw a particle burst. One place for the defaults,
 * read by the node definition, the generator and the save loader.
 */

// The share of accent beats each kind takes when nothing is set: about what
// the generator did when the mix was fixed.
export const DEFAULT_BEAT_FLASHES = 0.2
export const DEFAULT_PARTICLE_BURSTS = 0.7

/** Beat Flashes for a node saved with the Beat Flash checkbox it replaced:
 *  off is none, on or absent is the default share. */
export function legacyBeatFlashes(beatFlash: unknown): number {
  return beatFlash === false ? 0 : DEFAULT_BEAT_FLASHES
}
