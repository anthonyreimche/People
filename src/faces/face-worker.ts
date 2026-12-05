// People, a Safelight extension (GPL-3.0-or-later).
// The face models' worker: ONNX Runtime Web (MIT) on WebAssembly, loaded from
// the copy this extension ships in dist/ort, so a photo is read off the
// window's thread and on any computer, GPU or not. Built inline into the
// bundle, so it starts wherever the extension does. A runtime that fails to
// start can't be started again in the same worker, so a failed init is final:
// the window ends this worker and starts another (engine.ts).

import type * as Ort from "onnxruntime-web";
import { EMBEDDING_SIZE, ALIGNED_SIZE, linearToSrgb8 } from "./geometry";
import { scanPixels, type RunDetector, type RunRecognizer } from "./pipeline";
import type { WorkerReply, WorkerRequest } from "./worker-protocol";

let ort: typeof Ort | null = null;
let detector: Ort.InferenceSession | null = null;
let recognizer: Ort.InferenceSession | null = null;

const reply = (message: WorkerReply, transfer: Transferable[] = []) => postMessage(message, { transfer });
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function open(request: Extract<WorkerRequest, { kind: "init" }>): Promise<void> {
  ort = (await import(/* @vite-ignore */ request.ortUrl)) as typeof Ort;
  ort.env.wasm.wasmPaths = request.wasmBase;
  ort.env.wasm.proxy = false;
  ort.env.wasm.numThreads = request.threads;
  ort.env.wasm.initTimeout = request.initTimeoutMs;
  const options = { executionProviders: ["wasm"], logSeverityLevel: 3 } as const;
  detector = await ort.InferenceSession.create(new Uint8Array(request.detector), options);
  recognizer = await ort.InferenceSession.create(new Uint8Array(request.recognizer), options);
}

async function scan(request: Extract<WorkerRequest, { kind: "scan" }>): Promise<void> {
  const runtime = ort;
  const find = detector;
  const describe = recognizer;
  if (!runtime || !find || !describe) throw new Error("the face models aren't loaded");
  const detect: RunDetector = async ({ data, width, height }) => {
    const out = await find.run({ [find.inputNames[0]]: new runtime.Tensor("float32", data, [1, 3, height, width]) });
    const named: Record<string, Float32Array> = {};
    for (const name of find.outputNames) named[name] = out[name].data as Float32Array;
    return named;
  };
  const recognize: RunRecognizer = async (aligned) => {
    const out = await describe.run({ [describe.inputNames[0]]: new runtime.Tensor("float32", aligned, [1, 3, ALIGNED_SIZE, ALIGNED_SIZE]) });
    const vector = out[describe.outputNames[0]].data as Float32Array;
    if (vector.length !== EMBEDDING_SIZE) throw new Error(`the face model gave ${vector.length} numbers, not ${EMBEDDING_SIZE}`);
    return vector;
  };
  const pixels = { data: linearToSrgb8(request.frame, request.width, request.height), width: request.width, height: request.height };
  const faces = await scanPixels(detect, recognize, pixels, request.settings);
  const buffers: Transferable[] = faces.flatMap((f) => [f.embedding.buffer, f.crop.buffer]);
  reply({ kind: "faces", id: request.id, width: request.width, height: request.height, faces }, buffers);
}

onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  if (request.kind === "init") {
    open(request).then(
      () => reply({ kind: "ready" }),
      (e) => reply({ kind: "error", message: reason(e) }),
    );
  } else {
    scan(request).catch((e) => reply({ kind: "error", id: request.id, message: reason(e) }));
  }
};
