// People, a Safelight extension (GPL-3.0-or-later).
// A picture in, its faces out: YuNet looks for faces at a few sizes, the
// overlapping finds are merged, and each face is aligned and described by
// SFace. The models are passed in as functions, so this runs the same in the
// worker and in a test.

import {
  alignFace,
  cropFace,
  decodeDetector,
  detectorInput,
  normalize,
  pyramid,
  resize,
  suppress,
  type Box,
  type Candidate,
  type DetectorOutputs,
  type Pixels,
} from "./geometry";

export type RunDetector = (input: { data: Float32Array; width: number; height: number }) => Promise<DetectorOutputs>;
export type RunRecognizer = (aligned: Float32Array) => Promise<Float32Array>;

export interface ScanSettings {
  /** The least YuNet score a face may have, 0..1. */
  minScore: number;
  /** Faces whose shorter side is under this many pixels of the picture are left
   *  out: too small to tell apart. */
  minFacePx: number;
  /** The picture's longest side at each size it is looked at. */
  edges: readonly number[];
  maxFaces: number;
}

export const SCAN_DEFAULTS: ScanSettings = { minScore: 0.8, minFacePx: 32, edges: [1600, 640], maxFaces: 64 };

/** The side of the small picture kept of each face, and how much wider than
 *  the face it reaches. */
export const CROP_SIZE = 64;
export const CROP_MARGIN = 1.5;

/** Overlap past which two finds are one face. */
export const SAME_FACE_OVERLAP = 0.3;

export interface ScannedFace {
  /** In the picture's pixels. */
  box: Box;
  landmarks: number[];
  score: number;
  /** 128 numbers of length 1. */
  embedding: Float32Array;
  /** CROP_SIZE x CROP_SIZE RGBA. */
  crop: Uint8ClampedArray;
}

export async function findFaces(run: RunDetector, pixels: Pixels, settings: ScanSettings): Promise<Candidate[]> {
  const all: Candidate[] = [];
  for (const size of pyramid(pixels.width, pixels.height, settings.edges)) {
    const scaled = resize(pixels, size.width, size.height);
    const input = detectorInput(scaled);
    const out = await run(input);
    const kx = pixels.width / size.width;
    const ky = pixels.height / size.height;
    for (const c of decodeDetector(out, input.width, input.height, settings.minScore)) {
      all.push({
        score: c.score,
        box: { x: c.box.x * kx, y: c.box.y * ky, w: c.box.w * kx, h: c.box.h * ky },
        landmarks: c.landmarks.map((v, i) => (i % 2 === 0 ? v * kx : v * ky)),
      });
    }
  }
  return suppress(all, SAME_FACE_OVERLAP)
    .filter((c) => Math.min(c.box.w, c.box.h) >= settings.minFacePx)
    .slice(0, settings.maxFaces);
}

export async function scanPixels(
  detect: RunDetector,
  recognize: RunRecognizer,
  pixels: Pixels,
  settings: ScanSettings = SCAN_DEFAULTS,
): Promise<ScannedFace[]> {
  const faces: ScannedFace[] = [];
  for (const c of await findFaces(detect, pixels, settings)) {
    faces.push({
      box: c.box,
      landmarks: c.landmarks,
      score: c.score,
      embedding: normalize(await recognize(alignFace(pixels, c.landmarks))),
      crop: cropFace(pixels, c.box, CROP_MARGIN, CROP_SIZE),
    });
  }
  return faces;
}
