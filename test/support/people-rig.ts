// A People over stand-ins for Safelight and the models: photos "p1", "p2" … whose
// faces are listed by who they look like, an in-memory store for what is kept with
// each photo, keywords that remember each write, and a saved table.

import { EMBEDDING_SIZE } from "../../src/faces/geometry";
import type { Frame, FaceEngine, FaceScan } from "../../src/faces/engine";
import type { ScannedFace } from "../../src/faces/pipeline";
import { People, type ClusterRunner, type PeopleHost, type PeopleView } from "../../src/people";
import { DEFAULT_PREFS, type Prefs } from "../../src/prefs";
import { parseTable, type PeopleTable } from "../../src/table";
import { look } from "./embeddings";

export interface Seen {
  /** Which person this face looks like: 0, 1, 2 …; `wobble` strays from their look. */
  look: number;
  /** Its description, when that isn't a plain look at one person (embeddings.ts). */
  embedding?: Float32Array;
  wobble?: number;
  variant?: number;
  score?: number;
}

export interface Rig {
  people: People;
  host: PeopleHost;
  engine: FaceEngine & { scans: number; dispose: () => void; disposed: boolean; fail: (message: string | null) => void; hold: Promise<void> | null };
  /** What each photo shows, by id; edit before scanning. */
  shows: Map<string, Seen[]>;
  /** What Safelight tells each photo's contents apart by, once its file was saved over. */
  contents: Map<string, string>;
  /** Another program saves other faces over a photo's file. */
  save(photoId: string, faces: Seen[]): void;
  data: Map<string, Uint8Array>;
  /** Keywords on each photo now, and every call that changed them. */
  keywords: Map<string, Set<string>>;
  calls: string[];
  /** The labels of the undo steps the keyword writes were grouped into, in order. */
  groups: string[];
  /** The undo steps, with the hooks the extension gave each. */
  steps: { label: string; onUndo?(): void; onRedo?(): void }[];
  prefs: Prefs;
  table(): PeopleTable;
  views: PeopleView[];
  /** Photos Safelight can't draw. */
  undrawable: Set<string>;
  ids: string[];
}

export function rig(photoCount: number, prefs: Partial<Prefs> = {}, cluster?: ClusterRunner): Rig {
  const ids = Array.from({ length: photoCount }, (_, i) => `p${i + 1}`);
  const shows = new Map<string, Seen[]>();
  const contents = new Map<string, string>();
  let saves = 0;
  const data = new Map<string, Uint8Array>();
  const keywords = new Map<string, Set<string>>(ids.map((id) => [id, new Set()]));
  const calls: string[] = [];
  const groups: string[] = [];
  const steps: { label: string; onUndo?(): void; onRedo?(): void }[] = [];
  const undrawable = new Set<string>();
  const views: PeopleView[] = [];
  let saved: unknown = null;
  const merged: Prefs = { ...DEFAULT_PREFS, minPhotos: 1, keywordForm: "hierarchical", ...prefs };
  let failure: string | null = null;

  const engine = {
    scans: 0,
    disposed: false,
    hold: null as Promise<void> | null,
    fail: (m: string | null) => void (failure = m),
    async scan(frame: Frame): Promise<FaceScan> {
      engine.scans++;
      await engine.hold;
      if (failure) throw new Error(failure);
      const faces: ScannedFace[] = (shows.get(`p${frame.width}`) ?? []).map((s, i) => ({
        box: { x: 10 * i, y: 5, w: 40, h: 40 },
        landmarks: Array.from({ length: 10 }, (_, k) => k),
        score: s.score ?? 0.9,
        embedding: s.embedding ?? look(s.look, s.wobble ?? 0.1, s.variant ?? 0),
        crop: new Uint8ClampedArray(64 * 64 * 4),
      }));
      return { width: 1000, height: 500, faces };
    },
    dispose() {
      engine.disposed = true;
    },
  };

  const host: PeopleHost = {
    photoIds: () => ids,
    contentsRevision: (id) => contents.get(id),
    readData: async (id) => data.get(id) ?? null,
    writeData: (id, bytes) => void (bytes ? data.set(id, bytes) : data.delete(id)),
    group: async (label, run, hooks) => {
      groups.push(label);
      calls.push(`[${label}]`);
      steps.push({ label, ...hooks });
      return run();
    },
    frame: async (id) => (undrawable.has(id) ? null : { data: new Float32Array(4), width: Number(id.slice(1)), height: 1 }),
    encodePicture: async () => new Uint8Array([0xff, 0xd8, 1, 2, 3]),
    addKeywords: async (photoIds, kws) => {
      for (const id of photoIds) for (const k of kws) keywords.get(id)?.add(k);
      calls.push(`add ${kws.join(",")} to ${photoIds.join(",")}`);
    },
    removeKeywords: async (photoIds, kws) => {
      for (const id of photoIds) for (const k of kws) keywords.get(id)?.delete(k);
      calls.push(`remove ${kws.join(",")} from ${photoIds.join(",")}`);
    },
    photosWith: (kws) => [...keywords].filter(([, set]) => kws.some((k) => set.has(k))).map(([id]) => id),
    loadTable: () => parseTable(saved === null ? null : JSON.parse(JSON.stringify(saved))),
    saveTable: (t) => void (saved = t),
    prefs: () => merged,
  };

  const people = new People(host, engine, (v) => views.push(v), undefined, cluster);
  const save = (id: string, faces: Seen[]) => {
    shows.set(id, faces);
    contents.set(id, `c7028d94d949fde5.${++saves}`);
  };
  return { people, host, engine, shows, contents, save, data, keywords, calls, groups, steps, prefs: merged, table: () => parseTable(saved), views, undrawable, ids };
}

export const EMBEDDING = EMBEDDING_SIZE;

/** Photos p1..pn each showing one face that looks like `person`. */
export function showEach(r: Rig, person: number, photos: string[]): void {
  for (const id of photos) r.shows.set(id, [...(r.shows.get(id) ?? []), { look: person, variant: Number(id.slice(1)) % 3 }]);
}
