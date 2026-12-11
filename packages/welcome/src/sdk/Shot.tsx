/**
 * `<Shot id alt>`: a screenshot figure. Loads `shots/{lang}/{light|dark}/{id}.webp` through the
 * bridge `asset` verb (parent fetch → ArrayBuffer → blob URL in this frame), picking the variant
 * that matches the dashboard mode; falls back to the `en` shot (only `en` ships), then to a
 * labelled placeholder. See change: add-welcome-tutorial (task 3.2, design D3/D8).
 */
import { validateHomeAssetPath } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import { useAssetUrl, useHomeState } from "./hooks";
import { useSdkLabels } from "./labels";

export interface ShotProps {
  /** Manifest id (`[a-z0-9._-]`). */
  id: string;
  alt: string;
  className?: string;
}

/** Candidate asset paths for a shot, best first; invalid ones (bad id) are dropped. */
export function shotPaths(id: string, lang: string, mode: "light" | "dark"): string[] {
  const langs = lang === "en" ? ["en"] : [lang, "en"];
  return langs
    .map((l) => validateHomeAssetPath(`shots/${l}/${mode}/${id}.webp`))
    .filter((p): p is string => p !== null);
}

export function Shot({ id, alt, className }: ShotProps) {
  const { theme, lang } = useHomeState();
  const labels = useSdkLabels();
  const asset = useAssetUrl(shotPaths(id, lang, theme?.mode ?? "dark"));
  const cls = className ? `shot ${className}` : "shot";
  if (asset.status === "ready") {
    return <img className={cls} src={asset.url} alt={alt} data-shot={id} />;
  }
  return (
    <div className={`${cls} shot-placeholder`} role="img" aria-label={alt} data-shot={id} data-shot-state={asset.status}>
      {asset.status === "missing" ? labels.shotMissing(id) : null}
    </div>
  );
}
