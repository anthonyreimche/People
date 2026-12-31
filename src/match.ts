// People, a Safelight extension (GPL-3.0-or-later).
// Which face is which once a photo's file was saved again: the faces found in it
// now against the ones found before, by looks alone, since a crop or a turn
// moves them. A wrong match would put a name on someone else, so one that isn't
// clear is no match.

import { dot } from "./cluster";

/** How much more alike a match must be than a rival for the same face. The same
 *  face in a photo saved again scores near 1, two relatives rarely past 0.6. */
const CLEAR_BY = 0.1;

/** For each face of `now`, the index of the face of `before` it clearly is, one
 *  for one, or null. The closest pairs are settled first. A rival is a face of
 *  someone else about as like the one in question, or another face now about as
 *  like the person, unless it has as close a match of its own. */
export function matchFaces(
  before: readonly { embedding: Float32Array; person: number }[],
  now: readonly { embedding: Float32Array }[],
  threshold: number,
): (number | null)[] {
  const alike = now.map((n) => before.map((b) => dot(n.embedding, b.embedding)));
  const pairs = alike
    .flatMap((row, n) => row.map((score, b) => ({ n, b, score })))
    .filter((p) => p.score >= threshold)
    .sort((x, y) => y.score - x.score);
  const found: (number | null)[] = now.map(() => null);
  const settledNow = new Set<number>();
  const settledBefore = new Set<number>();
  for (const { n, b, score } of pairs) {
    if (settledNow.has(n) || settledBefore.has(b)) continue;
    settledNow.add(n);
    settledBefore.add(b);
    const close = (rival: number) => rival > score - CLEAR_BY;
    const someoneElse = before.some(
      (f, i) => i !== b && f.person !== before[b].person && close(alike[n][i]) && !alike.some((row, k) => k !== n && row[i] >= alike[n][i]),
    );
    const anotherFace = alike.some((row, i) => i !== n && close(row[b]) && !row.some((score, k) => k !== b && score >= row[b]));
    if (!someoneElse && !anotherFace) found[n] = b;
  }
  return found;
}
