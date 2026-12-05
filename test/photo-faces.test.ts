// What is kept with each photo: written and read back, and what happens to a
// record that is cut short or isn't ours.

import { describe, expect, it } from "vitest";
import { PHOTO_DATA_KEY, decodePhotoFaces, encodePhotoFaces, type PhotoFaces, type StoredFace } from "../src/data/photo-faces";
import { look } from "./support/embeddings";

function stored(person: number, pictureLength: number): StoredFace {
  return {
    box: [0.25, 0.125, 0.5, 0.375],
    landmarks: [0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1, 0.0625, 0.9375],
    score: 0.875,
    person,
    picture: Uint8Array.from({ length: pictureLength }, (_, i) => (i * 7) % 256),
    embedding: look(person + 3),
  };
}

const photo: PhotoFaces = { model: "yunet-2026may+sface-2021dec-int8", epoch: "6f1c-epoch", width: 2048, height: 1365, faces: [stored(0, 40), stored(7, 0), stored(9, 1234)] };

describe("photo faces", () => {
  it("is kept under the key faces", () => {
    expect(PHOTO_DATA_KEY).toBe("faces");
  });

  it("reads back what it wrote", () => {
    const back = decodePhotoFaces(encodePhotoFaces(photo));
    expect(back).toEqual(photo);
  });

  it("round-trips a photo with no faces, which is how a scan with none is remembered", () => {
    const none: PhotoFaces = { model: "m", epoch: "", width: 10, height: 20, faces: [] };
    expect(decodePhotoFaces(encodePhotoFaces(none))).toEqual(none);
  });

  it("is a few hundred bytes of numbers per face", () => {
    const one = encodePhotoFaces({ ...photo, faces: [stored(0, 0)] });
    const two = encodePhotoFaces({ ...photo, faces: [stored(0, 0), stored(1, 0)] });
    expect(two.length - one.length).toBe(14 * 4 + 12 + 128 * 4);
  });

  it("reads nothing from absent, foreign or cut-short bytes", () => {
    expect(decodePhotoFaces(null)).toBeNull();
    expect(decodePhotoFaces(new Uint8Array(0))).toBeNull();
    expect(decodePhotoFaces(new TextEncoder().encode("not faces at all, just some text"))).toBeNull();
    const bytes = encodePhotoFaces(photo);
    for (const cut of [10, 30, 100, bytes.length - 1]) expect(decodePhotoFaces(bytes.slice(0, cut)), `cut at ${cut}`).toBeNull();
  });

  it("keeps the epoch it was written under", () => {
    expect(decodePhotoFaces(encodePhotoFaces({ ...photo, epoch: "another" }))?.epoch).toBe("another");
  });

  it("reads nothing from a record with a number that isn't a number, which would spoil a person's average", () => {
    for (const bad of [NaN, Infinity]) {
      const faces = photo.faces.map((f, i) => (i === 0 ? { ...f, embedding: Float32Array.from(f.embedding, (v, k) => (k === 5 ? bad : v)) } : f));
      expect(decodePhotoFaces(encodePhotoFaces({ ...photo, faces }))).toBeNull();
      const scored = photo.faces.map((f, i) => (i === 1 ? { ...f, score: bad } : f));
      expect(decodePhotoFaces(encodePhotoFaces({ ...photo, faces: scored }))).toBeNull();
    }
  });

  it("reads bytes that start part-way into a larger buffer", () => {
    const bytes = encodePhotoFaces(photo);
    const padded = new Uint8Array(bytes.length + 9);
    padded.set(bytes, 5);
    expect(decodePhotoFaces(padded.subarray(5, 5 + bytes.length))).toEqual(photo);
  });
});
