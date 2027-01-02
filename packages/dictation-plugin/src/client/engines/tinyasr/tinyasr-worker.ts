/** Worker thread of the tinyasr engine. Makes no requests: the page passes every file in. See change: add-dictation-plugin (design D8). */
import type { FromWorker, ToWorker } from "./protocol.js";
import { type AsrModel, type AsrSession, loadModel } from "./wasm.js";

const scope = globalThis as unknown as { postMessage(message: FromWorker): void; onmessage: ((event: MessageEvent<ToWorker>) => void) | null };
const send = (message: FromWorker) => scope.postMessage(message);

const gunzip = async (data: ArrayBuffer): Promise<Uint8Array> =>
  new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());

let model: AsrModel | undefined;
let current: { id: number; session: AsrSession } | undefined;

function endSession(): void {
  const ended = current;
  current = undefined;
  ended?.session.free();
}

async function handle(message: ToWorker): Promise<void> {
  if (message.type === "load") {
    const [asr, vad] = await Promise.all([gunzip(message.model), gunzip(message.vad)]);
    model = await loadModel(message.wasm, asr, vad);
    return send({ type: "loaded" });
  }
  const { id } = message;
  if (message.type === "start") {
    endSession();
    if (!model) throw new Error("no model");
    current = { id, session: model.start(message.language, message.hints) };
    return send({ type: "started", id });
  }
  if (current?.id !== id) return;
  if (message.type === "audio") return send({ type: "heard", id, samples: message.frame.length, events: current.session.push(message.frame) });
  if (message.type === "finish") send({ type: "finished", id, events: current.session.finish() });
  endSession();
}

scope.onmessage = ({ data }) => {
  handle(data).catch((err) => {
    // After a WebAssembly trap nothing in here can be trusted, `free` included: report, and the page ends this worker.
    current = undefined;
    send({ type: "failed", ...("id" in data ? { id: data.id } : {}), message: String(err) });
  });
};
