// AudioWorkletGlobalScope module: runs on the audio render thread, loaded by
// `hopTap.ts` through `?worker&url`. It cannot reach the DOM libs the app
// typechecks against, so the few worklet globals it uses are declared here.
import { HOP_PLANES, HOP_SIZE, HopAssembler } from './hopAssembler'

declare class AudioWorkletProcessor {
  readonly port: MessagePort
  constructor()
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void
declare const currentFrame: number

class HopCaptureProcessor extends AudioWorkletProcessor {
  private mono = new Float32Array(128)
  private right = new Float32Array(128)
  private readonly assembler = new HopAssembler(HOP_PLANES, HOP_SIZE, (hop, consumed) => {
    // Frame, on the audio clock, of the hop's last sample.
    this.port.postMessage({ hop, endFrame: this.quantumFrame + consumed }, [hop.buffer])
  })
  private quantumFrame = 0

  process(inputs: Float32Array[][]): boolean {
    const channels = inputs[0]
    const left = channels?.[0]
    if (!left) return true
    const length = left.length
    if (this.mono.length < length) {
      this.mono = new Float32Array(length)
      this.right = new Float32Array(length)
    }
    const right = channels.length > 1 ? channels[1] : null
    for (let i = 0; i < length; i++) {
      this.mono[i] = right ? (left[i] + right[i]) * 0.5 : left[i]
      this.right[i] = right ? right[i] : 0
    }
    this.quantumFrame = currentFrame
    this.assembler.push([this.mono, left, this.right], length)
    return true
  }
}

registerProcessor('hop-capture', HopCaptureProcessor)
