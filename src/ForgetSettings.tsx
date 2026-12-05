// People, a Safelight extension (GPL-3.0-or-later).
// Preferences ▸ Extensions ▸ People, face data: the one action that deletes what
// People has learned, asked in core's own choice dialogue.

import { forgetFaceData } from "./actions";
import { React, api } from "./rt";
import { PREF_FIELDS } from "./prefs";
import type { SettingsField } from "./safelight";

export const FORGET_TIPS = {
  open: "Delete the faces, pictures and descriptions kept with photos, and everyone named, merged or set aside. In this project they go now; in any other project they are ignored and deleted the next time it is opened. Your photos are untouched.",
  keywords: "Also take the People keywords off the photos they were written on. Keywords you added yourself stay.",
} as const;

/** Asks in core's own choice dialogue: forget the faces, or the faces and the
 *  keywords People wrote. The last choice is the default, so it is the safer one. */
export async function askToForget(): Promise<void> {
  const answer = await api.ui.choiceDialog({
    title: "Forget all face data",
    message: [
      "People's faces and names will be deleted in this project now, and in any other project the next time it is opened, so they can't come back from there. This can't be undone; scanning the photos again finds the faces again.",
      "",
      "The keywords People wrote on photos can come off too. Keywords you added yourself stay.",
    ].join("\n"),
    choices: [
      { value: "faces-and-keywords", label: "Forget faces and keywords", danger: true },
      { value: "faces", label: "Forget faces", danger: true },
    ],
  });
  if (answer) await forgetFaceData(answer === "faces-and-keywords");
}

/** Preferences ▸ Extensions ▸ People: the preferences, then face data. One
 *  contribution holds both, since Safelight keeps one settings section per
 *  extension; the fields are drawn here, with the kit, as Safelight's own
 *  would be. */
export function PeoplePreferences() {
  const { Button, Field, NumberInput, Section, Select, Toggle } = api.ui;
  const [, redraw] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => api.settings.onChange(() => redraw()), []);
  const control = (f: SettingsField) => {
    const set = (v: unknown) => api.settings.set(f.key, v);
    switch (f.type) {
      case "boolean":
        return <Toggle checked={api.settings.get<boolean>(f.key, f.default)} onChange={set} ariaLabel={f.label} />;
      case "number":
        return (
          <NumberInput
            value={api.settings.get<number>(f.key, f.default)}
            onChange={set}
            {...(f.min !== undefined ? { min: f.min } : {})}
            {...(f.max !== undefined ? { max: f.max } : {})}
            {...(f.step !== undefined ? { step: f.step } : {})}
            aria-label={f.label}
          />
        );
      case "select":
        return <Select value={api.settings.get<string>(f.key, f.default)} onChange={set} options={f.options} ariaLabel={f.label} />;
      default:
        return null;
    }
  };
  return (
    <>
      {PREF_FIELDS.map((f) => (
        <Field key={f.key} label={f.label} {...(f.hint ? { hint: f.hint } : {})}>
          {control(f)}
        </Field>
      ))}
      <Section title="Face data">
        <Button variant="danger" title={FORGET_TIPS.open} onClick={() => void askToForget()}>
          Forget all face data…
        </Button>
      </Section>
    </>
  );
}
