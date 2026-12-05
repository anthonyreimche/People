// People, a Safelight extension (GPL-3.0-or-later).
// What the panel does over the people and the app: scanning with its notice
// and cancel, downloading the models, the grid filter, and the pictures.

import { gridFilter } from "./filter";
import { downloadModels, modelsReady, type ModelFiles } from "./models";
import type { People } from "./people";
import { api } from "./rt";
import type { NoticeHandle } from "./safelight";
import { ui } from "./store";

export interface Running {
  people: People;
  models: ModelFiles;
}

let current: Running | null = null;
let abort: AbortController | null = null;
const pictures = new Map<string, string>();

export function attach(running: Running): void {
  current = running;
}

export function detach(): void {
  abort?.abort();
  abort = null;
  current = null;
  releasePictures();
}

/** Lets go of the face pictures made so far: they are of faces no longer kept. */
export function releasePictures(): void {
  for (const url of pictures.values()) URL.revokeObjectURL(url);
  pictures.clear();
}

/** Forgets everything kept (see People.forgetAll) and says how it went. */
export async function forgetFaceData(keywords: boolean): Promise<void> {
  const run = current;
  if (!run) return;
  try {
    await run.people.forgetAll({ keywords });
    releasePictures();
    ui().setState({ selected: [], focus: null, mergeFrom: null, error: null });
    api.ui.notify({ message: keywords ? "Forgot all face data and removed the People keywords." : "Forgot all face data.", tone: "success" });
  } catch (e) {
    api.ui.notify({ message: message(e), tone: "error" });
  }
}

export function running(): Running | null {
  return current;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The small picture of a face as an object URL, made once. */
export function pictureUrl(people: People, ref: { photoId: string; index: number }): string | undefined {
  const key = `${ref.photoId}:${ref.index}`;
  const known = pictures.get(key);
  if (known) return known;
  const face = people.face(ref);
  if (!face || face.picture.length === 0) return undefined;
  const url = URL.createObjectURL(new Blob([face.picture.slice()], { type: "image/jpeg" }));
  pictures.set(key, url);
  return url;
}

/** A JPEG of a square RGBA picture, as the browser makes one. */
export async function encodePicture(rgba: Uint8ClampedArray, size: number): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("A face's picture couldn't be made.");
  context.putImageData(new ImageData(new Uint8ClampedArray(rgba), size, size), 0, 0);
  const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
  return new Uint8Array(await blob.arrayBuffer());
}

/** Reads the faces of the photos, downloading the models first when they
 *  aren't kept: the person's click on Scan is their consent. Progress and
 *  Cancel are in a notice, as well as the panel. */
export async function scanPhotos(ids: readonly string[]): Promise<void> {
  const run = current;
  const state = ui();
  if (!run || state.getState().scanning || ids.length === 0) return;
  const controller = new AbortController();
  abort = controller;
  state.setState({ scanning: true, done: 0, total: ids.length, faces: 0, error: null });
  let notice: NoticeHandle | null = null;
  const cancel = { label: "Cancel", run: () => controller.abort() };
  try {
    notice = api.ui.notify({ message: "Reading faces", progress: 0, action: cancel });
    if (!(await modelsReady(run.models))) {
      state.setState({ download: 0 });
      notice.update({ message: "Downloading the face models (about 10 MB, once)", progress: 0 });
      await downloadModels(
        run.models,
        (download) => {
          state.setState({ download });
          notice?.update({ progress: download });
        },
        controller.signal,
      );
      state.setState({ download: null });
    }
    notice.update({ message: `Reading faces in ${plural(ids.length, "photo")}`, progress: 0 });
    const summary = await run.people.scan(ids, {
      signal: controller.signal,
      onProgress: (p) => {
        state.setState({ done: p.done, total: p.total, faces: p.faces });
        notice?.update({ message: `Reading faces: ${p.done} of ${p.total}, ${plural(p.faces, "face")} found`, progress: p.done / p.total });
      },
    });
    const text = summary.cancelled
      ? `Stopped after ${plural(summary.scanned, "photo")}: ${plural(summary.faces, "face")} found.`
      : summary.failed > 0
        ? `Read ${plural(summary.scanned, "photo")}, ${plural(summary.faces, "face")} found. ${plural(summary.failed, "photo")} couldn't be read: ${summary.firstError ?? "unknown reason"}`
        : summary.scanned === 0
          ? "Those photos have been scanned already."
          : `Read ${plural(summary.scanned, "photo")}: ${plural(summary.faces, "face")} found.`;
    notice.update({ message: text, tone: summary.failed > 0 ? "warning" : "success", progress: null, action: null });
  } catch (e) {
    if (controller.signal.aborted) {
      notice?.update({ message: "Stopped.", tone: "info", progress: null, action: null });
    } else {
      state.setState({ error: message(e) });
      notice?.update({ message: message(e), tone: "error", progress: null, action: null });
    }
    run.people.regroup();
  } finally {
    state.setState({ scanning: false, download: null });
    if (abort === controller) abort = null;
  }
}

export function cancelScan(): void {
  abort?.abort();
}

/** Registers the grid filter for the rows chosen, or an inactive one for none. */
export function applyFilter(): void {
  const { selected, view } = ui().getState();
  const rows = [...view.named, ...view.unnamed, ...view.ignored].filter((v) => selected.includes(v.key));
  const keywords = rows.flatMap((v) => (v.keyword ? [v.keyword] : []));
  const photoIds = new Set(rows.filter((v) => v.keyword === null).flatMap((v) => v.photoIds));
  api.registerGridFilter(gridFilter({ keywords, photoIds }, clearSelection));
}

export function clearSelection(): void {
  ui().setState({ selected: [] });
  applyFilter();
}

export function toggleSelected(key: string): void {
  const { selected } = ui().getState();
  ui().setState({
    selected: selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key],
    focus: key,
  });
  applyFilter();
}
