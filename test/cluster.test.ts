// Grouping faces by how alike they look.

import { describe, expect, it } from "vitest";
import { SFACE_THRESHOLD, UNPACED, WINDOW_PACING, addFaces, clusterFaces, dot, groupOf, similarity, type FaceRef, type Pacing } from "../src/cluster";
import { look } from "./support/embeddings";

let n = 0;
const face = (person: number, wobble = 0.1, variant = 0): FaceRef => ({ photoId: `photo${n++}`, index: 0, embedding: look(person, wobble, variant) });
const sizes = (groups: { faces: FaceRef[] }[]) => groups.map((g) => g.faces.length).sort((a, b) => b - a);

describe("clusterFaces", () => {
  it("keeps SFace's own threshold as its default", () => {
    expect(SFACE_THRESHOLD).toBe(0.363);
  });

  it("puts faces that look alike together and those that don't apart", async () => {
    const faces = [face(0), face(1), face(0, 0.2, 1), face(2), face(1, 0.2, 1), face(0, 0.05, 2)];
    expect(sizes(await clusterFaces(faces, SFACE_THRESHOLD, UNPACED))).toEqual([3, 2, 1]);
  });

  it("gives the same groups whatever order the faces come in", async () => {
    const faces = [face(0), face(1), face(0, 0.2, 1), face(2), face(1, 0.2, 1), face(0, 0.05, 2), face(2, 0.2, 3)];
    const reversed = [...faces].reverse();
    expect(sizes(await clusterFaces(faces, SFACE_THRESHOLD, UNPACED))).toEqual(sizes(await clusterFaces(reversed, SFACE_THRESHOLD, UNPACED)));
  });

  it("joins groups that came together after they were started", async () => {
    // A face between two people's looks starts apart from the first and is joined once it is clear it fits.
    const a = face(0, 0.0);
    const b = { photoId: "b", index: 0, embedding: look(0, 0.9, 1) };
    const c = face(0, 0.1, 2);
    const groups = await clusterFaces([a, b, c], 0.5, UNPACED);
    expect(groups.reduce((m, g) => Math.max(m, g.faces.length), 0)).toBeGreaterThanOrEqual(2);
  });

  it("a higher threshold makes more, smaller groups", async () => {
    const faces = [face(0, 0.0), face(0, 0.9, 1), face(0, 0.9, 2)];
    expect((await clusterFaces(faces, 0.2, UNPACED)).length).toBeLessThanOrEqual((await clusterFaces(faces, 0.95, UNPACED)).length);
  });

  it("gives nothing for no faces", async () => {
    expect(await clusterFaces([], SFACE_THRESHOLD, UNPACED)).toEqual([]);
  });
});

describe("addFaces", () => {
  it("adds new faces to the groups already made without regrouping the old", async () => {
    const groups = await clusterFaces([face(0), face(1), face(0, 0.2, 1)], SFACE_THRESHOLD, UNPACED);
    const [first, second] = groups;
    const firstFaces = [...first.faces];
    await addFaces(groups, [face(0, 0.1, 3), face(3)], SFACE_THRESHOLD, UNPACED);
    expect(groups).toHaveLength(3);
    expect(groups[0]).toBe(first);
    expect(groups[1]).toBe(second);
    expect(first.faces.slice(0, firstFaces.length)).toEqual(firstFaces);
    expect(first.faces).toHaveLength(3);
  });

  it("keeps each group's sum and length in step with its faces", async () => {
    const groups = await clusterFaces([face(0), face(0, 0.2, 1), face(1)], SFACE_THRESHOLD, UNPACED);
    for (const g of groups) {
      const again = groupOf(g.faces);
      expect(again).not.toBeNull();
      expect(g.norm).toBeCloseTo(again?.norm ?? 0, 4);
    }
  });
});

describe("similarity", () => {
  it("is the cosine between a face and a group's average", () => {
    const g = groupOf([face(0), face(0, 0.2, 1)]);
    expect(g).not.toBeNull();
    if (!g) return;
    expect(similarity(look(0), g)).toBeGreaterThan(0.9);
    expect(similarity(look(5), g)).toBeLessThan(0.1);
    expect(dot(look(0), look(0))).toBeCloseTo(1, 5);
  });

  it("is 0 against an empty-sum group", () => {
    const g = groupOf([{ photoId: "x", index: 0, embedding: new Float32Array(128) }]);
    expect(g && similarity(look(0), g)).toBe(0);
  });
});

describe("giving the window a turn", () => {
  /** A clock that moves one millisecond each time it is read, so work is counted. */
  function clock(budgetMs: number): { pacing: Pacing; turns: () => number } {
    let t = 0;
    let turns = 0;
    return {
      turns: () => turns,
      pacing: { budgetMs, now: () => t++, yieldNow: async () => void turns++ },
    };
  }

  it("yields while it works, so a large set is never one long block", async () => {
    const faces = Array.from({ length: 600 }, (_, i) => face(i % 60, 0.1, i % 5));
    const { pacing, turns } = clock(10);
    await clusterFaces(faces, SFACE_THRESHOLD, pacing);
    expect(turns()).toBeGreaterThanOrEqual(20);
  });

  it("gives the same groups paced as unpaced", async () => {
    const faces = Array.from({ length: 200 }, (_, i) => face(i % 20, 0.1, i % 5));
    const paced = await clusterFaces(faces, SFACE_THRESHOLD, clock(3).pacing);
    expect(sizes(paced)).toEqual(sizes(await clusterFaces(faces, SFACE_THRESHOLD, UNPACED)));
  });

  it("never works longer than the budget between turns, on a real clock", async () => {
    const faces = Array.from({ length: 3000 }, (_, i) => face(i % 300, 0.1, i % 5));
    let last = performance.now();
    let longest = 0;
    const pacing: Pacing = {
      ...WINDOW_PACING,
      yieldNow: async () => {
        longest = Math.max(longest, performance.now() - last);
        await WINDOW_PACING.yieldNow();
        last = performance.now();
      },
    };
    last = performance.now();
    await clusterFaces(faces, SFACE_THRESHOLD, pacing);
    expect(longest).toBeLessThan(50);
  }, 30_000);

  it("leaves the unpaced option without turns", async () => {
    let turns = 0;
    await clusterFaces([face(0), face(1)], SFACE_THRESHOLD, { ...UNPACED, yieldNow: async () => void turns++ });
    expect(turns).toBe(0);
  });
});
