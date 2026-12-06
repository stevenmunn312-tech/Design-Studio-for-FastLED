/**
 * The upload helper answered, but refused the request before any work
 * started: a port held by a live stream, a missing toolchain, a malformed
 * request. Kept apart from a network failure so the caller can say what
 * happened instead of "helper offline?".
 */
export class HelperRefusedError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'HelperRefusedError'
    this.status = status
  }
}
