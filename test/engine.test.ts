// @vitest-environment node
// The face models' worker as the window drives it: started on demand with the
// models handed over, replaced by a single-thread one when several threads won't
// start, ended when it won't start or answer in time, and ended after a minute
// without work.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkerEngine, type EngineTimes, type Frame } from "../src/faces/engine";
import { SCAN_DEFAULTS } from "../src/faces/pipeline";
import type { WorkerReply, WorkerRequest } from "../src/faces/worker-protocol";
import { initRuntime } from "../src/rt";
import { fakeApi } from "./support/fake-api";

type Behaviour = (req: WorkerRequest, worker: FakeWorker) => void;

class FakeWorker {
  onmessage: ((e: MessageEvent<WorkerReply>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  terminated = false;
  readonly requests: WorkerRequest[] = [];
  constructor(private readonly behave: Behaviour) {}
  postMessage(req: WorkerRequest): void {
    this.requests.push(req);
    this.behave(req, this);
  }
  answer(reply: WorkerReply): void {
    queueMicrotask(() => this.onmessage?.({ data: reply } as MessageEvent<WorkerReply>));
  }
  terminate(): void {
    this.terminated = true;
  }
}

const TIMES: EngineTimes = { initMs: 1_000, runMs: 2_000, idleMs: 60_000 };
const frame = (): Frame => ({ data: new Float32Array(2 * 2 * 4), width: 2, height: 2 });

const works: Behaviour = (req, w) => {
  if (req.kind === "init") w.answer({ kind: "ready" });
  else w.answer({ kind: "faces", id: req.id, width: req.width, height: req.height, faces: [] });
};

function engine(behaviours: Behaviour[], threads = 4) {
  const workers: FakeWorker[] = [];
  const loads = vi.fn(async () => ({ detector: new ArrayBuffer(4), recognizer: new ArrayBuffer(8) }));
  const e = new WorkerEngine({
    loadModels: loads,
    threads,
    times: TIMES,
    open: () => {
      const w = new FakeWorker(behaviours[Math.min(workers.length, behaviours.length - 1)]);
      workers.push(w);
      return w as unknown as Worker;
    },
  });
  return { e, workers, loads };
}

afterEach(() => vi.useRealTimers());

beforeEach(() => initRuntime(fakeApi().api));

describe("the runtime's files", () => {
  it("are loaded from where Safelight serves the extension's own files", async () => {
    const { e, workers } = engine([works]);
    await e.scan(frame(), SCAN_DEFAULTS);
    const init = workers[0].requests[0];
    expect(init.kind === "init" && init.ortUrl).toBe("app://ext/dist/ort/ort.wasm.min.mjs");
    expect(init.kind === "init" && init.wasmBase).toBe("app://ext/dist/ort/");
  });
});

describe("the face models' worker", () => {
  it("starts on demand, hands both models over and reads the faces back", async () => {
    const { e, workers, loads } = engine([works]);
    expect(workers).toHaveLength(0);
    const result = await e.scan(frame(), SCAN_DEFAULTS);
    expect(result).toEqual({ width: 2, height: 2, faces: [] });
    const init = workers[0].requests[0];
    expect(init.kind === "init" && [init.detector.byteLength, init.recognizer.byteLength]).toEqual([4, 8]);
    expect(init.kind === "init" && init.threads).toBe(4);
    expect(loads).toHaveBeenCalledTimes(1);
    await e.scan(frame(), SCAN_DEFAULTS);
    expect(workers).toHaveLength(1);
  });

  it("sends the frame and the settings of the scan", async () => {
    const { e, workers } = engine([works]);
    await e.scan(frame(), { ...SCAN_DEFAULTS, minScore: 0.6 });
    const scan = workers[0].requests[1];
    expect(scan.kind === "scan" && [scan.width, scan.height, scan.settings.minScore]).toEqual([2, 2, 0.6]);
  });

  it("ends a worker whose threads won't start and starts a single-thread one in its place", async () => {
    const fails: Behaviour = (req, w) => req.kind === "init" && w.answer({ kind: "error", message: "aborted" });
    const { e, workers, loads } = engine([fails, works]);
    await e.scan(frame(), SCAN_DEFAULTS);
    expect(workers[0].terminated).toBe(true);
    const init = workers[1].requests[0];
    expect(init.kind === "init" && init.threads).toBe(1);
    expect(loads).toHaveBeenCalledTimes(2);
  });

  it("says why when even one thread won't start", async () => {
    const fails: Behaviour = (req, w) => req.kind === "init" && w.answer({ kind: "error", message: "no wasm" });
    const { e } = engine([fails], 1);
    await expect(e.scan(frame(), SCAN_DEFAULTS)).rejects.toThrow(/wouldn't load: no wasm/);
  });

  it("gives up, ending the worker, when the runtime won't start in time", async () => {
    vi.useFakeTimers();
    const silent: Behaviour = () => undefined;
    const { e, workers } = engine([silent], 1);
    const job = e.scan(frame(), SCAN_DEFAULTS);
    const failed = expect(job).rejects.toThrow(/took too long to load/);
    await vi.advanceTimersByTimeAsync(TIMES.initMs + 5_000);
    await failed;
    expect(workers[0].terminated).toBe(true);
  });

  it("stops a photo that doesn't finish in time, and the next one starts afresh", async () => {
    vi.useFakeTimers();
    const hangs: Behaviour = (req, w) => req.kind === "init" && w.answer({ kind: "ready" });
    const { e, workers } = engine([hangs, works], 1);
    const job = e.scan(frame(), SCAN_DEFAULTS);
    const failed = expect(job).rejects.toThrow(/took too long/);
    await vi.advanceTimersByTimeAsync(TIMES.runMs);
    await failed;
    expect(workers[0].terminated).toBe(true);
    await expect(e.scan(frame(), SCAN_DEFAULTS)).resolves.toMatchObject({ width: 2 });
    expect(workers).toHaveLength(2);
  });

  it("reports a photo the worker couldn't read, and keeps the worker for the next", async () => {
    const reads: Behaviour = (req, w) => {
      if (req.kind === "init") w.answer({ kind: "ready" });
      else w.answer({ kind: "error", id: req.id, message: "bad frame" });
    };
    const { e, workers } = engine([reads]);
    await expect(e.scan(frame(), SCAN_DEFAULTS)).rejects.toThrow(/couldn't be read: bad frame/);
    expect(workers[0].terminated).toBe(false);
  });

  it("ends the worker after a minute without work, letting go of the models", async () => {
    vi.useFakeTimers();
    const { e, workers } = engine([works]);
    await e.scan(frame(), SCAN_DEFAULTS);
    await vi.advanceTimersByTimeAsync(TIMES.idleMs - 1);
    expect(workers[0].terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(workers[0].terminated).toBe(true);
  });

  it("fails the photo being read when it is disposed, instead of leaving it to time out", async () => {
    const hangs: Behaviour = (req, w) => req.kind === "init" && w.answer({ kind: "ready" });
    const { e } = engine([hangs]);
    const job = e.scan(frame(), SCAN_DEFAULTS);
    const stopped = expect(job).rejects.toThrow(/were stopped/);
    await new Promise((resolve) => setTimeout(resolve, 0));
    e.dispose();
    await stopped;
  });

  it("is ended by dispose", async () => {
    const { e, workers } = engine([works]);
    await e.scan(frame(), SCAN_DEFAULTS);
    e.dispose();
    expect(workers[0].terminated).toBe(true);
  });
});
