// Face descriptions for tests: 128 numbers of length 1, near one axis per person.

import { EMBEDDING_SIZE, normalize } from "../../src/faces/geometry";

/** A description of "person n" with a little change: `wobble` 0..1 is how far this look strays. */
export function look(person: number, wobble = 0.1, variant = 0): Float32Array {
  const v = new Float32Array(EMBEDDING_SIZE);
  v[person] = 1;
  v[(person + 1 + variant) % EMBEDDING_SIZE] += wobble * (variant % 2 === 0 ? 1 : -1);
  v[EMBEDDING_SIZE - 1 - variant] += wobble / 2;
  return normalize(v);
}
