// People, a Safelight extension (GPL-3.0-or-later).
// The grouping of faces by looks, off the window's thread: a whole library's
// worth takes many seconds. Built inline into the bundle, so it starts
// wherever the extension does.

import { UNPACED, clusterFaces, type FaceRef } from "./cluster";
import type { ClusterReply, ClusterRequest } from "./cluster-protocol";

onmessage = async (event: MessageEvent<ClusterRequest>) => {
  const { id, embeddings, size, threshold } = event.data;
  try {
    const count = embeddings.length / size;
    const faces: FaceRef[] = Array.from({ length: count }, (_, i) => ({ photoId: "", index: i, embedding: embeddings.subarray(i * size, (i + 1) * size) }));
    const groups = await clusterFaces(faces, threshold, UNPACED);
    const assignment = new Int32Array(count);
    groups.forEach((g, n) => g.faces.forEach((f) => (assignment[f.index] = n)));
    const reply: ClusterReply = { id, assignment, groups: groups.length };
    postMessage(reply, { transfer: [assignment.buffer] });
  } catch (e) {
    const reply: ClusterReply = { id, error: e instanceof Error ? e.message : String(e) };
    postMessage(reply);
  }
};
