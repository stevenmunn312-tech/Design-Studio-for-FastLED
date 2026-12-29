import { useMemo } from 'react'
import { boardPinVerdict, boardProfileById, selectedPhysicalBoardProfile } from '../../build/boards/boardProfiles'
import { rootGraphNodes, useGraphStore } from '../../state/graphStore'
import { useUploadStore } from '../../state/upload/uploadStore'
import { useModalFocus } from '../../hooks/useModalFocus'
import { CustomBoardGraphic } from '../Hardware/CustomBoardGraphic'
import type { PhysicalBoardPinProfile, PhysicalBoardProfile } from '../../build/boards/boardProfiles'
import styles from './BoardPinout.module.css'

// "Is this the board in my hand?" — the render beside its own pin list, so the
// answer is a glance rather than a pin-by-pin comparison against a datasheet.
//
// Pins are grouped by the side their anchor declares, matching the physical
// board when held USB-down. Every profile stores its rails in that orientation,
// so there is no per-board rotation here.

function sideOf(profile: PhysicalBoardProfile, pin: PhysicalBoardPinProfile) {
  return profile.pinAnchors?.find((a) => a.id === pin.anchorId)?.labelAlign
}

function PinRow({ profile, pin, align }: {
  profile: PhysicalBoardProfile
  pin: PhysicalBoardPinProfile
  align: 'left' | 'right'
}) {
  const verdict = pin.gpio !== undefined ? boardPinVerdict(profile, pin.gpio) : undefined
  // Only three states earn a colour. `unknown` stays neutral on purpose: it
  // means the board has no opinion, which must not look like approval.
  const tone = verdict?.standing === 'safe' ? styles.safe
    : verdict?.standing === 'caution' ? styles.caution
      : verdict?.standing === 'reserved' ? styles.reserved
        : styles.unknown
  return (
    <li className={`${styles.pin} ${align === 'right' ? styles.pinRight : ''}`}>
      <span className={`${styles.dot} ${tone}`} aria-hidden="true" />
      <span className={styles.pinLabel}>{pin.label}</span>
      {verdict?.reason && <span className={styles.pinReason} title={verdict.reason}>ⓘ</span>}
    </li>
  )
}

export default function BoardPinoutPopup() {
  const pinoutProfileId = useUploadStore((s) => s.pinoutProfileId)
  const closePinout = useUploadStore((s) => s.closePinout)
  // A custom board is not in the stock catalogue; it is whichever of the
  // project's boards has this ID. The resolver returns the same object until
  // that board changes, so the selector is stable.
  const customProfile = useGraphStore((s) => {
    for (const node of rootGraphNodes(s)) {
      if (node.data.nodeType !== 'Board') continue
      const board = selectedPhysicalBoardProfile([node])
      if (board?.custom && board.id === pinoutProfileId) return board
    }
    return undefined
  })
  const profile = !pinoutProfileId ? undefined : customProfile ?? boardProfileById(pinoutProfileId)

  const { left, right, other } = useMemo(() => {
    const pins = profile?.pins ?? []
    return {
      left: pins.filter((p) => sideOf(profile!, p) === 'left'),
      right: pins.filter((p) => sideOf(profile!, p) === 'right'),
      other: pins.filter((p) => {
        const side = sideOf(profile!, p)
        return side !== 'left' && side !== 'right'
      }),
    }
  }, [profile])

  if (!profile) return null

  return <PinoutDialog profile={profile} left={left} right={right} other={other} onClose={closePinout} />
}

// Mounted only while a board is shown, so the modal focus trap finds its
// dialog on first mount.
function PinoutDialog({ profile, left, right, other, onClose }: {
  profile: PhysicalBoardProfile
  left: PhysicalBoardPinProfile[]
  right: PhysicalBoardPinProfile[]
  other: PhysicalBoardPinProfile[]
  onClose: () => void
}) {
  // Opened from the board menu, so Escape closes the pinout and not the menu.
  const dialogRef = useModalFocus<HTMLDivElement>(onClose)

  return (
    <div className={styles.overlay} onClick={onClose} role="presentation">
      <div
        ref={dialogRef}
        className={styles.popup}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`${profile.label} pinout`}
        tabIndex={-1}
      >
        <div className={styles.header}>
          <div>
            <div className={styles.title}>{profile.label}</div>
            <div className={styles.subtitle}>
              {profile.manufacturer}
              {profile.processor ? ` · ${profile.processor}` : ''}
              {profile.memory ? ` · ${profile.memory.flashMb} MB flash` : ''}
              {profile.memory?.psramMb ? ` · ${profile.memory.psramMb} MB PSRAM` : ''}
            </div>
            {profile.custom && (
              <div className={styles.subtitle}>
                {`${profile.sourceSummary} · build settings from ${profile.custom.referenceLabel}`}
              </div>
            )}
          </div>
          <button className={styles.closeBtn} onClick={onClose} aria-label="Close pinout">×</button>
        </div>

        <div className={styles.board}>
          <ul className={styles.rail}>
            {left.map((pin) => <PinRow key={pin.id} profile={profile} pin={pin} align="left" />)}
          </ul>

          {profile.custom
            ? (
              <CustomBoardGraphic
                className={`${styles.render} ${styles.customRender}`}
                definition={profile.custom.definition}
                defaultI2c={profile.custom.defaultI2c}
              />
            )
            : profile.render
            ? (
              <img
                className={styles.render}
                src={`/${profile.render.file}`}
                width={profile.render.widthPx}
                height={profile.render.heightPx}
                alt={`${profile.label} board render, USB connector down`}
                loading="lazy"
              />
            )
            : <div className={styles.noRender}>No render imported for this board.</div>}

          <ul className={`${styles.rail} ${styles.railRight}`}>
            {right.map((pin) => <PinRow key={pin.id} profile={profile} pin={pin} align="right" />)}
          </ul>
        </div>

        {other.length > 0 && (
          <div className={styles.otherRail}>
            <div className={styles.otherTitle}>Not on the side headers</div>
            <ul className={styles.otherPins}>
              {other.map((pin) => <PinRow key={pin.id} profile={profile} pin={pin} align="left" />)}
            </ul>
          </div>
        )}

        <ul className={styles.legend}>
          <li><span className={`${styles.dot} ${styles.safe}`} /> Free to use</li>
          <li><span className={`${styles.dot} ${styles.caution}`} /> Usable, with a caveat</li>
          <li><span className={`${styles.dot} ${styles.reserved}`} /> Not available on this board</li>
          <li><span className={`${styles.dot} ${styles.unknown}`} /> No board data</li>
        </ul>

        {profile.safetyNotes && profile.safetyNotes.length > 0 && (
          <details className={styles.notes}>
            <summary>Board notes ({profile.safetyNotes.length})</summary>
            <ul>{profile.safetyNotes.map((note, i) => <li key={i}>{note}</li>)}</ul>
          </details>
        )}

        {profile.caveats.length > 0 && (
          <p className={styles.caveat}>{profile.caveats.join(' ')}</p>
        )}
      </div>
    </div>
  )
}
