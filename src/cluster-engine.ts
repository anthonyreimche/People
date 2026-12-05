// People, a Safelight extension (GPL-3.0-or-later).
// Asks the grouping worker for the groups by looks, each time a fresh worker
// that ends with its answer. A worker that can't start or fails falls back to
// grouping on the window's thread in turns, so the groups always come.

import { WINDOW_PACING, clusterFaces, groupOf, type FaceRef, type Group, type Pacing } from "./cluster";
import type { ClusterReply, ClusterRequest } from "./cluster-protocol";
import ClusterWorker from "./cluster-worker?worker&inline";

export interface ClusterEngine {
  (faces: readonly FaceRef[], threshold: number): Promise<Group[]>;
  /** Ends a grouping under way; its answer is never given. */
  dispose(): void;
}

export function workerClusterer(options: { open?: () => Worker; pacing?: Pacing } = {}): ClusterEngine {
  const open = options.open ?? (() => new ClusterWorker({ name: "People grouping" }));
  const pacing = options.pacing ?? WINDOW_PACING;
  const running = new Set<{ worker: Worker; stop(): void }>();
  let next = 1;

  const inWorker = (faces: readonly FaceRef[], threshold: number): Promise<Group[]> =>
    new Promise<Group[]>((resolve, reject) => {
      const size = faces[0]?.embedding.length ?? 0;
      const embeddings = new Float32Array(faces.length * size);
      faces.forEach((f, i) => embeddings.set(f.embedding, i * size));
      const worker = open();
      const job = {
        worker,
        stop: () => {
          worker.terminate();
          running.delete(job);
          reject(new Error("Grouping was stopped."));
        },
      };
      running.add(job);
      const id = next++;
      const done = () => {
        worker.terminate();
        running.delete(job);
      };
      worker.onmessage = ({ data }: MessageEvent<ClusterReply>) => {
        if (data.id !== id) return;
        done();
        if ("error" in data) return reject(new Error(data.error));
        const members: FaceRef[][] = Array.from({ length: data.groups }, () => []);
        faces.forEach((f, i) => members[data.assignment[i]].push(f));
        resolve(members.flatMap((m) => groupOf(m) ?? []));
      };
      worker.onerror = (e) => {
        done();
        reject(new Error(e.message || "The grouping worker stopped."));
      };
      const request: ClusterRequest = { id, embeddings, size, threshold };
      worker.postMessage(request, [embeddings.buffer]);
    });

  const engine = async (faces: readonly FaceRef[], threshold: number): Promise<Group[]> => {
    if (faces.length === 0) return [];
    try {
      return await inWorker(faces, threshold);
    } catch (e) {
      if (e instanceof Error && e.message === "Grouping was stopped.") throw e;
      return clusterFaces(faces, threshold, pacing);
    }
  };
  engine.dispose = () => {
    for (const job of [...running]) job.stop();
  };
  return engine;
}
