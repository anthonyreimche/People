// People, a Safelight extension (GPL-3.0-or-later).
// Grouping faces by how alike they look. Each face is a 128-number vector of
// length 1, so two faces compare by their dot product (cosine similarity); two
// are the same person at or past a threshold (SFace's own is 0.363).
//
// Average linkage: a face joins the group it is most like on average, over
// the group's faces taken one by one, or starts a group when none is like
// enough; two groups are joined when their faces are like each other on
// average, over every pair. The threshold is SFace's *pairwise* one, so it is
// held against pairs, never against averaged vectors, which run higher than
// any pair and would chain different people into one group. New faces are
// added to the groups already made, so a scan of more photos doesn't regroup
// the old ones.

export const SFACE_THRESHOLD = 0.363;

export interface FaceRef {
  /** Which photo, and which of its faces. */
  photoId: string;
  index: number;
  embedding: Float32Array;
}

export interface Group {
  faces: FaceRef[];
  /** The sum of the faces' vectors, and its length: the average's direction. */
  sum: Float32Array;
  norm: number;
}

export function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export function newGroup(face: FaceRef): Group {
  return { faces: [face], sum: Float32Array.from(face.embedding), norm: 1 };
}

export function groupOf(faces: readonly FaceRef[]): Group | null {
  if (faces.length === 0) return null;
  const sum = new Float32Array(faces[0].embedding.length);
  for (const f of faces) for (let i = 0; i < sum.length; i++) sum[i] += f.embedding[i];
  return { faces: [...faces], sum, norm: Math.sqrt(dot(sum, sum)) };
}

/** How like the group's faces a face is, on average, -1..1: the mean of its
 *  dot products with each (the dot with the sum, over the count). */
export function similarity(face: Float32Array, group: Group): number {
  return group.faces.length === 0 ? 0 : dot(face, group.sum) / group.faces.length;
}

/** How like each other two groups' faces are, on average over every pair. */
function groupSimilarity(a: Group, b: Group): number {
  return a.faces.length === 0 || b.faces.length === 0 ? 0 : dot(a.sum, b.sum) / (a.faces.length * b.faces.length);
}

/** The groups without the faces `gone` names (by `faceKey`), as new groups; a
 *  group left empty is dropped, one left whole is the same object. Used when
 *  faces are given a person, so the others aren't grouped again. */
export function withoutFaces(groups: readonly Group[], gone: ReadonlySet<string>): Group[] {
  const kept: Group[] = [];
  for (const g of groups) {
    if (!g.faces.some((f) => gone.has(faceKey(f)))) {
      kept.push(g);
      continue;
    }
    const rest = groupOf(g.faces.filter((f) => !gone.has(faceKey(f))));
    if (rest) kept.push(rest);
  }
  return kept;
}

export const faceKey = (f: Pick<FaceRef, "photoId" | "index">): string => `${f.photoId}:${f.index}`;

function absorb(into: Group, from: Group): void {
  into.faces.push(...from.faces);
  for (let i = 0; i < into.sum.length; i++) into.sum[i] += from.sum[i];
  into.norm = Math.sqrt(dot(into.sum, into.sum));
}

/** How long the grouping works before it gives the window a turn. */
export interface Pacing {
  /** The most milliseconds of work between turns given up. */
  budgetMs: number;
  now(): number;
  /** Resolves once the window has had a turn. */
  yieldNow(): Promise<void>;
}

export const WINDOW_PACING: Pacing = {
  budgetMs: 20,
  now: () => performance.now(),
  yieldNow: () => new Promise((resolve) => setTimeout(resolve, 0)),
};

/** Never gives the window a turn: for work that is small, or already off its thread. */
export const UNPACED: Pacing = { budgetMs: Infinity, now: () => 0, yieldNow: () => Promise.resolve() };

/** Calls `turn()` between pieces of work: when `budgetMs` has passed since the last. */
function pacer(pacing: Pacing): () => Promise<void> {
  let since = pacing.now();
  return async () => {
    if (pacing.now() - since < pacing.budgetMs) return;
    await pacing.yieldNow();
    since = pacing.now();
  };
}

/** Puts `faces` into `groups` (changed in place): each joins the closest group
 *  at or past `threshold`, else starts one; then groups that came together are
 *  joined. Returns the groups, in the order they were started. A large set
 *  gives the window a turn every `pacing.budgetMs`, so it never freezes. */
export async function addFaces(groups: Group[], faces: readonly FaceRef[], threshold: number, pacing: Pacing = WINDOW_PACING): Promise<Group[]> {
  const turn = pacer(pacing);
  const touched = new Set<Group>();
  for (const face of faces) {
    let best: Group | null = null;
    let bestSimilarity = threshold;
    for (const g of groups) {
      const s = similarity(face.embedding, g);
      if (s >= bestSimilarity) {
        best = g;
        bestSimilarity = s;
      }
    }
    if (best) {
      best.faces.push(face);
      for (let i = 0; i < best.sum.length; i++) best.sum[i] += face.embedding[i];
      best.norm = Math.sqrt(dot(best.sum, best.sum));
      touched.add(best);
    } else {
      const g = newGroup(face);
      groups.push(g);
      touched.add(g);
    }
    await turn();
  }
  return joinCloseGroups(groups, touched, threshold, turn);
}

async function joinCloseGroups(groups: Group[], touched: Set<Group>, threshold: number, turn: () => Promise<void>): Promise<Group[]> {
  let changed = true;
  while (changed) {
    changed = false;
    for (const g of [...touched]) {
      if (!groups.includes(g)) {
        touched.delete(g);
        continue;
      }
      let other: Group | null = null;
      let best = threshold;
      for (const o of groups) {
        if (o === g) continue;
        const s = groupSimilarity(g, o);
        if (s >= best) {
          other = o;
          best = s;
        }
      }
      if (other) {
        // The earlier group stays, so the order groups were started in holds.
        const keep = groups.indexOf(g) < groups.indexOf(other) ? g : other;
        const drop = keep === g ? other : g;
        absorb(keep, drop);
        groups.splice(groups.indexOf(drop), 1);
        touched.delete(drop);
        touched.add(keep);
        changed = true;
      }
      await turn();
    }
  }
  return groups;
}

export function clusterFaces(faces: readonly FaceRef[], threshold: number, pacing: Pacing = WINDOW_PACING): Promise<Group[]> {
  return addFaces([], faces, threshold, pacing);
}
