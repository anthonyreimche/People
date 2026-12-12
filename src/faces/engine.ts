// People, a Safelight extension (GPL-3.0-or-later).
// Reading a photo's faces with the models in their worker.
//
// The worker starts when a scan is asked for, is handed the models (which the
// window lets go of) and ends after a minute without work, so their memory is
// held only while photos are being read. A worker that doesn't start, or a
// photo that doesn't finish, in its time is ended; a worker that won't start
// with several threads is replaced by one with a single thread.

import { api } from "../rt";
import FaceWorker from "./face-worker?worker&inline";
import type { ScanSettings, ScannedFace } from "./pipeline";
import type { WorkerReply, WorkerRequest } from "./worker-protocol";

/** A frame in linear light, RGBA floats, as Safelight draws it. */
export interface Frame {
  data: Float32Array;
  width: number;
  height: number;
}

export interface FaceScan {
  width: number;
  height: number;
  faces: ScannedFace[];
}

export interface FaceEngine {
  scan(frame: Frame, settings: ScanSettings): Promise<FaceScan>;
  dispose(): void;
}

/** Threads for the models: a few, leaving a core for the window, where the
 *  page may share memory between them. */
export function modelThreads(): number {
  if (typeof crossOriginIsolated === "undefined" || !crossOriginIsolated) return 1;
  return Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
}

export interface EngineTimes {
  /** How long the runtime may take to start. */
  initMs: number;
  /** How long one photo may take. */
  runMs: number;
  /** How long the worker is kept without work. */
  idleMs: number;
}

export const ENGINE_TIMES: EngineTimes = { initMs: 60_000, runMs: 120_000, idleMs: 60_000 };

export interface WorkerEngineOptions {
  /** Reads the models' bytes, each time a worker starts. */
  loadModels: () => Promise<{ detector: ArrayBuffer; recognizer: ArrayBuffer }>;
  threads?: number;
  open?: () => Worker;
  times?: EngineTimes;
}

const failure = (message: string, values?: Readonly<Record<string, string>>) => new Error(api.i18n.t(message, values));

export class WorkerEngine implements FaceEngine {
  private worker: Worker | null = null;
  private starting: Promise<Worker> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private idle: ReturnType<typeof setTimeout> | null = null;
  private next = 1;
  private pending: ((e: Error) => void) | null = null;
  private readonly open: () => Worker;
  private readonly times: EngineTimes;

  constructor(private readonly options: WorkerEngineOptions) {
    this.open = options.open ?? (() => new FaceWorker({ name: "People face models" }));
    this.times = options.times ?? ENGINE_TIMES;
  }

  /** A worker with the models loaded, `threads` threads, or the reason it
   *  couldn't start; a failed one is ended. */
  private async startWith(threads: number): Promise<Worker> {
    const models = await this.options.loadModels();
    const worker = this.open();
    // The runtime ships in dist/ort (scripts/copy-runtime.mjs); its binary
    // and threaded glue are found beside its module.
    const ortUrl = api.assetUrl("dist/ort/ort.wasm.min.mjs");
    const request: WorkerRequest = {
      kind: "init",
      ortUrl,
      wasmBase: new URL(".", ortUrl).href,
      threads,
      initTimeoutMs: this.times.initMs,
      detector: models.detector,
      recognizer: models.recognizer,
    };
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(failure("The face models took too long to load.")), this.times.initMs + 5_000);
        worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
          clearTimeout(timer);
          if (data.kind === "ready") resolve();
          else reject(failure("The face models wouldn't load: {reason}", { reason: data.kind === "error" ? data.message : api.i18n.t("no answer") }));
        };
        worker.onerror = (e) => {
          clearTimeout(timer);
          reject(failure("The face models' worker stopped: {reason}", { reason: e.message || api.i18n.t("unknown error") }));
        };
        worker.postMessage(request, [models.detector, models.recognizer]);
      });
      return worker;
    } catch (e) {
      worker.terminate();
      throw e;
    }
  }

  private ready(): Promise<Worker> {
    if (this.worker) return Promise.resolve(this.worker);
    const threads = this.options.threads ?? modelThreads();
    this.starting ??= this.startWith(threads)
      .catch((e: unknown) => (threads > 1 ? this.startWith(1) : Promise.reject(e)))
      .then((w) => (this.worker = w))
      .finally(() => (this.starting = null));
    return this.starting;
  }

  private run(worker: Worker, frame: Frame, settings: ScanSettings): Promise<FaceScan> {
    const id = this.next++;
    return new Promise<FaceScan>((resolve, reject) => {
      this.pending = reject;
      const timer = setTimeout(() => {
        this.stop();
        reject(failure("Reading the photo's faces took too long and was stopped."));
      }, this.times.runMs);
      worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
        if (data.kind === "ready" || data.id !== id) return;
        clearTimeout(timer);
        this.pending = null;
        if (data.kind === "faces") resolve({ width: data.width, height: data.height, faces: data.faces });
        else reject(failure("The faces couldn't be read: {reason}", { reason: data.message }));
      };
      worker.onerror = (e) => {
        clearTimeout(timer);
        this.stop();
        reject(failure("The face models' worker stopped: {reason}", { reason: e.message || api.i18n.t("unknown error") }));
      };
      const request: WorkerRequest = { kind: "scan", id, frame: frame.data, width: frame.width, height: frame.height, settings };
      worker.postMessage(request, [frame.data.buffer]);
    });
  }

  scan(frame: Frame, settings: ScanSettings): Promise<FaceScan> {
    const job = this.queue.then(async () => {
      if (this.idle) clearTimeout(this.idle);
      try {
        return await this.run(await this.ready(), frame, settings);
      } finally {
        this.idle = setTimeout(() => this.stop(), this.times.idleMs);
      }
    });
    this.queue = job.catch(() => undefined);
    return job;
  }

  private stop(): void {
    this.worker?.terminate();
    this.worker = null;
  }

  dispose(): void {
    if (this.idle) clearTimeout(this.idle);
    this.stop();
    this.pending?.(failure("The face models were stopped."));
    this.pending = null;
  }
}
