// People, a Safelight extension (GPL-3.0-or-later).
// The people in the project: the faces found in each photo, who they look
// like, and the names, merges and set-asides the person has made. The window
// (index.tsx) hands in what it needs of Safelight as a PeopleHost, so all of
// this runs the same in a test.
//
// A face is kept with its photo (data/photo-faces.ts). A face with no `person`
// is grouped by looks alone, again each time the groups are made; a face the
// person has named, merged or set aside is held to its person (table.ts).
// Naming writes the person's keyword to each photo they are in, so the grid,
// the Keywords panel and the files carry the names.
//
// A photo whose file another program saved over counts as not scanned. Its next
// scan gives the people it had to the faces that clearly are theirs (match.ts); a
// name with no such face stays on the face it was given to, kept as an earlier
// one, until the person gives it to another or takes it off.

import { WINDOW_PACING, addFaces, clusterFaces, faceKey, groupOf, similarity, withoutFaces, type FaceRef, type Group, type Pacing } from "./cluster";
import type { Frame, FaceEngine } from "./faces/engine";
import { CROP_SIZE, SCAN_DEFAULTS } from "./faces/pipeline";
import { matchFaces } from "./match";
import { MODEL_VERSION } from "./models";
import { decodePhotoFaces, encodePhotoFaces, type PhotoFaces, type StoredFace } from "./data/photo-faces";
import { personKeyword, type Prefs } from "./prefs";
import { addPerson, newEpoch, type KeywordForm, findByName, removePerson, updatePerson, type PeopleTable } from "./table";

export interface PeopleHost {
  /** Every photo's id, in the catalogue's order. */
  photoIds(): string[];
  /** Names the contents another program saved over a photo's file; undefined for
   *  the file as it was imported, and on Safelight before 3.3.1. */
  contentsRevision(photoId: string): string | undefined;
  readData(photoId: string): Promise<Uint8Array | null>;
  /** Keeps the faces with the photo; null forgets them. */
  writeData(photoId: string, bytes: Uint8Array | null): void;
  /** The photo as Safelight draws it, up to 2048 px; null when it can't be. */
  frame(photoId: string): Promise<Frame | null>;
  /** A JPEG of a square RGBA picture. */
  encodePicture(rgba: Uint8ClampedArray, size: number): Promise<Uint8Array>;
  addKeywords(photoIds: string[], keywords: string[]): Promise<void>;
  removeKeywords(photoIds: string[], keywords: string[]): Promise<void>;
  /** The photos that carry any of the keywords. */
  photosWith(keywords: string[]): string[];
  /** Runs `run` so the keyword writes in it are one undo step, `label` following "Undid". */
  group<T>(label: string, run: () => Promise<T>, hooks?: { onUndo?(): void; onRedo?(): void }): Promise<T>;
  loadTable(): PeopleTable;
  saveTable(table: PeopleTable): void;
  prefs(): Prefs;
}

/** One person, or one group of faces that look alike, as the panel lists it. */
export interface PersonView {
  /** Names the row: "p3" for a person, "a:<photo>:<face>" for a group by looks. */
  key: string;
  /** The person's number; null for a group by looks alone. */
  person: number | null;
  name: string | null;
  /** The keyword the name is written as; null while unnamed. */
  keyword: string | null;
  ignored: boolean;
  /** Best-scoring face first. */
  faces: FaceRef[];
  photoIds: string[];
}

export interface PeopleView {
  named: PersonView[];
  unnamed: PersonView[];
  ignored: PersonView[];
  /** Unnamed people left out for being in fewer photos than the preference. */
  hidden: number;
  /** Photo id to how many of its faces are unnamed people's. */
  unnamedFaces: Map<string, number>;
  scannedPhotos: number;
}

export interface ScanProgress {
  done: number;
  total: number;
  faces: number;
}

export interface ScanSummary {
  scanned: number;
  alreadyScanned: number;
  failed: number;
  faces: number;
  /** The reason the first photo failed, when any did. */
  firstError: string | null;
  cancelled: boolean;
  /** The names kept on photos read again whose file had changed, though no face
   *  there is clearly theirs. */
  unmatched: string[];
}

/** Makes the groups by looks of faces that have none: off the window's thread
 *  where it can (cluster-engine.ts), in turns on it where it can't. */
export type ClusterRunner = (faces: readonly FaceRef[], threshold: number) => Promise<Group[]>;

/** What a command changed in People's own records, to put back on undo and redo. */
interface Snapshot {
  epoch: string;
  table: PeopleTable;
  /** Each photo's faces, and their people then. */
  photos: Map<string, { faces: readonly StoredFace[]; persons: number[] }>;
}

export const EMPTY_VIEW: PeopleView = { named: [], unnamed: [], ignored: [], hidden: 0, unnamedFaces: new Map(), scannedPhotos: 0 };

const LOAD_PARALLEL = 8;
const VIEW_EVERY = 5;
const REF_SEPARATOR = ":";

export const refKey = (r: Pick<FaceRef, "photoId" | "index">) => `${r.photoId}${REF_SEPARATOR}${r.index}`;

const unique = <T>(items: Iterable<T>): T[] => [...new Set(items)];

export class People {
  private photos = new Map<string, PhotoFaces>();
  /** The photos whose kept faces have been looked for. */
  private checked = new Set<string>();
  private table: PeopleTable;
  /** The groups by looks alone, kept so new faces join them; null when they
   *  must be made again. */
  private auto: Group[] | null = null;
  private scanning = false;
  /** Counts the views being made, so one a newer request overtook is dropped. */
  private generation = 0;
  view: PeopleView = EMPTY_VIEW;

  constructor(
    private readonly host: PeopleHost,
    private readonly engine: FaceEngine,
    private readonly changed: (view: PeopleView) => void = () => undefined,
    private readonly pacing: Pacing = WINDOW_PACING,
    private readonly cluster: ClusterRunner = (faces, threshold) => clusterFaces(faces, threshold, pacing),
  ) {
    this.table = this.withEpoch(host.loadTable());
  }

  /** A table that has an epoch to stamp records with: made and kept the first time. */
  private withEpoch(table: PeopleTable): PeopleTable {
    if (table.epoch) return table;
    const stamped = { ...table, epoch: newEpoch() };
    this.host.saveTable(stamped);
    return stamped;
  }

  /** Whether this window's records are of an older epoch than the saved table's:
   *  Forget was done elsewhere. It lets go of them, so nothing it does can write
   *  them back, and the command asking should stop. */
  private async stale(): Promise<boolean> {
    if (this.host.loadTable().epoch === this.table.epoch) return false;
    await this.reloadTable();
    return true;
  }

  /** Reads what is kept with the photos not read yet. */
  async sync(): Promise<void> {
    this.table = this.withEpoch(this.host.loadTable());
    const ids = this.host.photoIds().filter((id) => !this.checked.has(id));
    for (const id of ids) this.checked.add(id);
    let next = 0;
    const worker = async () => {
      while (next < ids.length) {
        const id = ids[next++];
        const kept = decodePhotoFaces(await this.host.readData(id).catch(() => null));
        if (!kept) continue;
        // Faces kept before Forget, in this project or another: gone, wherever found.
        if (kept.epoch !== this.table.epoch) this.host.writeData(id, null);
        else if (kept.model === MODEL_VERSION) this.photos.set(id, kept);
      }
    };
    await Promise.all(Array.from({ length: Math.min(LOAD_PARALLEL, ids.length) }, worker));
    await this.regroup();
  }

  /** Whether the photo's faces are known, as its file is now. */
  isScanned(photoId: string): boolean {
    const kept = this.photos.get(photoId);
    return kept !== undefined && kept.contents === this.host.contentsRevision(photoId);
  }

  get busy(): boolean {
    return this.scanning;
  }

  /** The faces' stored data, for the panel's pictures and their scores. */
  face(ref: Pick<FaceRef, "photoId" | "index">): StoredFace | undefined {
    return this.photos.get(ref.photoId)?.faces[ref.index];
  }

  /** Scans the photos that haven't been, or whose file changed since, one at a time, the next one being
   *  drawn while this one is read. */
  async scan(ids: readonly string[], opts: { signal?: AbortSignal; onProgress?: (p: ScanProgress) => void } = {}): Promise<ScanSummary> {
    if (this.scanning) throw new Error("People is already scanning.");
    this.scanning = true;
    await this.stale();
    const summary: ScanSummary = { scanned: 0, alreadyScanned: 0, failed: 0, faces: 0, firstError: null, cancelled: false, unmatched: [] };
    const todo = unique(ids).filter((id) => {
      const had = this.isScanned(id);
      if (had) summary.alreadyScanned++;
      return !had;
    });
    const again = todo.filter((id) => this.photos.has(id));
    const fresh: FaceRef[] = [];
    const prefs = this.host.prefs();
    const settings = { ...SCAN_DEFAULTS, minScore: prefs.minScore };
    const fail = (e: unknown) => {
      summary.failed++;
      summary.firstError ??= e instanceof Error ? e.message : String(e);
    };
    const draw = (id: string): Promise<{ frame: Frame; contents: string | undefined } | Error> => {
      const contents = this.host.contentsRevision(id);
      return this.host.frame(id).then(
        (frame) => (frame ? { frame, contents } : new Error("Safelight couldn't draw the photo.")),
        (e: unknown) => (e instanceof Error ? e : new Error(String(e))),
      );
    };
    let engineFailures = 0;
    try {
      let upcoming = todo.length ? draw(todo[0]) : null;
      for (let i = 0; i < todo.length; i++) {
        if (opts.signal?.aborted) {
          summary.cancelled = true;
          break;
        }
        const id = todo[i];
        const drawn = (await upcoming) ?? (await draw(id));
        upcoming = i + 1 < todo.length ? draw(todo[i + 1]) : null;
        if (drawn instanceof Error) {
          fail(drawn);
        } else {
          try {
            const read = await this.readPhoto(id, drawn.frame, drawn.contents, settings);
            fresh.push(...read.fresh);
            summary.scanned++;
            summary.faces += read.found;
            engineFailures = 0;
          } catch (e) {
            fail(e);
            // Models that won't start fail every photo the same way: stop at the third.
            if (++engineFailures >= 3) throw e;
          }
        }
        opts.onProgress?.({ done: i + 1, total: todo.length, faces: summary.faces });
        if ((i + 1) % VIEW_EVERY === 0 && fresh.length) await this.integrate(fresh.splice(0));
      }
      if (fresh.length) await this.integrate(fresh.splice(0));
      else await this.refreshView();
    } catch (e) {
      if (fresh.length) await this.integrate(fresh.splice(0));
      throw e;
    } finally {
      this.scanning = false;
    }
    summary.unmatched = this.namesOnEarlierFaces(again.filter((id) => this.isScanned(id)));
    return summary;
  }

  /** Finds the photo's faces and keeps them. `fresh`: the ones that weren't in it
   *  before, which is all of them in a photo not scanned yet. */
  private async readPhoto(id: string, frame: Frame, contents: string | undefined, settings: typeof SCAN_DEFAULTS): Promise<{ found: number; fresh: FaceRef[] }> {
    const result = await this.engine.scan(frame, settings);
    const { width, height } = result;
    const faces: StoredFace[] = [];
    for (const f of result.faces) {
      faces.push({
        box: [f.box.x / width, f.box.y / height, f.box.w / width, f.box.h / height],
        landmarks: f.landmarks.map((v, i) => v / (i % 2 === 0 ? width : height)),
        score: f.score,
        person: 0,
        picture: await this.host.encodePicture(f.crop, CROP_SIZE),
        embedding: f.embedding,
      });
    }
    const refs = faces.map((f, index) => ({ photoId: id, index, embedding: f.embedding }));
    const before = this.photos.get(id);
    const known = before ? this.carryOver(before.faces, faces) : null;
    this.photos.set(id, { model: MODEL_VERSION, epoch: this.table.epoch, contents, width, height, faces });
    this.persist(id);
    this.checked.add(id);
    if (!before || !known) return { found: refs.length, fresh: refs };
    // The view still names the faces that were here, which no command may take for these.
    if (this.auto) {
      this.auto = withoutFaces(this.auto, new Set(before.faces.map((_, index) => faceKey({ photoId: id, index }))));
      const unnamed = refs.filter((r) => known.has(r.index) && !this.isKnown(faces[r.index].person));
      await addFaces(this.auto, unnamed, this.host.prefs().threshold, this.pacing);
    }
    await this.refreshView();
    return { found: refs.length, fresh: refs.filter((r) => !known.has(r.index)) };
  }

  /** Gives the people of a photo's faces before its file changed to the faces
   *  found in it now, and adds an earlier face for each name left without one.
   *  Returns the indexes of the faces that were there before. */
  private carryOver(before: readonly StoredFace[], faces: StoredFace[]): Set<number> {
    const known = new Set<number>();
    const candidates = before.filter((f) => f.person || !f.earlier);
    matchFaces(candidates, faces, this.host.prefs().threshold).forEach((match, index) => {
      if (match === null) return;
      faces[index].person = candidates[match].person;
      known.add(index);
    });
    const here = new Set(faces.map((f) => f.person));
    for (const f of candidates) {
      if (here.has(f.person) || !this.table.people.some((p) => p.id === f.person && p.name !== null)) continue;
      here.add(f.person);
      faces.push({ ...f, earlier: true });
    }
    return known;
  }

  private isKnown(person: number): boolean {
    return this.table.people.some((p) => p.id === person);
  }

  private namesOnEarlierFaces(photoIds: readonly string[]): string[] {
    const people = new Set(photoIds.flatMap((id) => this.photos.get(id)?.faces.filter((f) => f.earlier).map((f) => f.person) ?? []));
    return this.table.people.flatMap((p) => (people.has(p.id) && p.name !== null ? [p.name] : []));
  }

  /** New faces: one that matches a named person is that person's (and gets
   *  their keyword, unless the preference is off); the rest join the groups by
   *  looks. */
  private async integrate(fresh: FaceRef[]): Promise<void> {
    const prefs = this.host.prefs();
    const rest: FaceRef[] = [];
    if (prefs.autoTag) {
      const people = this.namedGroups();
      const tagged = new Map<number, FaceRef[]>();
      for (const face of fresh) {
        let best: number | null = null;
        let bestSimilarity = prefs.threshold;
        for (const [person, group] of people) {
          const s = similarity(face.embedding, group);
          if (s >= bestSimilarity) {
            best = person;
            bestSimilarity = s;
          }
        }
        if (best === null) rest.push(face);
        else tagged.set(best, [...(tagged.get(best) ?? []), face]);
      }
      for (const [person, faces] of tagged) {
        const record = this.table.people.find((p) => p.id === person);
        const name = record?.name;
        const photoIds = unique(faces.map((f) => f.photoId));
        await this.undoable(`keywording of ${faces.length === 1 ? "a new face" : `${faces.length} new faces`} as “${name ?? "someone"}”`, photoIds, async () => {
          this.pin(faces, person);
          if (name) await this.write(photoIds, personKeyword(name, this.formOf(person)));
        });
      }
    } else {
      rest.push(...fresh);
    }
    if (this.auto) {
      const grouped = new Set(this.auto.flatMap((g) => g.faces.map(faceKey)));
      await addFaces(this.auto, rest.filter((f) => !grouped.has(faceKey(f))), prefs.threshold, this.pacing);
    }
    await this.refreshView();
  }

  private namedGroups(): Map<number, Group> {
    const byPerson = new Map<number, FaceRef[]>();
    for (const [photoId, p] of this.photos) {
      p.faces.forEach((f, index) => {
        if (f.person) byPerson.set(f.person, [...(byPerson.get(f.person) ?? []), { photoId, index, embedding: f.embedding }]);
      });
    }
    const groups = new Map<number, Group>();
    for (const r of this.table.people) {
      const g = r.name && !r.ignored ? groupOf(byPerson.get(r.id) ?? []) : null;
      if (g) groups.set(r.id, g);
    }
    return groups;
  }

  /** Puts faces with a person and keeps it with their photos. */
  private pin(faces: readonly Pick<FaceRef, "photoId" | "index">[], person: number): void {
    const touched = new Set<string>();
    for (const r of faces) {
      const f = this.photos.get(r.photoId)?.faces[r.index];
      if (f) {
        f.person = person;
        touched.add(r.photoId);
      }
    }
    for (const id of touched) {
      // An earlier face has done its work once one in the photo has its person.
      const faces = this.photos.get(id)?.faces ?? [];
      const here = new Set(faces.filter((f) => !f.earlier).map((f) => f.person));
      for (const f of faces) if (f.earlier && here.has(f.person)) f.person = 0;
      this.persist(id);
    }
    // The faces leave their groups by looks; the others stay as they were, not grouped again.
    if (this.auto) this.auto = withoutFaces(this.auto, new Set(faces.map(faceKey)));
  }

  /** Keeps a photo's faces with it, unless Forget has been done since they were
   *  read (in this window or another): then they are let go instead, so a
   *  window that read them before can't bring them back. */
  private persist(id: string): void {
    const kept = this.photos.get(id);
    if (!kept) return;
    if (this.host.loadTable().epoch !== kept.epoch) {
      this.photos.delete(id);
      return;
    }
    this.host.writeData(id, encodePhotoFaces(kept));
  }

  /** Writes a keyword on photos. Where a photo already had it, People didn't
   *  write it there, so only the other photos are recorded as People's. */
  private async write(photoIds: readonly string[], keyword: string): Promise<void> {
    const had = new Set(this.host.photosWith([keyword]));
    const added = photoIds.filter((id) => !had.has(id));
    if (added.length) {
      const known = new Set(this.table.written[keyword] ?? []);
      for (const id of added) known.add(id);
      this.saveTable({ ...this.table, written: { ...this.table.written, [keyword]: [...known] } });
    }
    await this.host.addKeywords([...photoIds], [keyword]);
  }

  /** Takes keywords off photos, and off the record of what People wrote. */
  private async takeOff(photoIds: readonly string[], keywords: readonly string[]): Promise<void> {
    const written = { ...this.table.written };
    for (const k of keywords) {
      const rest = (written[k] ?? []).filter((id) => !photoIds.includes(id));
      if (rest.length) written[k] = rest;
      else delete written[k];
    }
    this.saveTable({ ...this.table, written });
    await this.host.removeKeywords([...photoIds], [...keywords]);
  }

  private snapshot(photoIds: readonly string[]): Snapshot {
    const photos: Snapshot["photos"] = new Map();
    for (const id of photoIds) {
      const faces = this.photos.get(id)?.faces;
      if (faces) photos.set(id, { faces, persons: faces.map((f) => f.person) });
    }
    return { epoch: this.table.epoch, table: this.table, photos };
  }

  /** Puts People's records back as a snapshot had them (on undo and redo of the
   *  command that made the keywords change). Person numbers still only go up. */
  private async putBack(s: Snapshot): Promise<void> {
    if (s.epoch !== this.table.epoch) return;
    this.saveTable({ ...s.table, next: Math.max(s.table.next, this.table.next) });
    for (const [id, { faces, persons }] of s.photos) {
      const kept = this.photos.get(id);
      if (!kept) continue;
      // A photo read again since holds other faces than the snapshot's.
      const then = kept.faces === faces ? faces.map((_, i) => i) : matchFaces(faces.map((f, i) => ({ embedding: f.embedding, person: persons[i] })), kept.faces, this.host.prefs().threshold);
      then.forEach((was, i) => {
        if (was !== null) kept.faces[i].person = persons[was];
      });
      this.persist(id);
    }
    await this.regroup();
  }

  /** Runs a command that writes keywords and changes people, as one undo step
   *  that puts both back: `photoIds` are the photos whose faces it may change. */
  private async undoable(label: string, photoIds: readonly string[], run: () => Promise<void>): Promise<void> {
    const before = this.snapshot(photoIds);
    let after: Snapshot | null = null;
    await this.host.group(
      label,
      async () => {
        await run();
        after = this.snapshot(photoIds);
      },
      {
        onUndo: () => void this.putBack(before),
        onRedo: () => {
          if (after) void this.putBack(after);
        },
      },
    );
  }

  private saveTable(table: PeopleTable): void {
    this.table = table;
    this.host.saveTable(table);
  }

  /** The groups by looks and the people, made again from the faces kept. */
  regroup(): Promise<void> {
    this.auto = null;
    return this.refreshView();
  }

  /** Makes the view again. The groups by looks are made in turns, so the window
   *  is never held; a request made meanwhile takes this one's place. */
  async refreshView(): Promise<void> {
    const generation = ++this.generation;
    const prefs = this.host.prefs();
    const live = new Set(this.host.photoIds());
    const pinned = new Map<number, FaceRef[]>();
    const loose: FaceRef[] = [];
    const known = new Set(this.table.people.map((p) => p.id));
    let scannedPhotos = 0;
    for (const [photoId, kept] of this.photos) {
      if (!live.has(photoId)) continue;
      scannedPhotos++;
      kept.faces.forEach((f, index) => {
        const ref = { photoId, index, embedding: f.embedding };
        if (f.person && known.has(f.person)) pinned.set(f.person, [...(pinned.get(f.person) ?? []), ref]);
        else if (!f.earlier) loose.push(ref);
      });
    }
    const made = this.auto ?? (await this.cluster(loose, prefs.threshold));
    if (generation !== this.generation) return;
    this.auto = made;
    const score = (r: FaceRef) => this.face(r)?.score ?? 0;
    const make = (key: string, person: number | null, name: string | null, ignored: boolean, faces: FaceRef[]): PersonView => {
      const sorted = [...faces].sort((a, b) => score(b) - score(a));
      return { key, person, name, keyword: this.keywordOf(name, person), ignored, faces: sorted, photoIds: unique(sorted.map((f) => f.photoId)) };
    };
    const named: PersonView[] = [];
    const unnamed: PersonView[] = [];
    const ignored: PersonView[] = [];
    for (const r of this.table.people) {
      const faces = pinned.get(r.id);
      if (!faces?.length) continue;
      const v = make(`p${r.id}`, r.id, r.name, r.ignored, faces);
      (r.ignored ? ignored : r.name ? named : unnamed).push(v);
    }
    let hidden = 0;
    for (const g of made) {
      const first = [...g.faces].sort((a, b) => score(b) - score(a))[0];
      const v = make(`a${REF_SEPARATOR}${refKey(first)}`, null, null, false, g.faces);
      if (v.photoIds.length >= prefs.minPhotos) unnamed.push(v);
      else hidden++;
    }
    const unnamedFaces = new Map<string, number>();
    for (const v of unnamed) {
      if (v.person !== null && v.photoIds.length < prefs.minPhotos) continue;
      for (const f of v.faces) unnamedFaces.set(f.photoId, (unnamedFaces.get(f.photoId) ?? 0) + 1);
    }
    named.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
    unnamed.sort((a, b) => b.photoIds.length - a.photoIds.length || b.faces.length - a.faces.length);
    ignored.sort((a, b) => b.faces.length - a.faces.length);
    this.view = { named, unnamed, ignored, hidden, unnamedFaces, scannedPhotos };
    this.changed(this.view);
  }

  private find(key: string): PersonView | undefined {
    return [...this.view.named, ...this.view.unnamed, ...this.view.ignored].find((v) => v.key === key);
  }

  /** The form a person's keyword is written in: the one it was written in, or
   *  today's preference for one with no record yet. */
  private formOf(person: number | null): KeywordForm {
    return this.table.people.find((p) => p.id === person)?.form ?? this.host.prefs().keywordForm;
  }

  /** The keyword each of a person's photos carries. */
  private keywordOf(name: string | null, person: number | null): string | null {
    return name ? personKeyword(name, this.formOf(person)) : null;
  }

  /** Names a person or a group. A name someone already has joins that person. */
  async name(key: string, name: string): Promise<void> {
    if (await this.stale()) return;
    const view = this.find(key);
    const wanted = name.trim();
    if (!view || !wanted || view.name === wanted) return;
    const same = findByName(this.table, wanted);
    if (same && same.id !== view.person) {
      const target = this.view.named.find((v) => v.person === same.id);
      if (target) return this.merge(key, target.key);
    }
    const old = view.keyword;
    const form = same?.form ?? this.host.prefs().keywordForm;
    const next = personKeyword(wanted, form);
    const label = view.name === null ? `naming of “${wanted}”` : `rename of “${view.name}” to “${wanted}”`;
    await this.undoable(label, view.photoIds, async () => {
      if (same && same.id !== view.person) {
        // Someone of that name is in another project: these faces are theirs too.
        this.pin(view.faces, same.id);
      } else if (view.person === null) {
        const made = addPerson(this.table, { name: wanted, ignored: false, form });
        this.saveTable(made.table);
        this.pin(view.faces, made.id);
      } else {
        this.saveTable(updatePerson(this.table, view.person, { name: wanted, form }));
      }
      if (old && old !== next) await this.takeOff(view.photoIds, [old]);
      if (next) await this.write(view.photoIds, next);
    });
    await this.refreshView();
  }

  /** Takes a person's name off: their keyword leaves their photos, and they are
   *  an unnamed person again, kept together. */
  async unname(key: string): Promise<void> {
    if (await this.stale()) return;
    const view = this.find(key);
    if (!view || view.person === null || view.name === null) return;
    const keyword = view.keyword;
    await this.undoable(`removal of the name “${view.name}”`, view.photoIds, async () => {
      this.saveTable(updatePerson(this.table, view.person ?? 0, { name: null }));
      if (keyword) await this.takeOff(view.photoIds, [keyword]);
    });
    await this.refreshView();
  }

  /** Forgets every face kept with a photo, and everyone named, merged or set
   *  aside. The table's epoch changes, so face data in any other project, or held
   *  by another window, is ignored and deleted wherever it is found; person
   *  numbers go on from where they were, so none is ever used for two people.
   *  With `keywords`, the keywords the names wrote leave their photos too (one
   *  undo step); the faces and names can't be had back but by scanning again. */
  async forgetAll(opts: { keywords: boolean }): Promise<void> {
    if (this.scanning) throw new Error("People is scanning: stop it first.");
    const written = this.table.written;
    if (opts.keywords) {
      await this.host.group("removal of the People keywords", async () => {
        for (const [keyword, ids] of Object.entries(written)) await this.host.removeKeywords(ids, [keyword]);
      });
    }
    this.saveTable({ next: Math.max(this.table.next, this.host.loadTable().next), epoch: newEpoch(), written: opts.keywords ? {} : written, people: [] });
    for (const id of unique([...this.host.photoIds(), ...this.photos.keys()])) this.host.writeData(id, null);
    this.photos.clear();
    this.checked.clear();
    await this.regroup();
  }

  /** Joins `fromKey`'s faces to `intoKey`'s person. */
  async merge(fromKey: string, intoKey: string): Promise<void> {
    if (await this.stale()) return;
    const from = this.find(fromKey);
    const into = this.find(intoKey);
    if (!from || !into || from.key === into.key) return;
    const label = `merge of “${from.name ?? "an unnamed person"}” into “${into.name ?? "an unnamed person"}”`;
    await this.undoable(label, unique([...from.photoIds, ...into.photoIds]), async () => {
      let table = this.table;
      let person = into.person ?? from.person;
      const name = into.name ?? from.name;
      if (person === null) {
        const made = addPerson(table, { name, ignored: false, form: this.host.prefs().keywordForm });
        table = made.table;
        person = made.id;
      } else if (name !== null && (person === into.person ? into.name : from.name) === null) {
        table = updatePerson(table, person, { name });
      }
      // A merge brings a set-aside person back: two people who are one can't be hidden.
      table = updatePerson(table, person, { ignored: false });
      for (const v of [from, into]) if (v.person !== null && v.person !== person) table = removePerson(table, v.person);
      this.saveTable(table);
      this.pin([...from.faces, ...into.faces], person);
      const kept = table.people.find((p) => p.id === person);
      const wanted = name ? personKeyword(name, kept?.form ?? this.host.prefs().keywordForm) : null;
      for (const v of [from, into]) if (v.keyword && v.keyword !== wanted) await this.takeOff(v.photoIds, [v.keyword]);
      if (wanted) await this.write(unique([...from.photoIds, ...into.photoIds]), wanted);
    });
    await this.refreshView();
  }

  /** Takes one face out of its person or group, on its own and unnamed; one from
   *  before the photo's file changed goes for good. A person's keyword leaves the
   *  photo unless another of its faces is theirs. */
  async removeFace(ref: Pick<FaceRef, "photoId" | "index">): Promise<void> {
    if (await this.stale()) return;
    const view = [...this.view.named, ...this.view.unnamed, ...this.view.ignored].find((v) =>
      v.faces.some((f) => f.photoId === ref.photoId && f.index === ref.index),
    );
    if (!view) return;
    const stays = view.faces.some((f) => f.photoId === ref.photoId && f.index !== ref.index);
    const keyword = view.keyword;
    await this.undoable(`removal of a face from ${view.name ? `“${view.name}”` : "an unnamed person"}`, [ref.photoId], async () => {
      if (this.face(ref)?.earlier) {
        this.pin([ref], 0);
      } else {
        const made = addPerson(this.table, { name: null, ignored: false });
        this.saveTable(made.table);
        this.pin([ref], made.id);
      }
      if (keyword && !stays) await this.takeOff([ref.photoId], [keyword]);
    });
    await this.refreshView();
  }

  /** Sets an unnamed person or group aside: out of the list and the badge. */
  async ignore(key: string): Promise<void> {
    if (await this.stale()) return;
    const view = this.find(key);
    if (!view || view.name !== null) return;
    if (view.person === null) {
      const made = addPerson(this.table, { name: null, ignored: true });
      this.saveTable(made.table);
      this.pin(view.faces, made.id);
    } else {
      this.saveTable(updatePerson(this.table, view.person, { ignored: true }));
    }
    await this.refreshView();
  }

  async restore(key: string): Promise<void> {
    if (await this.stale()) return;
    const view = this.find(key);
    if (!view || view.person === null) return;
    this.saveTable(updatePerson(this.table, view.person, { ignored: false }));
    await this.refreshView();
  }

  /** Reads a table changed by another window. */
  async reloadTable(): Promise<void> {
    const next = this.host.loadTable();
    if (JSON.stringify(next) === JSON.stringify(this.table)) return;
    const forgotten = next.epoch !== this.table.epoch;
    this.table = this.withEpoch(next);
    if (forgotten) {
      // Another window forgot everything: let go of what this one read, so it can't write it back.
      this.photos.clear();
      this.checked.clear();
      await this.sync();
      return;
    }
    await this.regroup();
  }

  dispose(): void {
    this.engine.dispose();
  }
}
