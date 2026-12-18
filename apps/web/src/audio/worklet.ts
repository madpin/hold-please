// AudioWorklet entry: binds the stereo processor to the worklet globals and port.
import {
  Processor,
  type ProcessorMessage,
  type ProcessorOptions,
} from "./processor";

declare const sampleRate: number, currentFrame: number, currentTime: number;
declare class AudioWorkletProcessor {
  port: MessagePort;
}
declare function registerProcessor(
  name: string,
  ctor: typeof HoldPleaseProcessor,
): void;
class HoldPleaseProcessor extends AudioWorkletProcessor {
  core: Processor;
  constructor(options: { processorOptions: ProcessorOptions }) {
    super();
    this.core = new Processor(sampleRate, options.processorOptions, (m) =>
      this.port.postMessage(m),
    );
    this.port.onmessage = ({ data }: MessageEvent<ProcessorMessage>) =>
      this.core.handle(data);
  }
  process(_: unknown, outputs: Float32Array[][]) {
    const [left, right] = outputs[0];
    this.core.process(left, right, currentFrame, currentTime);
    return true;
  }
}
registerProcessor("HoldPleaseProcessor", HoldPleaseProcessor);
