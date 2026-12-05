// People, a Safelight extension (GPL-3.0-or-later).
// What is kept with each photo (api.develop.putPhotoData, under "faces"): the
// faces found in it, each with where it is, how sure the finder was, a
// description of who it looks like, a small picture of it for the panel and
// the person it was put with. A few hundred bytes of numbers and a few
// kilobytes of picture per face.
//
// Layout, little-endian: "PPL2", the model version and the forget epoch (each u16 length, UTF-8), the
// frame's width and height (u32 each), the face count (u32), then per face:
// box x y w h and five landmark points (14 f32, as shares of the frame),
// score (f32), person (u32, 0 for none), the picture (u32 length, JPEG bytes)
// and the 128-number description (f32 each).

import { EMBEDDING_SIZE } from "../faces/geometry";

export const PHOTO_DATA_KEY = "faces";

const MAGIC = [0x50, 0x50, 0x4c, 0x32];
const GEOMETRY = 14;

export interface StoredFace {
  /** x, y, width, height as shares of the frame (0..1). */
  box: [number, number, number, number];
  /** Ten numbers, as shares of the frame: see faces/geometry.ts for their order. */
  landmarks: number[];
  score: number;
  /** The person this face was put with, 0 while it is still grouped by looks alone. */
  person: number;
  /** A JPEG of the face and its surroundings. */
  picture: Uint8Array;
  /** 128 numbers of length 1. */
  embedding: Float32Array;
}

export interface PhotoFaces {
  model: string;
  /** The people table's epoch when this was written (table.ts). After the person
   *  forgets everything the epoch changes, and a record of an older one is
   *  forgotten wherever it is found: another project, another window. */
  epoch: string;
  width: number;
  height: number;
  faces: StoredFace[];
}

export function encodePhotoFaces(photo: PhotoFaces): Uint8Array {
  const model = new TextEncoder().encode(photo.model);
  const epoch = new TextEncoder().encode(photo.epoch);
  let size = 4 + 2 + model.length + 2 + epoch.length + 12;
  for (const f of photo.faces) size += GEOMETRY * 4 + 4 + 4 + 4 + f.picture.length + EMBEDDING_SIZE * 4;
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  let at = 0;
  for (const b of MAGIC) bytes[at++] = b;
  view.setUint16(at, model.length, true);
  at += 2;
  bytes.set(model, at);
  at += model.length;
  view.setUint16(at, epoch.length, true);
  at += 2;
  bytes.set(epoch, at);
  at += epoch.length;
  view.setUint32(at, photo.width, true);
  view.setUint32(at + 4, photo.height, true);
  view.setUint32(at + 8, photo.faces.length, true);
  at += 12;
  for (const f of photo.faces) {
    for (const v of [...f.box, ...f.landmarks]) {
      view.setFloat32(at, v, true);
      at += 4;
    }
    view.setFloat32(at, f.score, true);
    view.setUint32(at + 4, f.person, true);
    view.setUint32(at + 8, f.picture.length, true);
    at += 12;
    bytes.set(f.picture, at);
    at += f.picture.length;
    for (let i = 0; i < EMBEDDING_SIZE; i++) {
      view.setFloat32(at, f.embedding[i], true);
      at += 4;
    }
  }
  return bytes;
}

/** The faces kept with a photo, or null for bytes that aren't such a record
 *  (cut short, or from something else), which count as a photo not scanned. */
export function decodePhotoFaces(bytes: Uint8Array | null): PhotoFaces | null {
  if (!bytes || bytes.length < 20 || MAGIC.some((b, i) => bytes[i] !== b)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const modelLength = view.getUint16(4, true);
  let at = 6;
  if (bytes.length < at + modelLength + 14) return null;
  const model = new TextDecoder().decode(bytes.subarray(at, at + modelLength));
  at += modelLength;
  const epochLength = view.getUint16(at, true);
  at += 2;
  if (bytes.length < at + epochLength + 12) return null;
  const epoch = new TextDecoder().decode(bytes.subarray(at, at + epochLength));
  at += epochLength;
  const width = view.getUint32(at, true);
  const height = view.getUint32(at + 4, true);
  const count = view.getUint32(at + 8, true);
  at += 12;
  const faces: StoredFace[] = [];
  for (let n = 0; n < count; n++) {
    if (bytes.length < at + GEOMETRY * 4 + 12) return null;
    const numbers: number[] = [];
    for (let i = 0; i < GEOMETRY; i++) numbers.push(view.getFloat32(at + i * 4, true));
    at += GEOMETRY * 4;
    const score = view.getFloat32(at, true);
    const person = view.getUint32(at + 4, true);
    const length = view.getUint32(at + 8, true);
    at += 12;
    if (bytes.length < at + length + EMBEDDING_SIZE * 4) return null;
    const picture = bytes.slice(at, at + length);
    at += length;
    const embedding = new Float32Array(EMBEDDING_SIZE);
    for (let i = 0; i < EMBEDDING_SIZE; i++) embedding[i] = view.getFloat32(at + i * 4, true);
    at += EMBEDDING_SIZE * 4;
    // One damaged number would spoil a person's average for good.
    if (!Number.isFinite(score) || numbers.some((v) => !Number.isFinite(v)) || embedding.some((v) => !Number.isFinite(v))) return null;
    faces.push({ box: [numbers[0], numbers[1], numbers[2], numbers[3]], landmarks: numbers.slice(4), score, person, picture, embedding });
  }
  return { model, epoch, width, height, faces };
}
