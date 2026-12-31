import { boardPartitionOf, rootGraphNodes, useGraphStore, type StudioNode } from '../../state/graphStore'
import { EMPTY_CREDENTIALS, useNetworkCredentialsStore } from '../../state/peripherals/networkCredentials'
import { wiredNetworkIn, wiredNetworkPhrase } from '../../state/peripherals/ethernetModule'
import {
  BOARD_HOSTNAME_MAX, boardHostnameProblem, boardNetworkCredentialsKey, defaultBoardHostname,
} from '../../state/peripherals/boardNetwork'
import { networkUsedIn } from '../../codegen/peripherals/networkCpp'
import { homeAssistantNodesIn } from '../../state/peripherals/homeAssistant'
import { mqttBrokerOf, mqttHostProblem, mqttLoginProblem } from '../../state/peripherals/mqttBroker'
import {
  newWirelessPassword, wirelessAddressProblem, wirelessDefaultHost, wirelessPasswordProblem,
} from '../../state/peripherals/wirelessUpdates'
import { fqbnServesWebRemote } from '../../state/peripherals/networkCapability'
import { useUploadStore } from '../../state/upload/uploadStore'
import { parseIpv4 } from '../../utils/ipv4'
import { wifiPasswordProblem, wifiSsidProblem } from '../../utils/wifiCredentialValidation'
import { propertyDescription } from '../../state/nodeLibrary'
import ClampedNumberInput from '../Canvas/ClampedNumberInput'
import WifiPasswordInput from '../Canvas/WifiPasswordInput'
import styles from './BoardNetworkSettings.module.css'

const ADDRESS_FIELDS = [
  { key: 'staticIp', label: 'Static IP', placeholder: '192.168.1.50' },
  { key: 'staticGateway', label: 'Gateway', placeholder: '192.168.1.1' },
  { key: 'staticSubnet', label: 'Subnet mask', placeholder: '255.255.255.0' },
  { key: 'staticDns', label: 'DNS', placeholder: 'the gateway' },
] as const

/**
 * The Board's Network group: the one identity every network user on this
 * board shares (state/peripherals/boardNetwork.ts). The name and addressing
 * are Board properties; the Wi-Fi name and password are kept on this machine
 * under the Board's id, never in the project. A cable replaces the radio but
 * not the name or the address, so only the Wi-Fi fields give way to it. The
 * MQTT broker a Home Assistant node on this board publishes to is kept the
 * same way (state/peripherals/mqttBroker.ts) and asked for only while the
 * board has such a node. So are the update password and address of a board
 * that takes wireless updates (state/peripherals/wirelessUpdates.ts).
 */
export default function BoardNetworkSettings({ boardNodeId }: { boardNodeId: string }) {
  const updateNodeProperty = useGraphStore((state) => state.updateNodeProperty)
  const props = useGraphStore((state) =>
    rootGraphNodes(state).find((node) => node.id === boardNodeId)?.data.properties) as Record<string, unknown> | undefined
  // Asked of this board's own partition: a network node or cable on another
  // board is that board's business.
  const used = useGraphStore((state) => networkUsedIn(boardPartitionOf(state, boardNodeId).nodes))
  const wired = useGraphStore((state) => {
    const network = wiredNetworkIn(boardPartitionOf(state, boardNodeId).nodes)
    return network ? wiredNetworkPhrase(network) : null
  })
  const homeAssistant = useGraphStore((state) => homeAssistantNodesIn(boardPartitionOf(state, boardNodeId).nodes).length > 0)
  const key = boardNetworkCredentialsKey({ id: boardNodeId })
  const credentials = useNetworkCredentialsStore((state) => state.byNodeId[key] ?? EMPTY_CREDENTIALS)
  const setCredentials = useNetworkCredentialsStore((state) => state.setCredentials)
  const broker = mqttBrokerOf(credentials)
  const brokerProblems = {
    host: mqttHostProblem(broker.host),
    user: mqttLoginProblem(broker.username),
    password: mqttLoginProblem(broker.password),
  }

  const hostname = typeof props?.wifiHostname === 'string' ? props.wifiHostname : ''
  const hostnameProblem = boardHostnameProblem(hostname.trim())
  const ssidProblem = wifiSsidProblem(credentials.ssid)
  const passwordProblem = wifiPasswordProblem(credentials.password)
  const useDhcp = props?.useDhcp !== false
  const wireless = props?.wirelessUpdates === true
  const boardServes = useUploadStore((state) => fqbnServesWebRemote(state.selectedFqbn))
  const wirelessOffered = wireless || boardServes
  const updatePasswordProblem = wirelessPasswordProblem(credentials.otaPassword)
  const updateAddressProblem = wirelessAddressProblem(credentials.otaAddress)
  const defaultHost = wirelessDefaultHost({
    id: boardNodeId, data: { nodeType: 'Board', properties: props ?? {} } as StudioNode['data'],
  })
  function setWireless(on: boolean) {
    if (on && !credentials.otaPassword) setCredentials(key, { otaPassword: newWirelessPassword() })
    updateNodeProperty(boardNodeId, 'wirelessUpdates', on)
  }
  const id = (field: string) => `${boardNodeId}-network-${field}`

  return (
    <section className={styles.network} aria-label="Board network">
      <div className={styles.header}>
        <strong>Network</strong>
        <span>
          {used
            ? 'Every network feature on this board joins as this board: Art-Net, sACN, DDP, the Web Remote, Home Assistant, NTP time, Frame Stream, internet radio, clock sync and wireless updates.'
            : 'Nothing on this board uses the network yet. These settings apply once something does.'}
        </span>
      </div>
      <div className={styles.field}>
        <label className={styles.fieldLabel} htmlFor={id('hostname')}>Hostname</label>
        <input
          id={id('hostname')}
          className={`nodrag ${styles.fieldInput}`}
          type="text"
          autoComplete="off"
          maxLength={BOARD_HOSTNAME_MAX}
          title={propertyDescription('Board', 'wifiHostname')}
          aria-invalid={hostnameProblem !== null}
          value={hostname}
          placeholder={defaultBoardHostname(boardNodeId)}
          onChange={(event) => updateNodeProperty(boardNodeId, 'wifiHostname', event.target.value)}
        />
        {hostnameProblem && <span className={styles.problem} role="alert">The hostname {hostnameProblem}.</span>}
      </div>
      {wired ? (
        <div className={styles.note}>This board reaches the network through {wired}, so it needs no Wi-Fi name or password.</div>
      ) : (
        <>
          <div className={styles.field}>
            <label className={styles.fieldLabel} htmlFor={id('ssid')}>Wi-Fi SSID</label>
            <input
              id={id('ssid')}
              className={`nodrag ${styles.fieldInput}`}
              type="text"
              autoComplete="off"
              aria-invalid={ssidProblem !== null}
              value={credentials.ssid}
              onChange={(event) => setCredentials(key, { ssid: event.target.value })}
              placeholder="network name"
            />
            {ssidProblem && <span className={styles.problem} role="alert">The network name {ssidProblem}.</span>}
          </div>
          <div className={styles.field}>
            <label className={styles.fieldLabel} htmlFor={id('password')}>Wi-Fi password</label>
            <WifiPasswordInput
              id={id('password')}
              className={`nodrag ${styles.fieldInput}`}
              value={credentials.password}
              onChange={(password) => setCredentials(key, { password })}
            />
            {passwordProblem && <span className={styles.problem} role="alert">The password {passwordProblem}.</span>}
          </div>
          <div className={styles.note}>Stored in this browser only — never saved in the project file or share links.</div>
        </>
      )}
      <label className={styles.toggle} title={propertyDescription('Board', 'useDhcp')}>
        <input
          type="checkbox"
          checked={useDhcp}
          onChange={(event) => updateNodeProperty(boardNodeId, 'useDhcp', event.target.checked)}
        />
        <span>Get an address from the router (DHCP)</span>
      </label>
      {!useDhcp && ADDRESS_FIELDS.map((field) => {
        const value = typeof props?.[field.key] === 'string' ? String(props[field.key]) : ''
        // DNS may stay empty; the other three must each be an address.
        const invalid = field.key === 'staticDns'
          ? value.trim() !== '' && parseIpv4(value) === null
          : parseIpv4(value) === null
        return (
          <div className={styles.field} key={field.key}>
            <label className={styles.fieldLabel} htmlFor={id(field.key)}>{field.label}</label>
            <input
              id={id(field.key)}
              className={`nodrag ${styles.fieldInput}`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              title={propertyDescription('Board', field.key)}
              aria-invalid={invalid}
              value={value}
              placeholder={field.placeholder}
              onChange={(event) => updateNodeProperty(boardNodeId, field.key, event.target.value)}
            />
          </div>
        )
      })}
      {wirelessOffered && (
        <label className={styles.toggle} title={propertyDescription('Board', 'wirelessUpdates')}>
          <input type="checkbox" checked={wireless} onChange={(event) => setWireless(event.target.checked)} />
          <span>Wireless updates</span>
        </label>
      )}
      {wireless && (
        <>
          <div className={styles.field}>
            <label className={styles.fieldLabel} htmlFor={id('ota-password')}>Update password</label>
            <WifiPasswordInput
              id={id('ota-password')}
              className={`nodrag ${styles.fieldInput}`}
              value={credentials.otaPassword ?? ''}
              onChange={(otaPassword) => setCredentials(key, { otaPassword })}
            />
            {updatePasswordProblem && (
              <>
                <span className={styles.problem} role="alert">The update password {updatePasswordProblem}.</span>
                <button
                  type="button"
                  className={styles.generate}
                  onClick={() => setCredentials(key, { otaPassword: newWirelessPassword() })}
                >
                  Generate a password
                </button>
              </>
            )}
          </div>
          <div className={styles.field}>
            <label className={styles.fieldLabel} htmlFor={id('ota-address')}>Update address (optional)</label>
            <input
              id={id('ota-address')}
              className={`nodrag ${styles.fieldInput}`}
              type="text"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              aria-invalid={updateAddressProblem !== null}
              value={credentials.otaAddress ?? ''}
              onChange={(event) => setCredentials(key, { otaAddress: event.target.value })}
              placeholder={defaultHost}
            />
            {updateAddressProblem && <span className={styles.problem} role="alert">The update address {updateAddressProblem}.</span>}
          </div>
          <div className={styles.note}>
            Upload once over USB with this on. After that, choose “Over the network” as the port in Board &amp; Port. The board keeps the password it was last uploaded with, so a changed one takes effect with the next upload over USB. The program crosses your network unencrypted with the Wi-Fi password inside it, so use this only on a network you trust.
          </div>
        </>
      )}
      {homeAssistant && (
        <>
          <div className={styles.header}>
            <strong>MQTT broker</strong>
            <span>Where this board’s Home Assistant node publishes: the broker Home Assistant itself uses, often the same computer.</span>
          </div>
          <div className={styles.field}>
            <label className={styles.fieldLabel} htmlFor={id('mqtt-host')}>Broker address</label>
            <input
              id={id('mqtt-host')}
              className={`nodrag ${styles.fieldInput}`}
              type="text"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              aria-invalid={brokerProblems.host !== null}
              value={credentials.mqttHost ?? ''}
              onChange={(event) => setCredentials(key, { mqttHost: event.target.value })}
              placeholder="192.168.1.10 or homeassistant.local"
            />
            {brokerProblems.host && <span className={styles.problem} role="alert">The broker address {brokerProblems.host}.</span>}
          </div>
          <div className={styles.field}>
            <label className={styles.fieldLabel} htmlFor={id('mqtt-port')}>Broker port</label>
            <ClampedNumberInput
              id={id('mqtt-port')}
              className={`nodrag ${styles.fieldInput}`}
              ariaLabel="Broker port"
              value={broker.port}
              min={1}
              max={65535}
              step={1}
              commitWhenDone
              onCommit={(mqttPort) => setCredentials(key, { mqttPort })}
            />
          </div>
          <div className={styles.field}>
            <label className={styles.fieldLabel} htmlFor={id('mqtt-user')}>Broker user name</label>
            <input
              id={id('mqtt-user')}
              className={`nodrag ${styles.fieldInput}`}
              type="text"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              aria-invalid={brokerProblems.user !== null}
              value={credentials.mqttUser ?? ''}
              onChange={(event) => setCredentials(key, { mqttUser: event.target.value })}
              placeholder="empty if the broker asks for none"
            />
            {brokerProblems.user && <span className={styles.problem} role="alert">The broker user name {brokerProblems.user}.</span>}
          </div>
          <div className={styles.field}>
            <label className={styles.fieldLabel} htmlFor={id('mqtt-password')}>Broker password</label>
            <WifiPasswordInput
              id={id('mqtt-password')}
              className={`nodrag ${styles.fieldInput}`}
              value={credentials.mqttPassword ?? ''}
              onChange={(mqttPassword) => setCredentials(key, { mqttPassword })}
            />
            {brokerProblems.password && <span className={styles.problem} role="alert">The broker password {brokerProblems.password}.</span>}
          </div>
          <div className={styles.note}>
            Stored in this browser only — never saved in the project file or share links. The sketch holds the user name and password as plain text and sends them unencrypted, so give the board a broker account of its own.
          </div>
        </>
      )}
    </section>
  )
}
