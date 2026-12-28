import { useState } from 'react'
import { useGraphStore, useNodeProperties } from '../../../state/graphStore'
import { useNetworkCredentialsStore } from '../../../state/peripherals/networkCredentials'
import { boardNetworkCredentialsKey } from '../../../state/peripherals/boardNetwork'
import {
  HOME_ASSISTANT_EFFECTS_MAX, HOME_ASSISTANT_SHOW_EFFECTS_MAX, homeAssistantEffects, homeAssistantEffectsFromText,
  homeAssistantShowEngine,
} from '../../../state/peripherals/homeAssistant'
import { enginePatternIds } from '../../../state/patterns/patternSets'
import { mqttHostProblem, mqttPortOf } from '../../../state/peripherals/mqttBroker'
import { useNodeBoardId } from '../../Hardware/boardSelection'
import BoardNetworkNote from './BoardNetworkNote'
import styles from './HomeAssistantBody.module.css'

/**
 * The Home Assistant node's own rows: the effect names, one a line, and the
 * broker the board will publish to. With Controls wired into a show the
 * effects are that show's patterns, so the box gives way to a line saying so.
 * The broker is set with the Wi-Fi in the Board's Network settings and kept
 * on this machine (mqttBroker.ts), so the node only says where it stands; the
 * note under it opens those settings.
 */
export default function HomeAssistantBody({ nodeId }: { nodeId: string }) {
  const props = useNodeProperties(nodeId)
  const updateNodeProperty = useGraphStore((s) => s.updateNodeProperty)
  const key = boardNetworkCredentialsKey({ id: useNodeBoardId(nodeId) })
  const host = useNetworkCredentialsStore((s) => (s.byNodeId[key]?.mqttHost ?? '').trim())
  const port = useNetworkCredentialsStore((s) => mqttPortOf(s.byNodeId[key]?.mqttPort))
  // The show the Controls drive: its label, and how many patterns it plays.
  const showLabel = useGraphStore((s) => {
    const show = homeAssistantShowEngine(s.nodes, s.edges, nodeId)
    return show ? String(show.data.label || 'the show') : null
  })
  const showPatterns = useGraphStore((s) => {
    const show = homeAssistantShowEngine(s.nodes, s.edges, nodeId)
    return show ? enginePatternIds(s.nodes, s.edges, show.id).length : 0
  })
  // What is being typed, kept as typed: the stored list has no blank lines,
  // so showing it mid-edit would swallow each new line as it was made.
  const [draft, setDraft] = useState<string | null>(null)
  const effects = homeAssistantEffects(props.effects)
  const text = draft ?? effects.join('\n')

  const broker = !host
    ? 'No MQTT broker is set on this computer yet. Enter it in Network settings.'
    : mqttHostProblem(host)
      ? 'The MQTT broker address needs correcting in Network settings.'
      : `Publishes to the MQTT broker at ${host}:${port}.`
  const offered = Math.min(showPatterns, HOME_ASSISTANT_SHOW_EFFECTS_MAX)

  return (
    <div className={styles.body}>
      {showLabel !== null ? (
        <div className={styles.note}>
          {offered === 0
            ? `${showLabel} has no patterns yet, so the light offers no effects.`
            : offered === 1
              ? `The light's one effect is the pattern of ${showLabel}.`
              : `The effects are the ${offered} patterns of ${showLabel}. Home Assistant shows the one playing, and choosing one plays it, except in Sequence order.`}
        </div>
      ) : (
        <>
          <label className={styles.label} htmlFor={`${nodeId}-ha-effects`}>
            <span>Effects, one a line</span>
            <span>{effects.length} of {HOME_ASSISTANT_EFFECTS_MAX}</span>
          </label>
          <textarea
            id={`${nodeId}-ha-effects`}
            className={`nodrag nowheel ${styles.effects}`}
            rows={Math.min(8, Math.max(3, text.split('\n').length))}
            spellCheck={false}
            value={text}
            placeholder={'Rainbow\nFire\nOcean'}
            onChange={(event) => {
              setDraft(event.target.value)
              updateNodeProperty(nodeId, 'effects', homeAssistantEffectsFromText(event.target.value))
            }}
            // Leaving the box shows the list as it is kept: repeats and blank lines gone.
            onBlur={() => setDraft(null)}
          />
        </>
      )}
      <div className={styles.note}>{broker}</div>
      <BoardNetworkNote nodeId={nodeId} />
    </div>
  )
}
