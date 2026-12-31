// People, a Safelight extension (GPL-3.0-or-later).
//
// Finds the faces in the person's photos (YuNet and SFace, run in the window
// on WebAssembly), groups the ones that look alike, and writes a person's name
// as a keyword on every photo they are in. Registers the Library panel, the
// grid filter by person, the optional marker on thumbnails and the preferences.

import { UnnamedBadge } from "./Badge";
import { PeoplePreferences } from "./ForgetSettings";
import { applyFilter, attach, detach, encodePicture, scanPhotos } from "./actions";
import { PHOTO_DATA_KEY } from "./data/photo-faces";
import { workerClusterer } from "./cluster-engine";
import { WorkerEngine } from "./faces/engine";
import { modelFiles } from "./models";
import { People, type PeopleHost } from "./people";
import { PeoplePanel, peopleCss } from "./Panel";
import { PREF_FIELDS, readPrefs } from "./prefs";
import { initRuntime } from "./rt";
import type { CatalogPhoto, SafelightAPI } from "./safelight";
import { resetUi, ui } from "./store";
import { TABLE_KEY, parseTable } from "./table";
import { ImportQueue } from "./watch";

export const PANEL_ID = "people.panel";
export const STYLESHEET_ID = "people.styles";
export const BADGE_ID = "people.unnamed";
export const MENU_ID = "people.scan";

/** The longest side of the frame a photo is read at. */
const FRAME_EDGE = 2048;
const IMPORT_DELAY_MS = 2_000;
const SYNC_DELAY_MS = 400;
/** A photo imported this long before the extension started still counts as new. */
const IMPORT_GRACE_MS = 60_000;

let running: People | null = null;
let grouping: ReturnType<typeof workerClusterer> | null = null;
let stops: (() => void)[] = [];

/** What Safelight 3.3.1 adds; older ones can't tell a photo's file was saved again. */
interface Contents {
  contentsRevision?(photo: CatalogPhoto): string | undefined;
}

export function hostFor(host: SafelightAPI): PeopleHost {
  const catalog = () => host.stores.useCatalogStore.getState();
  let byId: { photos: readonly CatalogPhoto[]; map: Map<string, CatalogPhoto> } | null = null;
  const photo = (id: string): CatalogPhoto | undefined => {
    const { photos } = catalog();
    if (byId?.photos !== photos) byId = { photos, map: new Map(photos.map((p) => [p.id, p])) };
    return byId.map.get(id);
  };
  return {
    photoIds: () => catalog().photos.map((p) => p.id),
    contentsRevision: (id) => {
      const known = photo(id);
      const contents: SafelightAPI["catalog"] & Contents = host.catalog;
      return known && contents.contentsRevision?.(known);
    },
    readData: (id) => host.develop.getPhotoData(PHOTO_DATA_KEY, id),
    writeData: (id, bytes) => host.develop.putPhotoData(PHOTO_DATA_KEY, bytes, id),
    frame: async (id) => {
      // The photo's own look: its stored one, or this build's fresh defaults (as-shot white
      // balance) for a photo never edited.
      const look = await host.catalog.getLook(id);
      const frame = await host.develop.renderPhotoFloatFrame(id, look.params, { point: "mask", maxEdge: FRAME_EDGE, paramBag: look.paramBag });
      return frame ? { data: frame.data, width: frame.width, height: frame.height } : null;
    },
    encodePicture,
    group: (label, run, hooks) => host.catalog.groupUndo(label, run, hooks),
    addKeywords: (ids, keywords) => catalog().addKeywords(ids, keywords),
    removeKeywords: (ids, keywords) => catalog().removeKeywords(ids, keywords),
    photosWith: (keywords) => catalog().photos.filter((p) => p.keywords.some((k) => keywords.includes(k))).map((p) => p.id),
    loadTable: () => parseTable(host.settings.get<unknown>(TABLE_KEY, null)),
    saveTable: (table) => host.settings.set(TABLE_KEY, table),
    prefs: () => readPrefs((key, fallback) => host.settings.get(key, fallback)),
  };
}

function debounced(run: () => void, ms: number): { call(): void; cancel(): void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    call() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => ((timer = null), run()), ms);
    },
    cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

export function activate(host: SafelightAPI): void {
  initRuntime(host);
  running?.dispose();
  const state = ui();
  const files = modelFiles(host.network);
  const engine = new WorkerEngine({
    loadModels: async () => ({ detector: await files.detector.load(), recognizer: await files.recognizer.load() }),
  });
  grouping?.dispose();
  const clusterer = workerClusterer();
  grouping = clusterer;
  const people = new People(
    hostFor(host),
    engine,
    (view) => {
      const keys = new Set([...view.named, ...view.unnamed, ...view.ignored].map((v) => v.key));
      const selected = state.getState().selected.filter((k) => keys.has(k));
      const pruned = selected.length !== state.getState().selected.length;
      state.setState({ view, ...(pruned ? { selected } : {}) });
      if (pruned || selected.length) applyFilter();
    },
    undefined,
    clusterer,
  );
  running = people;
  attach({ people, models: files });
  state.setState({ prefs: readPrefs((key, fallback) => host.settings.get(key, fallback)) });

  host.registerStylesheet({ id: STYLESHEET_ID, css: peopleCss(host.ui.tokens) });
  // One section: Safelight keeps one settings contribution per extension, so a second
  // registration would replace the first.
  host.registerSettings({
    title: "People",
    fields: PREF_FIELDS,
    component: PeoplePreferences,
    keywords: ["faces", "face recognition", "keywords", "names", "forget", "delete", "privacy", "remove keywords"],
  });
  host.registerPanel({
    id: PANEL_ID,
    title: "People",
    component: PeoplePanel,
    defaultDock: { module: "library", direction: "left", order: 3, width: 240 },
    modules: ["library"],
  });
  host.registerThumbnailBadge({ id: BADGE_ID, component: UnnamedBadge, order: 120 });
  host.registerGridMenuItem({
    id: MENU_ID,
    label: (ids) => (ids.length === 1 ? host.i18n.t("Scan for faces") : host.i18n.t("Scan {count} photos for faces", { count: ids.length })),
    order: 120,
    onClick: (ids) => void scanPhotos(ids),
  });
  applyFilter();

  const sync = debounced(() => void people.sync(), SYNC_DELAY_MS);
  const queue = new ImportQueue(
    host.stores.useCatalogStore.getState().photos.map((p) => p.id),
    Date.now() - IMPORT_GRACE_MS,
  );
  const pending: string[] = [];
  const flush = debounced(() => {
    if (state.getState().scanning) return flush.call();
    const ids = pending.splice(0);
    if (ids.length) void scanPhotos(ids);
  }, IMPORT_DELAY_MS);
  stops = [
    sync.cancel,
    flush.cancel,
    host.stores.useCatalogStore.subscribe((s, prev) => {
      if (s.photos === prev.photos) return;
      sync.call();
      const ready = queue.update(s.photos, state.getState().prefs.scanOnImport);
      if (ready.length) {
        pending.push(...ready);
        flush.call();
      }
    }),
    host.settings.onChange((key) => {
      if (key === TABLE_KEY) return void people.reloadTable();
      const before = state.getState().prefs;
      const prefs = readPrefs((k, fallback) => host.settings.get(k, fallback));
      state.setState({ prefs });
      if (prefs.threshold !== before.threshold || prefs.minPhotos !== before.minPhotos || prefs.keywordForm !== before.keywordForm) void people.regroup();
    }),
  ];
  void people.sync();
}

/** The host sweeps the panel, filter, badge and menu item after every deactivate. */
export function deactivate(): void {
  for (const stop of stops) stop();
  stops = [];
  running?.dispose();
  running = null;
  grouping?.dispose();
  grouping = null;
  detach();
  resetUi();
}
