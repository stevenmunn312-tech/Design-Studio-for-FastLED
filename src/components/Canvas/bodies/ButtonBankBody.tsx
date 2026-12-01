import { useEffect, useMemo } from 'react'
import { Handle, Position, useUpdateNodeInternals } from '@xyflow/react'
import { rootGraphNodes, useGraphStore } from '../../../state/graphStore'
import { useHardwareInputStore } from '../../../state/peripherals/hardwareInputStore'
import {
  BUTTON_BANK_ADD_HANDLE,
  BUTTON_BANK_ADD_LABEL,
  MAX_BUTTON_BANK_ENTRIES,
  buttonBankHandle,
  buttonPressKey,
  normalizeButtonBankEntries,
} from '../../../state/player/buttonBank'
import { portColor } from '../../../state/nodeLibrary'
import styles from './ButtonBankBody.module.css'
import { portHandleStyle } from '../nodeHandleStyle'

const BOOL_COLOR = portColor('bool')

function activateHandleFromKeyboard(event: React.KeyboardEvent<HTMLDivElement>) {
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  event.stopPropagation()
  event.currentTarget.click()
}

export default function ButtonBankBody({ nodeId }: { nodeId: string }) {
  const saved = useGraphStore((state) => {
    const node = rootGraphNodes(state).find((candidate) => candidate.id === nodeId)
    return (node?.data.properties as Record<string, unknown> | undefined)?.buttons
  })
  const entries = useMemo(() => normalizeButtonBankEntries(saved), [saved])
  const pressed = useHardwareInputStore((state) => state.button)
  const setButton = useHardwareInputStore((state) => state.setButton)
  const updateNodeInternals = useUpdateNodeInternals()

  useEffect(() => updateNodeInternals(nodeId), [entries.length, nodeId, updateNodeInternals])

  const release = (key: string) => setButton(key, false)

  return (
    <div className={styles.bank} aria-label="Button controls">
      {entries.map((entry) => {
        const handle = buttonBankHandle(entry.id)
        const stateKey = buttonPressKey(nodeId, entry.id)
        const isPressed = pressed.get(stateKey) ?? false
        return (
          <div className={styles.row} key={entry.id}>
            <button
              type="button"
              className={`nodrag ${styles.press} ${isPressed ? styles.pressActive : ''}`}
              aria-label={`Press ${entry.label}`}
              aria-pressed={isPressed}
              title={`Preview ${entry.label}`}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId)
                setButton(stateKey, true)
              }}
              onPointerUp={() => release(stateKey)}
              onPointerCancel={() => release(stateKey)}
              onLostPointerCapture={() => release(stateKey)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') setButton(stateKey, true)
              }}
              onKeyUp={(event) => {
                if (event.key === 'Enter' || event.key === ' ') release(stateKey)
              }}
            >
              <span />
            </button>
            <span className={styles.label} title={entry.label}>{entry.label}</span>
            <span className={styles.pin}>{typeof entry.pin !== 'number' ? `EXPANDER ${entry.pin.pin}` : entry.pin >= 0 ? `GPIO ${entry.pin}` : 'UNASSIGNED'}</span>
            <Handle
              type="source"
              position={Position.Right}
              id={handle}
              title={`${entry.label} · bool`}
              role="button"
              tabIndex={0}
              aria-label={`Connect from Button ${entry.label} output, bool. Press Enter or Space to choose a destination port.`}
              onKeyDown={activateHandleFromKeyboard}
              style={{ ...portHandleStyle('bool', BOOL_COLOR), top: '50%', right: -8 }}
            />
          </div>
        )
      })}
      {entries.length < MAX_BUTTON_BANK_ENTRIES && (
        <div className={`${styles.row} ${styles.addRow}`}>
          <span className={styles.addGlyph}>+</span>
          <span className={styles.addLabel}>{BUTTON_BANK_ADD_LABEL}</span>
          <Handle
            type="source"
            position={Position.Right}
            id={BUTTON_BANK_ADD_HANDLE}
            title="Connect to create and name a button"
            role="button"
            tabIndex={0}
            aria-label="Connect from Button Add button output to add a named button wired to that input."
            onKeyDown={activateHandleFromKeyboard}
            style={{ ...portHandleStyle('bool', BOOL_COLOR), top: '50%', right: -8 }}
          />
        </div>
      )}
    </div>
  )
}
