import type { StudioNode, StudioEdge } from '../../state/graphStore'
import type { DisplayDocumentRegistry } from '../../state/displays/displayDocument'
import { displayWidgetPorts } from '../../state/displays/displayRegistry'
import { customDisplayResourceIssues } from '../../state/displays/customDisplayResources'
import { customDisplayMountPlan, displayRuntimeId, mountedPanelGeometry, mountedSizeIssue } from '../../state/displays/mountedDisplays'
import { parseDisplayWidgetPortId } from '../../state/displays/displayRegistry'
import { controlReferenceCpp, type ControlReference, type createControlGraph } from '../controlGraph'
import { packedColorCpp } from '../colorControlCpp'
import { customDisplayId } from './customDisplayId'
import { shownDesignId } from '../../state/displays/transportDisplay'
import { displayControlInitialValues } from '../../state/player/wireFirstControls'
import { customDisplayPanelFromProps } from './customDisplayPanelCpp'
import { customDisplayLvglOutputExpression, customDisplayLvglRestExpression, type CustomDisplayLvglEmit, type CustomDisplayLvglBinding } from './customDisplayLvglCpp'
import { resolveBoundWidgets, type DisplaySourceReading } from './displaySourceExpressions'

/** One widget output snapshot, before it is known whether it needs a gate. */
export interface CustomDisplaySample {
  type: 'bool' | 'float' | 'color' | 'string'
  variable: string
  expression: string
}

/**
 * A widget output as the sketch reads it, at rest when the panel is off.
 *
 * A control nobody can touch reports its rest value rather than the position a
 * finger left it in — the same thing a disabled fixed layout does by drawing
 * nothing and reading no touch.
 */
export function customDisplaySampleCpp(sample: CustomDisplaySample, gate: string | null): string {
  const value = gate ? `${gate} ? (${sample.expression}) : ${customDisplayRestCpp(sample.type)}` : sample.expression
  return `  ${customDisplaySampleType(sample.type)} ${sample.variable} = ${value};`
}

/** The C++ type a widget output is read into. A colour is a CRGB, as the control graph's colour nodes carry it. */
function customDisplaySampleType(type: CustomDisplaySample['type']): string {
  return type === 'color' ? 'CRGB' : type === 'string' ? 'const char *' : type
}

/** What a widget output reads while no finger can reach it. */
function customDisplayRestCpp(type: CustomDisplaySample['type']): string {
  return type === 'bool' ? 'false' : type === 'color' ? 'CRGB::Black' : type === 'string' ? '""' : '0.0f'
}

/**
 * Resolve against the document registry, never stale/copied node handles.
 * Widget outputs are samples independent of Set inputs, including feedback
 * crossing multiple displays. Validation and template codegen share this plan.
 *
 * A panel owns the screen drawn on it (see
 * docs/design/displays.md#panel-ownership), so this
 * walks `TransportDisplay` panels that name a design in `displayId`, pulling
 * physical config and widgets both from the panel. A panel with no design
 * builds nothing here, the same way it builds nothing in codegen.
 */
export function customDisplayControlPlan(
  nodes: StudioNode[],
  documents: DisplayDocumentRegistry = {},
  generatorLabel = 'the show',
  edges: readonly StudioEdge[] = [],
) {
  const errors: string[] = [], sources: ControlReference[] = []
  // Bindings this generator has no reading for. Separate from `errors` on
  // purpose: a cable the user drew into a field the build cannot answer is a
  // mistake worth refusing, but a *binding* is often a template's default —
  // a Now Playing screen placed on a panel with no player wired yet. The
  // screen draws its own fallback text, exactly as the fixed layouts do for
  // the same missing reading, and validation says so without blocking a build.
  const unresolvedSources: { label: string; field: string }[] = []
  const symbols = new Set<string>()
  // The one mounted-screen walk, shared with deploy validation, the RAM
  // estimate and the normal generator. It also answers the two shapes this
  // used to diagnose by accident: a document on two panels came out as
  // "identifiers collide after sanitization", which named the wrong problem,
  // and a document on none was simply invisible while its widget wires still
  // asked the control graph for values.
  // A design no panel names is not stored. Two panels may show one design;
  // each glass below gets its own symbol stem.
  const mountPlan = customDisplayMountPlan(nodes)
  const displays = mountPlan.mounted.flatMap(({ panel: panelNode, document: node, documentId }) => {
    const label = String(node.data.label || node.id)
    const document = documents[documentId]
    if (!document) {
      errors.push(`${label}: the screen document is missing. Open the display editor to configure it.`)
      return []
    }
    // One glass, one symbol stem. A shared drawing uses the panel id so two
    // screens do not both declare `_cdScreen_<document>`. A drawing one panel
    // shows keeps the document id, which is what existing sketches name.
    const instanceId = displayRuntimeId(panelNode.id, documentId, nodes)
    const id = customDisplayId(instanceId)
    const assetId = customDisplayId(documentId)
    if (symbols.has(id)) errors.push(`${label}: display identifiers collide after sanitization. Recreate this display.`)
    symbols.add(id)
    if (!mountedPanelGeometry(panelNode.data.properties)) {
      errors.push(`${label}: its display module is not one this version drives.`)
      return []
    }
    const touchNode = nodes.find((candidate) => candidate.data.nodeType === 'TouchInput'
      && String(candidate.data.properties.panelId ?? '') === panelNode.id)
    // Calibration belongs to the glass and lives on its Touch node, as in the
    // plain sketch (nodes/output/codegen.ts). Read from the panel instead, a
    // show engine's screen ran on the defaults whatever Calibrate touch or
    // Flip X said: on 2026-12-08 a CYD read left and right swapped after both.
    const panel = {
      ...customDisplayPanelFromProps(customDisplayId(panelNode.id), panelNode.data.properties, touchNode?.data.properties ?? {}),
      manualTouch: true,
    }
    // The panel states the size; the document is what has to match it. Shared
    // with deploy validation so a normal sketch reports the same mismatch this
    // template refuses to build.
    const issue = mountedSizeIssue(label, mountedPanelGeometry(panelNode.data.properties)!, document.designSize)
    if (issue) errors.push(issue)
    errors.push(...customDisplayResourceIssues(document).map((issue) => `${label}: ${issue.message}`))
    const bindings: Record<string, CustomDisplayLvglBinding[]> = Object.create(null)
    const emit: CustomDisplayLvglEmit = {
      id,
      ...(assetId === id ? {} : { assetId }),
      document,
      bindings,
      initialValues: displayControlInitialValues(documentId, nodes, edges, panelNode.id),
    }
    const ports = document.widgets.flatMap(displayWidgetPorts)
    // Enabled lives on the panel now, not the document — the document has no
    // physical existence to be enabled or disabled. The property is the gate
    // until `templateControlRouting` resolves a wire into it, which happens
    // after this plan is built and before anything reads `panel.enabledExpr`.
    const enabled = panelNode.data.properties.enabled !== false
    panel.enabledExpr = enabled ? 'true' : 'false'
    // Recorded rather than rendered: whether this needs a runtime gate is only
    // settled once `templateControlRouting` has resolved a wire into Enabled,
    // and this plan is what that resolution is built on.
    const samples: CustomDisplaySample[] = []
    for (const port of ports.filter((port) => port.direction === 'output')) {
      if (port.dataType !== 'bool' && port.dataType !== 'float' && port.dataType !== 'color' && port.dataType !== 'string') {
        errors.push(`${label}.${port.label}: this widget output is unsupported by ${generatorLabel} control graph.`)
        continue
      }
      const reference = touchNode
        ? { nodeId: touchNode.id, port: port.id, type: port.dataType }
        : null
      // A wire-first control not yet on the screen reads at rest, and only
      // where something reads it: an unread constant is a dead local.
      const rest = customDisplayLvglRestExpression(emit, port.widgetId)
      if (rest !== null && !edges.some((edge) => edge.source === touchNode?.id && edge.sourceHandle === port.id)) continue
      if (reference) sources.push(reference)
      const expression = rest ?? customDisplayLvglOutputExpression(emit, port.widgetId)
      if (!expression) errors.push(`${label}.${port.label}: this widget has no firmware output.`)
      if (reference) samples.push({ type: port.dataType, variable: controlReferenceCpp(reference), expression: expression ?? '' })
    }
    return [{ nodeId: node.id, documentId, panelNodeId: panelNode.id, touchNodeId: touchNode?.id ?? null, label, enabled, ports, emit, panel, bindings, samples,
      // The panel's projection of which widgets read its source rather than a
      // cable. Kept rather than resolved here: which fields have a reading is
      // the generator's fact, not the plan's.
      widgetSources: panelNode.data.properties.widgetSources,
      // Its source is the template's own show or player. Set by `bindCustomDisplaySources`.
      ownSource: false }]
  })
  /*
   * A design set aside for a fixed layout keeps its widget ports and wires, so
   * the graph can still name them. They read at rest — the value a disabled
   * panel's controls report — rather than being refused, so choosing a fixed
   * layout for a while never costs the wiring that comes back with the design.
   */
  const resting: CustomDisplaySample[] = []
  for (const panelNode of nodes) {
    if (panelNode.data.nodeType !== 'TransportDisplay') continue
    const heldId = String(panelNode.data.properties.displayId ?? '')
    if (!heldId || shownDesignId(panelNode.data.properties)) continue
    const document = documents[heldId]
    const touchNode = nodes.find((candidate) => candidate.data.nodeType === 'TouchInput'
      && String(candidate.data.properties.panelId ?? '') === panelNode.id)
    if (!document || !touchNode) continue
    for (const port of document.widgets.flatMap(displayWidgetPorts)) {
      if (port.direction !== 'output' || (port.dataType !== 'bool' && port.dataType !== 'float' && port.dataType !== 'color' && port.dataType !== 'string')) continue
      // Only what something reads: an unread resting local is a warning.
      if (!edges.some((edge) => edge.source === touchNode.id && edge.sourceHandle === port.id)) continue
      const reference = { nodeId: touchNode.id, port: port.id, type: port.dataType }
      sources.push(reference)
      resting.push({ type: port.dataType, variable: controlReferenceCpp(reference), expression: customDisplayRestCpp(port.dataType) })
    }
  }
  return { displays, errors, sources, unresolvedSources, resting }
}

export function bindCustomDisplayControls(
  plan: ReturnType<typeof customDisplayControlPlan>,
  graph: ReturnType<typeof createControlGraph>,
  edges: StudioEdge[],
  generatorLabel = 'the show',
): void {
  for (const display of plan.displays) {
    for (const edge of edges.filter((edge) => edge.target === display.nodeId)) {
      // The panel's own inputs are not widget bindings. Now that the screen
      // belongs to the panel, `display` and `enabled` arrive on the same node
      // as the widgets, and this walk would otherwise report a wired Enabled
      // as a widget binding the show cannot evaluate.
      if (!parseDisplayWidgetPortId(String(edge.targetHandle ?? ''))) continue
      const port = display.ports.find((port) => port.direction === 'input' && port.id === edge.targetHandle)
      if (port?.dataType === 'color') {
        const reference = graph.input(display.nodeId, port.id, 'color')
        if (!reference) {
          plan.errors.push(`${display.label}.${port.label}: ${generatorLabel} cannot evaluate this colour. Use a colour node the control graph can resolve, or build a normal sketch.`)
          continue
        }
        const bindings = display.bindings[port.widgetId] ?? (display.bindings[port.widgetId] = [])
        bindings.push({ role: port.role, expression: packedColorCpp(controlReferenceCpp(reference)) })
        continue
      }
      if (port?.dataType === 'audio') {
        plan.errors.push(`${display.label}.${port.label}: a Spectrum reads live microphone or line-in audio, which ${generatorLabel} does not analyse. Build a normal sketch for it, or show a Chart of a level instead.`)
        continue
      }
      if (!port || (port.dataType !== 'float' && port.dataType !== 'bool' && port.dataType !== 'string')) {
        plan.errors.push(`${display.label}: ${generatorLabel} cannot evaluate ${port?.label ?? edge.targetHandle}. Use a float, boolean or text widget binding supported by the control graph.`)
        continue
      }
      const reference = graph.input(display.nodeId, port.id, port.dataType)
      if (!reference) {
        plan.errors.push(`${display.label}.${port.label}: ${generatorLabel} cannot evaluate this widget input. Use supported scalar nodes or build a normal sketch.`)
        continue
      }
      const bindings = display.bindings[port.widgetId] ?? (display.bindings[port.widgetId] = [])
      bindings.push({ role: port.role, expression: controlReferenceCpp(reference) })
    }
  }
}

/**
 * Bind the widgets that read the panel's source instead of a cable.
 *
 * The cable half above walks edges; this walks the projection the graph store
 * keeps on the panel, and asks the generator's own table for a reading. A
 * field the generator cannot answer is recorded by name rather than filled in,
 * and the widget keeps its own fallback — the same blank the fixed layouts
 * leave for a reading their build has no source for. A reading from another
 * board carries `live`, as a normal sketch's does.
 */
export function bindCustomDisplaySources(
  plan: ReturnType<typeof customDisplayControlPlan>,
  sourceFor: (panelId: string) => DisplaySourceReading,
): void {
  for (const display of plan.displays) {
    const { expressions, live, own } = sourceFor(display.panelNodeId)
    display.ownSource = own === true
    const resolved = resolveBoundWidgets(display.widgetSources, expressions, live)
    for (const { widgetId, role, ...reading } of resolved.bindings) {
      const bindings = display.bindings[widgetId] ?? (display.bindings[widgetId] = [])
      bindings.push({ role: role as CustomDisplayLvglBinding['role'], ...reading })
    }
    for (const { field } of resolved.unresolved) {
      plan.unresolvedSources.push({ label: display.label, field })
    }
  }
}

/** Every source field bound on any screen in this plan that reads the template's own show or player. */
export function boundDisplaySourceFields(plan: ReturnType<typeof customDisplayControlPlan>): Set<string> {
  const fields = new Set<string>()
  for (const display of plan.displays) {
    if (!display.ownSource) continue
    for (const entry of Object.values((display.widgetSources ?? {}) as Record<string, { field?: unknown }>)) {
      const field = String(entry?.field ?? '')
      if (field) fields.add(field)
    }
  }
  return fields
}
