// The grouping's threshold is SFace's pairwise one, so it must hold against pairs.
// The case: 10 people, 30 faces each, the same person alike at 0.55 on average
// and different people alike at 0.0 to 0.2 on average (family albums, a shared
// look): compared by averaged vectors, these chained into one group at 0.15.

import { describe, expect, it } from "vitest";
import { SFACE_THRESHOLD, UNPACED, addFaces, clusterFaces, dot, type FaceRef } from "../src/cluster";

function generator(seed: number) {
  let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const unit = () => {
    const v = new Float32Array(128);
    let n = 0;
    for (let i = 0; i < 128; i++) {
      v[i] = gauss();
      n += v[i] * v[i];
    }
    return v.map((x) => x / Math.sqrt(n));
  };
  return { rnd, unit };
}

/** `shared` is how much of every face is common to all people (so different people are alike by that much). */
function album(shared: number, seed = 7): FaceRef[] {
  const { rnd, unit } = generator(seed);
  const common = unit();
  const people = Array.from({ length: 10 }, unit);
  const faces: FaceRef[] = [];
  people.forEach((mu, p) => {
    for (let k = 0; k < 30; k++) {
      const noise = unit();
      const e = new Float32Array(128);
      let n = 0;
      for (let i = 0; i < 128; i++) {
        e[i] = Math.sqrt(shared) * common[i] + Math.sqrt(0.55 - shared) * mu[i] + Math.sqrt(0.45) * noise[i];
        n += e[i] * e[i];
      }
      faces.push({ photoId: `person${p}`, index: k, embedding: e.map((x) => x / Math.sqrt(n)) });
    }
  });
  for (let i = faces.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [faces[i], faces[j]] = [faces[j], faces[i]];
  }
  return faces;
}

describe("a family album: different people alike on average", () => {
  for (const shared of [0, 0.05, 0.08, 0.1, 0.12, 0.15]) {
    it(`keeps 10 people as 10 groups, none mixed, when different people share ${shared} of a face`, async () => {
      const faces = album(shared);
      let over = 0;
      for (let a = 0; a < faces.length; a++)
        for (let b = a + 1; b < faces.length; b++) if (faces[a].photoId !== faces[b].photoId && dot(faces[a].embedding, faces[b].embedding) >= SFACE_THRESHOLD) over++;
      const groups = await clusterFaces(faces, SFACE_THRESHOLD, UNPACED);
      expect(groups, `${over} different-person pairs are over the threshold`).toHaveLength(10);
      for (const g of groups) expect(new Set(g.faces.map((f) => f.photoId)).size).toBe(1);
    });
  }

  it("does the same when the faces arrive in two scans", async () => {
    const faces = album(0.15);
    const groups = await clusterFaces(faces.slice(0, 150), SFACE_THRESHOLD, UNPACED);
    await addFaces(groups, faces.slice(150), SFACE_THRESHOLD, UNPACED);
    expect(groups).toHaveLength(10);
    for (const g of groups) expect(new Set(g.faces.map((f) => f.photoId)).size).toBe(1);
  });
});
