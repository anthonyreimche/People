// People, a Safelight extension (GPL-3.0-or-later).
// The Library panel: scan the selected photos, then the people found, named
// by double-clicking a row. Rows are Keywords' list rows; a click filters the
// grid to that person, and the faces of the person last clicked are listed
// below with a way to take a wrong one out.

import { FILTER_ID } from "./filter";
import { cancelScan, pictureUrl, running, scanPhotos, toggleSelected, applyFilter } from "./actions";
import type { PersonView } from "./people";
import { React, api } from "./rt";
import type { UITokens } from "./safelight";
import { ui } from "./store";

const P = "safelight-people";

export const CLASSES = {
  empty: `${P}-empty`,
  root: P,
  scan: `${P}-scan`,
  progress: `${P}-progress`,
  chips: `${P}-chips`,
  face: `${P}-face`,
  faces: `${P}-faces`,
  tile: `${P}-tile`,
  tileImage: `${P}-tile-image`,
  tileRemove: `${P}-tile-remove`,
} as const;

const C = CLASSES;

export const TIPS = {
  scan: "Find the faces in the selected photos and group the ones that look alike. The first time, this downloads the two face models (about 10 MB) and keeps them. Everything is read on this computer.",
  cancel: "Stop after the photo being read.",
  search: "Search the people by name.",
  row: "Click to show this person's photos. Double-click to name them.",
  scanShown: "Scan every photo the grid shows, in the open folder and with its filters on. Photos already scanned are skipped.",
  unname: "Take this name off: its keyword leaves their photos, and they go back to Unnamed, kept together.",
  hidden: "Unnamed people in fewer photos than Preferences ▸ People ▸ Show unnamed people in at least this many photos are left out of the list.",
  showHidden: "Show everyone: sets that preference to 1.",
  merge: "Merge this person into another: click the person they are the same as.",
  ignore: "Set this person aside: they leave the list and the grid marker.",
  restore: "Put this person back in the list.",
  notThis: "Not this person: take this face out of the group.",
} as const;

/** The panel's layout, as plain CSS (the app's Tailwind build never scans an
 *  extension). The text, rows, chips and controls come from core's kit. `:where()`
 *  drops the rules to zero specificity, so a stylesheet of the user's own wins. */
export function peopleCss(t: UITokens): string {
  return `
:where(.${C.empty}) { padding: 0.75rem; }
:where(.${C.root}) { display: flex; flex-direction: column; gap: 0.5rem; padding: 0.75rem; }
:where(.${C.scan}) { display: flex; flex-direction: column; gap: 0.375rem; }
:where(.${C.progress}) { display: flex; flex-direction: column; gap: 0.25rem; }
:where(.${C.chips}) { display: flex; flex-wrap: wrap; gap: 0.25rem; }
:where(.${C.face}) { display: block; width: 1.25rem; height: 1.25rem; border-radius: 3px; object-fit: cover; background: ${t.surface3}; }
:where(.${C.faces}) { display: grid; grid-template-columns: repeat(auto-fill, minmax(3.5rem, 1fr)); gap: 0.25rem; max-height: 14rem; overflow-y: auto; }
:where(.${C.tile}) { position: relative; aspect-ratio: 1; }
:where(.${C.tileImage}) { display: block; width: 100%; height: 100%; border-radius: 3px; object-fit: cover; border: 1px solid ${t.border}; }
:where(.${C.tile} .${C.tileRemove}) { position: absolute; top: 2px; right: 2px; opacity: 0; }
.${C.tile} .${C.tileRemove} { background: ${t.surface0}; }
.${C.tile} .${C.tileRemove}:hover { background: ${t.labelRed}; color: ${t.white}; }
.${C.tile}:hover .${C.tileRemove}, .${C.tile} .${C.tileRemove}:focus-visible { opacity: 1; }
`;
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

const labelOf = (v: PersonView) => v.name ?? "Unnamed";

export function PeoplePanel() {
  const { Button, Text, TextInput, List, ListGroup, ProgressBar, Callout, Section, Badge } = api.ui;
  const state = ui();
  const view = state((s) => s.view);
  const scanning = state((s) => s.scanning);
  const done = state((s) => s.done);
  const total = state((s) => s.total);
  const found = state((s) => s.faces);
  const download = state((s) => s.download);
  const error = state((s) => s.error);
  const selected = state((s) => s.selected);
  const focus = state((s) => s.focus);
  const mergeFrom = state((s) => s.mergeFrom);
  const renaming = state((s) => s.renaming);
  const search = state((s) => s.search);
  const targets = api.catalog.useTargetPhotos();
  const shown = api.catalog.useVisiblePhotos({ without: [FILTER_ID] });
  const run = running();

  const unscanned = React.useMemo(() => (run ? shown.filter((p) => !run.people.isScanned(p.id)) : []), [shown, run, view]);
  const rows = React.useMemo(() => [...view.named, ...view.unnamed, ...view.ignored], [view]);
  const query = search.trim().toLowerCase();
  const matching = (list: PersonView[]) => (query ? list.filter((v) => (v.name ?? "").toLowerCase().includes(query)) : list);
  const focused = rows.find((v) => v.key === focus);
  const merging = rows.find((v) => v.key === mergeFrom);

  const pick = (v: PersonView) => {
    if (merging && merging.key !== v.key) {
      state.setState({ mergeFrom: null });
      void run?.people.merge(merging.key, v.key);
      return;
    }
    toggleSelected(v.key);
  };

  const row = (v: PersonView) => {
    const url = run ? pictureUrl(run.people, v.faces[0]) : undefined;
    const naming = renaming === v.key;
    return (
      <api.ui.ListRow
        key={v.key}
        label={naming && v.name === null ? "" : labelOf(v)}
        detail={v.photoIds.length}
        title={TIPS.row}
        leading={url ? <img className={C.face} src={url} alt="" /> : undefined}
        selected={selected.includes(v.key)}
        current={mergeFrom === v.key}
        dimmed={v.ignored}
        onClick={() => pick(v)}
        renaming={naming}
        onRenamingChange={(open) => state.setState({ renaming: open ? v.key : null })}
        onRename={(name) => void run?.people.name(v.key, name)}
        actions={
          v.ignored
            ? [{ label: "Restore", title: TIPS.restore, onClick: () => void run?.people.restore(v.key) }]
            : [
                { label: "Merge", icon: "⇄", title: TIPS.merge, onClick: () => state.setState({ mergeFrom: v.key }) },
                ...(v.name !== null && v.person !== null ? [{ label: "Remove name", icon: "∅", title: TIPS.unname, onClick: () => void run?.people.unname(v.key) }] : []),
              ]
        }
        {...(!v.ignored && v.name === null ? { onRemove: () => void run?.people.ignore(v.key), removeLabel: TIPS.ignore } : {})}
      />
    );
  };

  const minPhotos = state((s) => s.prefs.minPhotos);
  const hiddenText = `${view.hidden} ${view.hidden === 1 ? "person" : "people"} seen in fewer than ${plural(minPhotos, "photo")}`;
  const hiddenTip = TIPS.hidden;
  const showHidden = (
    <Button size="sm" full title={TIPS.showHidden} onClick={() => api.settings.set("minPhotos", 1)}>
      Show them
    </Button>
  );
  const ignoredShown = matching(view.ignored);
  const namedShown = matching(view.named);
  const unnamedShown = matching(view.unnamed);

  return (
    <div className={C.root}>
      <div className={C.scan}>
        <Button
          full
          disabled={scanning || targets.length === 0}
          title={TIPS.scan}
          onClick={() => void scanPhotos(targets.map((p) => p.id))}
        >
          {targets.length === 0 ? "Scan photos" : `Scan ${plural(targets.length, "photo")}`}
        </Button>
        <Button
          full
          size="sm"
          disabled={scanning || unscanned.length === 0}
          title={TIPS.scanShown}
          onClick={() => void scanPhotos(unscanned.map((p) => p.id))}
        >
          {unscanned.length === 0 ? "Scan all shown" : `Scan all ${plural(unscanned.length, "photo")} shown`}
        </Button>
        {scanning && (
          <div className={C.progress}>
            <ProgressBar
              value={download !== null ? download : total ? done / total : 0}
              label={download !== null ? "Downloading the face models" : "Reading faces"}
            />
            <Text tone="muted">
              {download !== null ? "Downloading the face models" : `${done} of ${total} photos, ${plural(found, "face")}`}
            </Text>
            <Button size="sm" full title={TIPS.cancel} onClick={cancelScan}>
              Cancel
            </Button>
          </div>
        )}
        {error && !scanning && <Callout tone="error" role="alert">{error}</Callout>}
      </div>

      {rows.length === 0 ? (
        <div className={C.scan}>
          <Text tone="muted" title={hiddenTip}>
            {view.hidden > 0 ? hiddenText : view.scannedPhotos > 0 ? "No faces found." : "No faces yet."}
          </Text>
          {view.hidden > 0 && showHidden}
        </div>
      ) : (
        <>
          <TextInput value={search} onChange={(v: string) => state.setState({ search: v })} placeholder="Search people…" aria-label="Search people" title={TIPS.search} />
          {merging && (
            <div className={C.chips}>
              <Badge tone="accent" onRemove={() => state.setState({ mergeFrom: null })} removeLabel="Cancel merge">
                {`Merge ${labelOf(merging)} into…`}
              </Badge>
            </div>
          )}
          <List ariaLabel="People">
            {namedShown.length > 0 && (
              <ListGroup title="People" count={namedShown.length}>
                {namedShown.map(row)}
              </ListGroup>
            )}
            {unnamedShown.length > 0 && (
              <ListGroup title="Unnamed" count={unnamedShown.length}>
                {unnamedShown.map(row)}
              </ListGroup>
            )}
            {ignoredShown.length > 0 && (
              <ListGroup title="Set aside" count={ignoredShown.length} defaultOpen={false}>
                {ignoredShown.map(row)}
              </ListGroup>
            )}
          </List>
          {view.hidden > 0 && (
            <div className={C.scan}>
              <Text tone="muted" title={hiddenTip}>
                {hiddenText}
              </Text>
              {showHidden}
            </div>
          )}
          {selected.length > 0 && (
            <Button size="sm" full onClick={() => (ui().setState({ selected: [] }), applyFilter())}>
              Clear person filter
            </Button>
          )}
          {focused && (
            <Section title={`${labelOf(focused)}: ${plural(focused.faces.length, "face")}`}>
              <div className={C.faces}>
                {focused.faces.slice(0, 120).map((f) => {
                  const url = run ? pictureUrl(run.people, f) : undefined;
                  return (
                    <div className={C.tile} key={`${f.photoId}:${f.index}`}>
                      {url && <img className={C.tileImage} src={url} alt="" />}
                      <Button
                        variant="ghost"
                        size="icon"
                        className={C.tileRemove}
                        title={TIPS.notThis}
                        aria-label={TIPS.notThis}
                        onClick={() => void run?.people.removeFace(f)}
                      >
                        ✕
                      </Button>
                    </div>
                  );
                })}
              </div>
            </Section>
          )}
        </>
      )}
    </div>
  );
}
