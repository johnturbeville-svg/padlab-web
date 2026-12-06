// Globals of AudioWorkletGlobalScope (not in TypeScript's DOM lib).
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: { processorOptions?: unknown });
}
declare function registerProcessor(name: string, ctor: new (options?: any) => AudioWorkletProcessor): void; // eslint-disable-line @typescript-eslint/no-explicit-any
declare const sampleRate: number;
