// People, a Safelight extension (GPL-3.0-or-later).
// The grid marker for a photo with faces that have no name yet. Off unless the
// person turns it on in Preferences.

import { React, api } from "./rt";
import type { ThumbnailBadgeProps } from "./safelight";
import { ui } from "./store";

export function UnnamedBadge({ photo }: ThumbnailBadgeProps) {
  const on = ui()((s) => s.prefs.badge);
  const count = ui()((s) => s.view.unnamedFaces.get(photo.id) ?? 0);
  const t = api.i18n.useT();
  if (!on || count === 0) return null;
  return <api.components.ThumbnailBadge title={t("{count} faces without a name", { count })}>{`☺ ${count}`}</api.components.ThumbnailBadge>;
}
