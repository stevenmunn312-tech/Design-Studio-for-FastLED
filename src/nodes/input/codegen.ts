import { controlInputCpp } from '../../codegen/controlInputCpp'
import { powerMonitorLoopCpp } from '../../codegen/peripherals/powerMonitorCpp'
import { audioSourceControlCpp } from '../../codegen/audio/audioEngineCpp'
import { AUDIO_SOURCE_INPUT, audioSourcePressSettings } from '../../state/audio/audioSourceSwitch'
import { presenceSensorLoopCpp } from '../../codegen/peripherals/presenceSensorCpp'
import { lightSensorLoopCpp } from '../../codegen/peripherals/lightSensorCpp'
import { environmentSensorLoopCpp } from '../../codegen/peripherals/environmentSensorCpp'
import { temperatureSensorLoopCpp } from '../../codegen/peripherals/temperatureSensorCpp'
import { distanceSensorLoopCpp, distanceSensorXshutSetupCpp } from '../../codegen/peripherals/distanceSensorCpp'
import { distanceSensorTransport } from '../../state/peripherals/distanceSensor'
import { motionActiveLevel } from '../../state/peripherals/motionSensor'
import { joystickLoopCpp, joystickSetupCpp } from '../../codegen/peripherals/joystickCpp'
import { keypadKeysRead, keypadLoopCpp, keypadSetupCpp } from '../../codegen/peripherals/keypadCpp'
import { motionVectorLoopCpp } from '../../codegen/peripherals/motionVectorCpp'
import { touchPadLoopCpp, touchPadPadsRead } from '../../codegen/peripherals/touchPadCpp'
import { digitalReadCpp, inputPinModeCpp, sanitizePin } from '../../codegen/hardwarePins'
import type { NodeEmitters, NodeEmitter } from '../../codegen/emitContext'
import { rtcModuleDevice } from '../../state/peripherals/rtcModule'
import { rtcInputLoopCpp } from '../../codegen/peripherals/rtcInputCpp'
import { webRemoteFirmware, webRemoteLivePublicationCpp } from '../../codegen/peripherals/webRemoteCpp'
import { displayInputReadings } from '../../codegen/displays/displayInputExpressions'
import { phoneLiveInputs, shownPhoneLiveReadings } from '../../state/displays/phoneLive'
import { displayWidgetPortId } from '../../state/displays/displayRegistry'
import { espNowInputEmission } from '../../codegen/peripherals/espNowInputCpp'
import { homeAssistantFirmware } from '../../codegen/peripherals/homeAssistantCpp'
import { boardNetworkIdentity, networkBoardIn } from '../../state/peripherals/boardNetwork'
import { dmxListenPort, dmxListenUniverse, dmxTransceiverIn, sacnMulticastGroup } from '../../state/peripherals/dmxTransceiver'
import { midiChannel, midiInterfaceIn, midiUsesUart } from '../../state/peripherals/midiSource'
import { firmwareUartPorts } from '../../build/pins/uartAssignment'
import { uartPortDeclarationCpp } from '../../codegen/peripherals/uartPortCpp'
import { artPollBindIndex, artPollReplyCpp } from '../../codegen/peripherals/artPollReplyCpp'

/** The outputs of this node something reads. */
const wiredPorts = (nodeId: string, edges: readonly { source: string; sourceHandle?: string | null }[]): Set<string> =>
  new Set(edges.filter((edge) => edge.source === nodeId).map((edge) => edge.sourceHandle ?? ''))

const controlInput: NodeEmitter = ({ node, id, p, ln, pinSetupLines, edges, globalLines }) => {
  const ports = wiredPorts(node.id, edges)
  const emit = controlInputCpp(node.data.nodeType, id, p, ports)!
  // An encoder's decode function, and a native touch pad's resting level. The
  // other inputs' helpers are the generator's own to place, so only these are
  // taken from the emission.
  if (node.data.nodeType === 'EncoderInput' || node.data.nodeType === 'TouchButtonInput') {
    for (const helper of emit.helpers ?? []) if (!globalLines.includes(helper)) globalLines.push(helper)
  }
  for (const line of emit.setup) pinSetupLines.add(line)
  for (const line of emit.loop) ln(line)
}

export const INPUT_EMITTERS: NodeEmitters = {
  Audio({ ln, node, audioSwitch, incoming, nodeMap, boolExpr, f }) {
    ln(`  // Audio capability — the selected hardware source is hosted once by the sketch.`)
    // A wired Source switches it: the engine opened every source on the bench.
    if (!audioSwitch || !incoming.has(`${node.id}:${AUDIO_SOURCE_INPUT}`)) return
    const wire = incoming.get(`${node.id}:${AUDIO_SOURCE_INPUT}`)
    for (const line of audioSourceControlCpp({
      drive: audioSwitch.drive,
      valueExpr: audioSwitch.drive === 'press' ? boolExpr(node.id, AUDIO_SOURCE_INPUT) : f(AUDIO_SOURCE_INPUT, AUDIO_SOURCE_INPUT, 0),
      count: audioSwitch.sources.length,
      debounceMs: audioSourcePressSettings(wire ? nodeMap.get(wire.srcId)?.data.nodeType : undefined).debounceMs,
    })) ln(line)
  },
  TouchButtonInput: controlInput,
  ButtonBank: controlInput,
  PotInput: controlInput,
  DigitalSensorInput: controlInput,
  AnalogSensorInput: controlInput,
  EncoderInput: controlInput,
  IRRemoteInput({ id, p, opts, irNodes }) {
    // A pattern extracted into a show (`deferPruning`) leaves the receiver to the show.
    if (!opts.deferPruning) irNodes.push({ id, pin: sanitizePin(p.pin, 13), buttons: p.buttons, debug: p.debug === true })
  },
  // The phone page, its state and the server. The shared network itself is
  // emitted once by generateCpp, since this node is one of its users.
  // What the page shows is stored after everything else in the pass.
  WebRemoteInput(ctx) {
    const { id, node, p, ln, nodes, setupLines, globalLines, phoneDesign, phoneLivePublication, boolExpr } = ctx
    const design = phoneDesign(node.id)
    const readings = design?.live.length
      ? shownPhoneLiveReadings(design.live, displayInputReadings(node, ctx, phoneLiveInputs(design.document)).map((reading) => {
        // A number wired into a switch is on from FLOAT_TO_BOOL_THRESHOLD, as in the preview.
        const item = design.live.find((entry) => entry?.widgetId === reading.widgetId)
        return item?.dataType === 'bool' && item.field === null
          ? { ...reading, expression: boolExpr(node.id, displayWidgetPortId(item.widgetId, 'value')) } : reading
      })) : []
    const firmware = webRemoteFirmware(id, p, boardNetworkIdentity(networkBoardIn(nodes)).hostname,
      { design, fed: new Set(readings.map(({ widgetId }) => widgetId)) })
    if (design) phoneLivePublication.push(...webRemoteLivePublicationCpp(id, design.live, readings))
    globalLines.push(firmware.include, firmware.globals)
    setupLines.push(...firmware.setup)
    firmware.loop.forEach(ln)
  },
  MotionInput({ p, ln, v, pinSetupLines }) {
    // The part's `motionSensor` block says which level means movement (an
    // HC-SR501's OUT idles low and goes high — the opposite sense to a Button,
    // which reads a pulled-up contact). Plain INPUT: the module drives the
    // line both ways, so a pull-up would only fight it.
    const level = motionActiveLevel(p.partId)
    if (level === null) return
    const mode = inputPinModeCpp(p.pin, 5, false)
    if (mode) pinSetupLines.add(`  ${mode}`)
    ln(`  bool ${v('motion')} = ${digitalReadCpp(p.pin, 5)} == ${level === 'high' ? 'HIGH' : 'LOW'};`)
  },
  LightInput({ id, p, ln, v }) {
    for (const line of lightSensorLoopCpp(p, id, v)) ln(line)
  },
  EnvironmentInput({ id, p, ln, v }) {
    for (const line of environmentSensorLoopCpp(p, id, v)) ln(line)
  },
  TemperatureInput({ id, p, ln, v }) {
    for (const line of temperatureSensorLoopCpp(p, id, v)) ln(line)
  },
  MotionVectorInput({ id, p, ln, v }) {
    for (const line of motionVectorLoopCpp(p, id, v)) ln(line)
  },
  // A per-pad or per-key output, and Digit, are computed only when read.
  TouchPadInput({ node, id, p, ln, v, edges }) {
    for (const line of touchPadLoopCpp(p, id, v, touchPadPadsRead(wiredPorts(node.id, edges)))) ln(line)
  },
  KeypadInput({ node, id, p, ln, v, pinSetupLines, edges }) {
    const ports = wiredPorts(node.id, edges)
    for (const line of keypadSetupCpp(p)) pinSetupLines.add(line)
    for (const line of keypadLoopCpp(p, id, v, keypadKeysRead(p.partId, ports), ports.has('digit'))) ln(line)
  },
  JoystickInput({ p, ln, v, pinSetupLines }) {
    for (const line of joystickSetupCpp(p)) pinSetupLines.add(line)
    for (const line of joystickLoopCpp(p, v)) ln(line)
  },
  DistanceInput({ id, p, ln, v, pinSetupLines }) {
    // Trig is driven and Echo read; setup holds Trig low so a reset never fires a stray pulse.
    // An I2C sensor does not start Wire here: the sketch does that once. A wired
    // shutdown pin is held low until this sensor's own boot releases it.
    if (distanceSensorTransport(p.partId) === 'pulse') {
      pinSetupLines.add(`  pinMode(${sanitizePin(p.trigPin, 27)}, OUTPUT); digitalWrite(${sanitizePin(p.trigPin, 27)}, LOW);`)
      pinSetupLines.add(`  pinMode(${sanitizePin(p.echoPin, 26)}, INPUT);`)
    } else {
      for (const line of distanceSensorXshutSetupCpp(p)) pinSetupLines.add(line)
    }
    for (const line of distanceSensorLoopCpp(p, id, v)) ln(line)
  },
  PowerMonitorInput({ p, ln, v }) {
    for (const line of powerMonitorLoopCpp(p, v)) ln(line)
  },
  PresenceInput({ ln, v }) {
    for (const line of presenceSensorLoopCpp(v)) ln(line)
  },
  // `_dmxLive_` is the Live output: true from a packet until the source goes
  // quiet (1 s on the wire; 2 s on the network, the helper's window).
  DMXInput({ id, p, ln, v, nodes, setupLines, globalLines }) {
    const inputMode = String(p.inputMode ?? 'Art-Net')
    const universe = dmxListenUniverse(p)
    globalLines.push(`uint8_t _dmxData_${id}[512] = {0};`)
    globalLines.push(`bool _dmxLive_${id} = false;`)
    globalLines.push(`uint32_t _dmxLastPacketMs_${id} = 0;`)

    // DMX512 reads the transceiver on the bench, on its RO and DE/RE GPIOs and
    // the UART the allocator gave it (dmxReceiverCpp.ts). With none on the bench there is nothing to
    // read, so the node rests at no data (the validator refuses the build).
    const transceiver = inputMode === 'DMX512' ? dmxTransceiverIn(nodes) : null
    if (inputMode === 'DMX512' && !transceiver) {
      ln(`  // DMX512: no DMX transceiver on the bench, so there is no line to read.`)
    } else if (inputMode === 'DMX512') {
      const wiring = transceiver!.data.properties as Record<string, unknown>
      const rxPin = sanitizePin(wiring.dmxRxPin, 16)
      const enPin = sanitizePin(wiring.dmxEnablePin, 21)
      globalLines.push(`#if defined(ESP32)`)
      globalLines.push(...uartPortDeclarationCpp(firmwareUartPorts(nodes, 'dmx'),
        (port) => `static const int _dmxPort_${id} = ${port};  // the UART the allocator gave DMX512`))
      globalLines.push(`static uint32_t _dmxPacketSeen_${id} = 0;`)
      globalLines.push(`#endif`)
      setupLines.push(`#if defined(ESP32)`)
      setupLines.push(`  _dmxBegin(_dmxPort_${id}, ${rxPin}, ${enPin});`)
      setupLines.push(`#endif`)
      ln(`#if defined(ESP32)`)
      ln(`  if (_dmxTake(_dmxData_${id}, &_dmxPacketSeen_${id})) {`)
      ln(`    _dmxLastPacketMs_${id} = millis();`)
      ln(`    _dmxLive_${id} = true;`)
      ln(`  } else if (_dmxLastPacketMs_${id} && millis() - _dmxLastPacketMs_${id} > 1000u) {`)
      ln(`    _dmxLive_${id} = false;`)
      ln(`  }`)
      ln(`#else`)
      ln(`  _dmxLive_${id} = false;`)
      ln(`#endif`)
    } else if (inputMode === 'sACN') {
      // E1.31 data packets: ACN root (vector 4), framing (vector 2) with the
      // universe at 113, DMP property count at 123 (start code included),
      // start code 125, channels from 126. Joins the universe's multicast
      // group on ESP32, where senders usually multicast; a unicast sender
      // reaches the plain socket either way.
      const port = dmxListenPort(p)
      const group = sacnMulticastGroup(universe)
      globalLines.push(`#if FLS_NET_SUPPORTED`)
      globalLines.push(`WiFiUDP _sacnUdp_${id};`)
      globalLines.push(`#endif`)
      setupLines.push(`#if FLS_NET_SUPPORTED && defined(ESP32)`)
      setupLines.push(`  _sacnUdp_${id}.beginMulticast(IPAddress(${group.join(', ')}), ${port});`)
      setupLines.push(`#elif FLS_NET_SUPPORTED`)
      setupLines.push(`  _sacnUdp_${id}.begin(${port});`)
      setupLines.push(`#endif`)
      ln(`  _netEnsureConnected();`)
      ln(`#if FLS_NET_SUPPORTED`)
      ln(`  if (_netConnected()) {`)
      ln(`    int _sacnPkt_${id} = _sacnUdp_${id}.parsePacket();`)
      ln(`    while (_sacnPkt_${id} > 0) {`)
      ln(`      uint8_t _sacnBuf_${id}[640] = {0};`)
      ln(`      int _sacnLen_${id} = _sacnUdp_${id}.read(_sacnBuf_${id}, sizeof(_sacnBuf_${id}));`)
      ln(`      while (_sacnUdp_${id}.available() > 0) (void)_sacnUdp_${id}.read();  // an unread tail would block every later packet (ESP32 core)`)
      ln(`      if (_sacnLen_${id} >= 126 && memcmp(_sacnBuf_${id} + 4, "ASC-E1.17\\0\\0\\0", 12) == 0`)
      ln(`          && _sacnBuf_${id}[21] == 4 && _sacnBuf_${id}[43] == 2 && _sacnBuf_${id}[125] == 0) {`)
      ln(`        uint16_t _sacnUni_${id} = ((uint16_t)_sacnBuf_${id}[113] << 8) | (uint16_t)_sacnBuf_${id}[114];`)
      ln(`        int _sacnCount_${id} = (int)(((uint16_t)_sacnBuf_${id}[123] << 8) | (uint16_t)_sacnBuf_${id}[124]) - 1;`)
      ln(`        if (_sacnUni_${id} == ${universe} && _sacnCount_${id} >= 0) {`)
      ln(`          uint16_t _sacnSlots_${id} = min<uint16_t>((uint16_t)_sacnCount_${id}, 512u);`)
      ln(`          if (126 + (int)_sacnSlots_${id} <= _sacnLen_${id}) {`)
      ln(`            memset(_dmxData_${id}, 0, 512);`)
      ln(`            memcpy(_dmxData_${id}, _sacnBuf_${id} + 126, _sacnSlots_${id});`)
      ln(`            _dmxLastPacketMs_${id} = millis();`)
      ln(`            _dmxLive_${id} = true;`)
      ln(`          }`)
      ln(`        }`)
      ln(`      }`)
      ln(`      _sacnPkt_${id} = _sacnUdp_${id}.parsePacket();`)
      ln(`    }`)
      ln(`  }`)
      ln(`  if (_dmxLastPacketMs_${id} && millis() - _dmxLastPacketMs_${id} > 2000u) _dmxLive_${id} = false;`)
      ln(`#else`)
      ln(`  _dmxLive_${id} = false;`)
      ln(`#endif`)
    } else {
      const port = dmxListenPort(p)
      globalLines.push(`#if FLS_NET_SUPPORTED`)
      globalLines.push(`WiFiUDP _artnetUdp_${id};`)
      globalLines.push(`#endif`)
      const reply = artPollReplyCpp(nodes)
      if (!globalLines.includes(reply)) globalLines.push(reply)
      setupLines.push(`#if FLS_NET_SUPPORTED`)
      setupLines.push(`  _artnetUdp_${id}.begin(${port});`)
      setupLines.push(`#endif`)
      ln(`  _netEnsureConnected();`)
      ln(`#if FLS_NET_SUPPORTED`)
      ln(`  if (_netConnected()) {`)
      ln(`    int _artPkt_${id} = _artnetUdp_${id}.parsePacket();`)
      ln(`    while (_artPkt_${id} > 0) {`)
      ln(`      uint8_t _artBuf_${id}[530] = {0};`)
      ln(`      int _artLen_${id} = _artnetUdp_${id}.read(_artBuf_${id}, sizeof(_artBuf_${id}));`)
      ln(`      while (_artnetUdp_${id}.available() > 0) (void)_artnetUdp_${id}.read();  // an unread tail would block every later packet (ESP32 core)`)
      ln(`      if (_artLen_${id} >= 14 && memcmp(_artBuf_${id}, "Art-Net\\0", 8) == 0) {`)
      ln(`        uint16_t _artOp_${id} = (uint16_t)_artBuf_${id}[8] | ((uint16_t)_artBuf_${id}[9] << 8);`)
      ln(`        uint16_t _artUni_${id} = (uint16_t)_artBuf_${id}[14] | ((uint16_t)_artBuf_${id}[15] << 8);`)
      ln(`        uint16_t _artCount_${id} = ((uint16_t)_artBuf_${id}[16] << 8) | (uint16_t)_artBuf_${id}[17];`)
      ln(`        // ArtPoll: answer, unless a targeted poll names a range without this universe.`)
      ln(`        bool _artAsked_${id} = !(_artBuf_${id}[12] & 0x20) || (_artLen_${id} >= 18`)
      ln(`            && ${universe} <= (((uint16_t)_artBuf_${id}[14] << 8) | _artBuf_${id}[15])`)
      ln(`            && ${universe} >= (((uint16_t)_artBuf_${id}[16] << 8) | _artBuf_${id}[17]));`)
      ln(`        if (_artOp_${id} == 0x2000u && _artAsked_${id}) {`)
      ln(`          _artPollReply(_artnetUdp_${id}, _artnetUdp_${id}.remoteIP(), ${universe}, ${artPollBindIndex(nodes, id)}, _dmxLive_${id});`)
      ln(`        } else if (_artOp_${id} == 0x5000u && _artLen_${id} >= 18 && _artUni_${id} == ${universe}) {`)
      ln(`          uint16_t _artSlots_${id} = min<uint16_t>(_artCount_${id}, 512u);`)
      ln(`          if (18 + (int)_artSlots_${id} <= _artLen_${id}) {`)
      ln(`            memset(_dmxData_${id}, 0, 512);`)
      ln(`            memcpy(_dmxData_${id}, _artBuf_${id} + 18, _artSlots_${id});`)
      ln(`            _dmxLastPacketMs_${id} = millis();`)
      ln(`            _dmxLive_${id} = true;`)
      ln(`          }`)
      ln(`        }`)
      ln(`      }`)
      ln(`      _artPkt_${id} = _artnetUdp_${id}.parsePacket();`)
      ln(`    }`)
      ln(`  }`)
      ln(`  if (_dmxLastPacketMs_${id} && millis() - _dmxLastPacketMs_${id} > 2000u) _dmxLive_${id} = false;`)
      ln(`#else`)
      ln(`  _dmxLive_${id} = false;`)
      ln(`#endif`)
    }
    ln(`  bool ${v('live')} = _dmxLive_${id};`)
  },
  RTCInput({ id, p, ln, v, nodes }) {
    rtcInputLoopCpp(id, p, v, rtcModuleDevice(nodes)).forEach(ln)
  },
  // Web MIDI has no embedded-hardware equivalent — preview-only, so
  // firmware just sees the idle default.
  // DDP frames into this node's own buffer, which persists between loops, so
  // a frame that arrives as several packets (offset, length) assembles in
  // place and the last complete picture holds until the next one. With
  // several output shapes the first pass drains the socket, so the passes
  // share the one global buffer rather than each keeping its own.
  // Live holds for 2 s after a packet, the helper's window, so a graph can fall
  // back to its own pattern when the stream stops.
  DdpInput({ id, p, ln, v, ownBuf, intProp, setupLines, globalLines, nativeMultiRender }) {
    const ob = ownBuf({ persists: !nativeMultiRender })
    const port = intProp(p.udpPort, 4048, 1, 65535)
    globalLines.push(`uint32_t _ddpLastMs_${id} = 0;`)
    globalLines.push(`#if FLS_NET_SUPPORTED`)
    globalLines.push(`WiFiUDP _ddpUdp_${id};`)
    globalLines.push(`#endif`)
    setupLines.push(`#if FLS_NET_SUPPORTED`)
    setupLines.push(`  _ddpUdp_${id}.begin(${port});`)
    setupLines.push(`#endif`)
    ln(`  _netEnsureConnected();`)
    ln(`#if FLS_NET_SUPPORTED`)
    ln(`  if (_netConnected()) {`)
    ln(`    int _ddpPkt_${id} = _ddpUdp_${id}.parsePacket();`)
    ln(`    while (_ddpPkt_${id} > 0) {`)
    ln(`      uint8_t _ddpBuf_${id}[1500];`)
    ln(`      int _ddpLen_${id} = _ddpUdp_${id}.read(_ddpBuf_${id}, sizeof(_ddpBuf_${id}));`)
    ln(`      if (_ddpLen_${id} >= 10 && (_ddpBuf_${id}[0] & 0xC0) == 0x40) {`)
    ln(`        int _ddpHdr_${id} = (_ddpBuf_${id}[0] & 0x10) ? 14 : 10;`)
    ln(`        uint32_t _ddpOff_${id} = ((uint32_t)_ddpBuf_${id}[4] << 24) | ((uint32_t)_ddpBuf_${id}[5] << 16) | ((uint32_t)_ddpBuf_${id}[6] << 8) | (uint32_t)_ddpBuf_${id}[7];`)
    ln(`        int _ddpN_${id} = ((int)_ddpBuf_${id}[8] << 8) | (int)_ddpBuf_${id}[9];`)
    ln(`        if (_ddpHdr_${id} + _ddpN_${id} <= _ddpLen_${id} && _ddpOff_${id} < (uint32_t)NUM_LEDS * 3u) {`)
    ln(`          uint32_t _ddpEnd_${id} = min<uint32_t>(_ddpOff_${id} + (uint32_t)_ddpN_${id}, (uint32_t)NUM_LEDS * 3u);`)
    ln(`          memcpy(((uint8_t*)${ob}) + _ddpOff_${id}, _ddpBuf_${id} + _ddpHdr_${id}, _ddpEnd_${id} - _ddpOff_${id});`)
    ln(`          _ddpLastMs_${id} = millis();`)
    ln(`        }`)
    ln(`      }`)
    ln(`      _ddpPkt_${id} = _ddpUdp_${id}.parsePacket();`)
    ln(`    }`)
    ln(`  }`)
    ln(`#else`)
    ln(`  (void)${ob};`)
    ln(`#endif`)
    ln(`  bool ${v('live')} = _ddpLastMs_${id} != 0 && millis() - _ddpLastMs_${id} <= 2000u;`)
  },
  // One receiver for every node on the board: the shared entries are the same
  // text from each, so only the first adds them.
  EspNowInput({ node, id, p, ln, nodes, edges, setupLines, globalLines }) {
    const firmware = espNowInputEmission(id, p, nodes, wiredPorts(node.id, edges))
    for (const block of [...firmware.includes, ...firmware.helpers]) if (!globalLines.includes(block)) globalLines.push(block)
    for (const block of firmware.setup) if (!setupLines.includes(block)) setupLines.push(block)
    firmware.loop.forEach(ln)
  },
  // The MQTT light. The shared network is emitted once by generateCpp, since
  // this node is one of its users; with no broker set on this machine there
  // is no client and the outputs are the node's start values.
  // Its Controls wire is not in this sketch's graph: it carries the pattern
  // chosen for a show, and this sketch plays none (generateCpp drops it).
  HomeAssistantInput({ node, id, p, ln, nodes, edges, globalLines }) {
    const firmware = homeAssistantFirmware(id, p, nodes, wiredPorts(node.id, edges))
    for (const block of [firmware.include, firmware.globals]) if (block && !globalLines.includes(block)) globalLines.push(block)
    firmware.loop.forEach(ln)
  },
  // Web MIDI never deploys: the outputs rest at their idle defaults. A DIN
  // node reads the bench's MIDI interface through the one reader every DIN
  // node on the board shares (peripherals/midiDinCpp.ts), which keeps this
  // node's note velocity and CC value; with no interface it rests idle too.
  MidiInput({ id, p, ln, v, intProp, nodes, midiDinReaders }) {
    if (!midiUsesUart(p)) {
      ln(`  float ${v('note')} = 0.0f; bool ${v('gate')} = false; float ${v('cc')} = 0.0f;  // Web MIDI is preview-only`)
      return
    }
    if (!midiInterfaceIn(nodes)) {
      ln(`  float ${v('note')} = 0.0f; bool ${v('gate')} = false; float ${v('cc')} = 0.0f;  // DIN MIDI: no MIDI interface on the bench`)
      return
    }
    midiDinReaders.push({
      id,
      note: intProp(p.note, 60, 0, 127),
      cc: intProp(p.cc, 1, 0, 127),
      channel: midiChannel(p.channel),
    })
    ln(`  float ${v('note')} = _midiVel_${id}; bool ${v('gate')} = _midiVel_${id} > 0.0f; float ${v('cc')} = _midiCc_${id};`)
  },
}
