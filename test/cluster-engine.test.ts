// @vitest-environment node
// The grouping worker as the window drives it.

import { describe, expect, it } from "vitest";
import { UNPACED, clusterFaces, type FaceRef } from "../src/cluster";
import { workerClusterer } from "../src/cluster-engine";
import type { ClusterReply, ClusterRequest } from "../src/cluster-protocol";
import { look } from "./support/embeddings";

let n = 0;
const face = (person: number, variant = 0): FaceRef => ({ photoId: `photo${n++}`, index: 0, embedding: look(person, 0.1, variant) });

class FakeWorker {
  onmessage: ((e: MessageEvent<ClusterReply>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  terminated = false;
  requests: ClusterRequest[] = [];
  constructor(private readonly behave: (req: ClusterRequest, w: FakeWorker) => void) {}
  postMessage(req: ClusterRequest): void {
    this.requests.push(req);
    this.behave(req, this);
  }
  reply(data: ClusterReply): void {
    queueMicrotask(() => this.onmessage?.({ data } as MessageEvent<ClusterReply>));
  }
  terminate(): void {
    this.terminated = true;
  }
}

/** What the worker does: the same grouping, answered as an assignment per face. */
const groups: (req: ClusterRequest, w: FakeWorker) => void = (req, w) => {
  const count = req.embeddings.length / req.size;
  const faces: FaceRef[] = Array.from({ length: count }, (_, i) => ({ photoId: "", index: i, embedding: req.embeddings.subarray(i * req.size, (i + 1) * req.size) }));
  void clusterFaces(faces, req.threshold, UNPACED).then((made) => {
    const assignment = new Int32Array(count);
    made.forEach((g, k) => g.faces.forEach((f) => (assignment[f.index] = k)));
    w.reply({ id: req.id, assignment, groups: made.length });
  });
};

const sizes = (g: { faces: unknown[] }[]) => g.map((x) => x.faces.length).sort((a, b) => b - a);

describe("the grouping worker", () => {
  const faces = [face(0), face(1), face(0, 1), face(2), face(1, 2), face(0, 3)];

  it("gives the groups the window would have made, with the window's own faces in them", async () => {
    const workers: FakeWorker[] = [];
    const cluster = workerClusterer({ open: () => (workers.push(new FakeWorker(groups)), workers[workers.length - 1] as unknown as Worker) });
    const made = await cluster(faces, 0.363);
    expect(sizes(made)).toEqual(sizes(await clusterFaces(faces, 0.363, UNPACED)));
    for (const g of made) for (const f of g.faces) expect(faces).toContain(f);
    expect(workers).toHaveLength(1);
    expect(workers[0].terminated).toBe(true);
    expect(workers[0].requests[0].embeddings).toHaveLength(6 * 128);
  });

  it("starts nothing for no faces", async () => {
    let started = 0;
    const cluster = workerClusterer({ open: () => (started++, new FakeWorker(groups) as unknown as Worker) });
    expect(await cluster([], 0.363)).toEqual([]);
    expect(started).toBe(0);
  });

  it("groups on the window's thread, in turns, when the worker fails", async () => {
    const fails = (req: ClusterRequest, w: FakeWorker) => w.reply({ id: req.id, error: "no worker" });
    const cluster = workerClusterer({ open: () => new FakeWorker(fails) as unknown as Worker, pacing: UNPACED });
    expect(sizes(await cluster(faces, 0.363))).toEqual(sizes(await clusterFaces(faces, 0.363, UNPACED)));
  });

  it("groups on the window's thread when no worker can be made", async () => {
    const cluster = workerClusterer({
      open: () => {
        throw new Error("blocked");
      },
      pacing: UNPACED,
    });
    expect((await cluster(faces, 0.363)).length).toBe(3);
  });

  it("ends a grouping under way on dispose, and gives no answer", async () => {
    const silent = () => undefined;
    const workers: FakeWorker[] = [];
    const cluster = workerClusterer({ open: () => (workers.push(new FakeWorker(silent)), workers[0] as unknown as Worker) });
    const job = cluster(faces, 0.363);
    const stopped = expect(job).rejects.toThrow(/stopped/);
    cluster.dispose();
    await stopped;
    expect(workers[0].terminated).toBe(true);
  });
});
