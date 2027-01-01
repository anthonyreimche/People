// People, a Safelight extension (GPL-3.0-or-later).
// What the panel does over the people and the app: scanning with its notice
// and cancel, downloading the models, the grid filter, and the pictures.

import { PHOTO_DATA_KEY } from "./data/photo-faces";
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
const pictures = new Map<string, { picture: Uint8Array; url: string }>();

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
  for (const { url } of pictures.values()) URL.revokeObjectURL(url);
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
    const { t } = api.i18n;
    api.ui.notify({ message: keywords ? t("Forgot all face data and removed the People keywords.") : t("Forgot all face data."), tone: "success" });
  } catch (e) {
    api.ui.notify({ message: message(e), tone: "error" });
  }
}

/** Takes the faces out of the versions the project's history saved with them, once
 *  the person has agreed in Safelight's own dialogue, and says how it went. */
export async function takeFacesOutOfHistory(): Promise<void> {
  const { t } = api.i18n;
  try {
    const { versions, removed } = await api.develop.removeLocalPhotoDataFromHistory(PHOTO_DATA_KEY);
    if (removed) api.ui.notify({ message: t("Took the faces out of {count} saved versions.", { count: versions }), tone: "success" });
    else if (versions === 0) api.ui.notify({ message: t("No saved version of this project holds faces."), tone: "info" });
  } catch (e) {
    api.ui.notify({ message: message(e), tone: "error" });
  }
}

export function running(): Running | null {
  return current;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The small picture of a face as an object URL, made once, and again when the
 *  photo's faces are read again. */
export function pictureUrl(people: People, ref: { photoId: string; index: number }): string | undefined {
  const key = `${ref.photoId}:${ref.index}`;
  const picture = people.face(ref)?.picture;
  if (!picture?.length) return undefined;
  const known = pictures.get(key);
  if (known?.picture === picture) return known.url;
  if (known) URL.revokeObjectURL(known.url);
  const url = URL.createObjectURL(new Blob([picture.slice()], { type: "image/jpeg" }));
  pictures.set(key, { picture, url });
  return url;
}

/** A JPEG of a square RGBA picture, as the browser makes one. */
export async function encodePicture(rgba: Uint8ClampedArray, size: number): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext("2d");
  if (!context) throw new Error(api.i18n.t("A face's picture couldn't be made."));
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
  const { t } = api.i18n;
  const cancel = { label: t("Cancel"), run: () => controller.abort() };
  try {
    notice = api.ui.notify({ message: t("Reading faces"), progress: 0, action: cancel });
    if (!(await modelsReady(run.models))) {
      state.setState({ download: 0 });
      notice.update({ message: t("Downloading the face models (about 10 MB, once)"), progress: 0 });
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
    notice.update({ message: t("Reading faces in {count} photos", { count: ids.length }), progress: 0 });
    const summary = await run.people.scan(ids, {
      signal: controller.signal,
      onProgress: (p) => {
        state.setState({ done: p.done, total: p.total, faces: p.faces });
        notice?.update({ message: t("Reading faces: {done} of {total}, {count} faces found", { done: p.done, total: p.total, count: p.faces }), progress: p.done / p.total });
      },
    });
    // Each sentence has one count its words agree with; another count goes in
    // as a whole noun phrase.
    const photos = t("{count} photos", { count: summary.scanned });
    const text = summary.cancelled
      ? t("Stopped after {photos}: {count} faces found.", { photos, count: summary.faces })
      : summary.failed > 0
        ? [
            t("Read {photos}, {count} faces found.", { photos, count: summary.faces }),
            t("{count} photos couldn't be read: {reason}", { count: summary.failed, reason: summary.firstError ?? t("unknown reason") }),
          ].join(" ")
        : summary.scanned === 0
          ? t("Those photos have been scanned already.")
          : t("Read {photos}: {count} faces found.", { photos, count: summary.faces });
    const kept = summary.unmatched.length > 0 ? [t("Names kept on changed photos without a clear match: {names}.", { names: summary.unmatched.join(", ") })] : [];
    notice.update({ message: [text, ...kept].join(" "), tone: summary.failed > 0 || kept.length > 0 ? "warning" : "success", progress: null, action: null });
  } catch (e) {
    if (controller.signal.aborted) {
      notice?.update({ message: t("Stopped."), tone: "info", progress: null, action: null });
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
