/**
 * What a Wi-Fi name and password must be for any network to accept them. The
 * words complete a sentence that starts with whose they are ("Board's Wi-Fi
 * name ..."), and never repeat the value.
 */

/** The 802.11 limit on a network name, in bytes. */
export const WIFI_SSID_MAX_BYTES = 32
/** A WPA2 passphrase's length; 64 hex digits are the key itself. */
export const WIFI_PASSWORD_MIN = 8
export const WIFI_PASSWORD_MAX = 63

const bytes = (value: string) => new TextEncoder().encode(value).length

export function wifiSsidProblem(ssid: string): string | null {
  const length = bytes(ssid)
  if (length <= WIFI_SSID_MAX_BYTES) return null
  return `is ${length} bytes long, and a network name holds at most ${WIFI_SSID_MAX_BYTES} (accented letters and emoji take more than one each)`
}

/** Empty is an open network. */
export function wifiPasswordProblem(password: string): string | null {
  if (password === '' || /^[0-9A-Fa-f]{64}$/.test(password)) return null
  const length = bytes(password)
  if (length < WIFI_PASSWORD_MIN) return `is shorter than ${WIFI_PASSWORD_MIN} characters, the least a protected network accepts (leave it empty for an open network)`
  if (length > WIFI_PASSWORD_MAX) return `is longer than ${WIFI_PASSWORD_MAX} characters, the most a network password can be`
  return null
}
