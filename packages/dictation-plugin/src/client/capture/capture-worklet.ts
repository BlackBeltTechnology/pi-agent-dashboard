/** Audio thread: batches microphone samples and hands them to the page. See change: add-dictation-plugin. */
declare const registerProcessor: (name: string, ctor: new () => unknown) => void;
declare const AudioWorkletProcessor: new () => { readonly port: MessagePort };

const BATCH = 2048;

registerProcessor(
  "dictation-capture",
  class extends AudioWorkletProcessor {
    private batch = new Float32Array(BATCH);
    private used = 0;

    process(inputs: Float32Array[][]): boolean {
      const channel = inputs[0]?.[0];
      if (channel) {
        for (const sample of channel) {
          this.batch[this.used++] = sample;
          if (this.used < BATCH) continue;
          this.port.postMessage(this.batch, [this.batch.buffer]);
          this.batch = new Float32Array(BATCH);
          this.used = 0;
        }
      }
      return true;
    }
  },
);

export {};
