// Browser state for one guided touch-calibration run.
//
// The serial reader remains deviceTelemetryStore: the helper owns a port
// exclusively, so this store receives already-parsed raw samples and never
// opens hardware itself. The capture rules and calibration math live in
// transportTouch.ts beside coordinate rotation and hit regions.
//
// It also owns the *run*, not just the capture — put the board in a state
// where it can answer, and put it back afterwards. Calibration used to be a
// checklist the user performed around the wizard (turn on a Board property,
// give the panel a layout that samples touch, upload a graph that passes
// deploy validation, connect serial) and the last two were often impossible
// for the graph being calibrated. Here it is one button: a measuring sketch
// generated from the panel alone, uploaded, listened to, and disconnected when
// the bounds are saved.

import { create } from 'zustand'
import {
  beginTouchCalibrationCorner,
  captureTouchCalibrationSample,
  createTouchCalibrationCapture,
  retryTouchCalibrationCorner,
  type RawTouchPoint,
  type TouchCalibrationCapture,
  type TouchCalibrationGlass,
} from './transportTouch'
import { generateTouchCalibrationSketch, touchCalibrationTargetFor } from '../../codegen/sketches/touchCalibrationSketch'
import { rootGraphNodes, useGraphStore } from '../graphStore'
import { tftControllerForProps } from '../nodeLibrary'
import { asTftRotation } from './tftSurface'
import { useUploadStore } from '../upload/uploadStore'

export interface TouchCalibrationSession extends TouchCalibrationCapture {
  nodeId: string
  /** True while the measuring sketch is compiling and flashing. */
  preparing: boolean
  /** Set once the board has been flashed with the measuring sketch, so the
   *  wizard can say the project needs uploading again when it finishes. */
  sketchUploaded: boolean
}

interface TouchCalibrationState {
  session: TouchCalibrationSession | null
  start: (nodeId: string) => void
  /** Build, upload and listen — everything between "Calibrate" and "press a corner". */
  prepare: () => Promise<void>
  /** Start the four corners again without reflashing a board already measuring. */
  restart: () => void
  beginCorner: () => void
  retryCorner: () => void
  ingestRawSample: (sample: RawTouchPoint) => void
  cancel: () => void
}

/**
 * The panel this Touch node reads, and the sketch that measures it.
 *
 * Null when the pairing is broken — a Touch node whose `panelId` names nothing,
 * which the wizard reports rather than uploading a sketch built from defaults
 * that would drive whatever pins the library happens to suggest.
 */
function calibrationPanelFor(nodeId: string) {
  const nodes = rootGraphNodes(useGraphStore.getState())
  const touch = nodes.find((node) => node.id === nodeId)
  const panelId = String((touch?.data.properties as Record<string, unknown> | undefined)?.panelId ?? '')
  const panel = nodes.find((node) => node.id === panelId && node.data.nodeType === 'TransportDisplay')
  if (!panel) return null
  const properties = panel.data.properties as Record<string, unknown>
  // A panel this version does not have has no registers to calibrate against.
  const controller = tftControllerForProps(properties)
  if (!controller) return null
  return { touch, properties, controller, rotation: asTftRotation(properties.tftRotation) }
}

/** The glass a run measures, so the corners can be placed on it. */
function calibrationGlassFor(nodeId: string): TouchCalibrationGlass | null {
  const panel = calibrationPanelFor(nodeId)
  return panel ? { width: panel.controller.width, height: panel.controller.height, rotation: panel.rotation } : null
}

function calibrationSketchFor(nodeId: string): string | null {
  const panel = calibrationPanelFor(nodeId)
  if (!panel) return null
  const { touch, properties, controller, rotation } = panel
  return generateTouchCalibrationSketch(touchCalibrationTargetFor(
    properties,
    controller,
    rotation,
    // The glass's own saved calibration, so the mark says what this panel
    // currently makes of a press — the mirror of your finger before a run,
    // under it after one.
    touch?.data.properties as Record<string, unknown> | undefined,
  ))
}

/** Counts wizard openings and closings, so an upload that outlives its wizard is ignored. */
let wizardRun = 0

export const useTouchCalibrationStore = create<TouchCalibrationState>((set, get) => ({
  session: null,

  start: (nodeId) => {
    wizardRun += 1
    set({
      session: {
        nodeId,
        ...createTouchCalibrationCapture(calibrationGlassFor(nodeId)),
        // Capture starts at `ready`; a fresh run starts one step earlier,
        // because nothing can be read until the board is measuring.
        phase: 'prepare',
        preparing: false,
        sketchUploaded: false,
      },
    })
  },

  prepare: async () => {
    const session = get().session
    if (!session || session.preparing) return
    const sketch = calibrationSketchFor(session.nodeId)
    if (!sketch) {
      set((state) => state.session
        ? { session: { ...state.session, error: 'This Touch node is not linked to a display panel.' } }
        : state)
      return
    }
    set((state) => state.session
      ? { session: { ...state.session, preparing: true, error: null } }
      : state)
    const upload = useUploadStore.getState()
    // Not cached as the project's last sketch: this is an instrument, and
    // "upload last sketch" must never reflash it in place of the project.
    const run = wizardRun
    const flashed = await upload.runUpload(sketch, undefined, { cache: false })
    // Closed (or reopened) while uploading: nothing is left to release the port.
    if (run !== wizardRun) return
    if (!flashed) {
      set((state) => state.session
        ? { session: { ...state.session, preparing: false, error: 'The measuring sketch did not upload. The Output console has the build log.' } }
        : state)
      return
    }
    /*
     * Started, never awaited.
     *
     * `startSerial` resolves when the connection *ends*, not when it opens — it
     * awaits the read loop — so awaiting it here left the wizard on "Uploading…"
     * for as long as the port stayed open, which is to say forever. It flips
     * `serialConnected` synchronously before that first await, so the state is
     * already true by the time this call returns. Every other caller treats it
     * the same way (`void startSerial()`).
     */
    void useUploadStore.getState().startSerial()
    set((state) => state.session
      ? {
        session: {
          ...state.session,
          preparing: false,
          sketchUploaded: true,
          phase: 'ready',
          error: useUploadStore.getState().serialConnected
            ? null
            : 'Uploaded, but the serial port did not open. Reconnect it to continue.',
        },
      }
      : state)
  },

  restart: () => set((state) => state.session
    ? {
      session: {
        ...state.session,
        // The panel read again: it may have been rotated since the run began.
        ...createTouchCalibrationCapture(calibrationGlassFor(state.session.nodeId)),
        // A board already running the measuring sketch does not need it twice,
        // and `createTouchCalibrationCapture` already starts at `ready`.
        ...(state.session.sketchUploaded ? {} : { phase: 'prepare' as const }),
      },
    }
    : state),

  beginCorner: () => set((state) => state.session
    ? { session: { ...state.session, ...beginTouchCalibrationCorner(state.session) } }
    : state),

  retryCorner: () => set((state) => state.session
    ? { session: { ...state.session, ...retryTouchCalibrationCorner(state.session) } }
    : state),

  ingestRawSample: (sample) => set((state) => state.session
    ? { session: { ...state.session, ...captureTouchCalibrationSample(state.session, sample) } }
    : state),

  /*
   * Closing releases the port.
   *
   * The wizard opened it, so the wizard gives it back — leaving it held would
   * block the next upload, which is exactly what the user has to do next. Only
   * when this run actually connected: a wizard closed before uploading must
   * not stop a serial monitor the user had already running.
   */
  cancel: () => {
    wizardRun += 1
    if (get().session?.sketchUploaded) useUploadStore.getState().stopSerial()
    set({ session: null })
  },
}))
