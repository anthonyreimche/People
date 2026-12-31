// Which face is which once a photo's file was saved again: the clearest look-alike,
// one for one, and none where a rival comes close.

import { describe, expect, it } from "vitest";
import { SFACE_THRESHOLD } from "../src/cluster";
import { matchFaces } from "../src/match";
import { between, look } from "./support/embeddings";

const face = (person: number, embedding: Float32Array) => ({ person, embedding });
const match = (before: Parameters<typeof matchFaces>[0], now: Float32Array[]) => matchFaces(before, now.map((embedding) => ({ embedding })), SFACE_THRESHOLD);

describe("matching a photo's faces after a change", () => {
  it("finds each face again, in whatever order they are found", () => {
    const before = [face(1, look(0)), face(2, look(1)), face(0, look(2))];
    expect(match(before, [look(2, 0.2, 1), look(0, 0.3, 2), look(1)])).toEqual([2, 0, 1]);
  });

  it("matches nobody to a face that looks like none of them", () => {
    expect(match([face(1, look(0))], [look(9)])).toEqual([null]);
    expect(match([], [look(0)])).toEqual([null]);
    expect(match([face(1, look(0))], [])).toEqual([]);
  });

  it("leaves a face two people are about as like alone", () => {
    expect(match([face(1, look(0)), face(2, look(1))], [between({ 0: 1, 1: 1 })])).toEqual([null]);
  });

  it("leaves two faces that are about as like one person alone", () => {
    expect(match([face(1, look(0))], [between({ 0: 1, 5: 1 }), between({ 0: 1, 6: 1.05 })])).toEqual([null, null]);
  });

  it("doesn't give a face to a named relative while the unnamed one it was is there", () => {
    const relative = between({ 0: 1, 1: 1 });
    expect(match([face(1, look(0, 0)), face(0, relative)], [relative])).toEqual([1]);
  });

  it("tells look-alikes apart when each finds their own", () => {
    const twin = between({ 0: 1, 1: 0.2 });
    expect(match([face(1, look(0, 0)), face(2, twin)], [twin, look(0, 0)])).toEqual([1, 0]);
  });

  it("isn't put off by the same person twice", () => {
    expect(match([face(1, look(0)), face(1, look(0))], [look(0), look(0)]).sort()).toEqual([0, 1]);
  });
});
