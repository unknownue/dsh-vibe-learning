import React from "react";

import type { Translate } from "./locale";

/** Route prefix the Host serves the learning app on. */
export const APP_BASE = "/dsh-vibe-learning";

/** localStorage key: the learner chose the window, or the iframe proved blocked. */
const WINDOW_KEY = "dsh-vibe-learning:window";
const LOAD_TIMEOUT_MS = 8000;

type Theme = "dark" | "light";

/**
 * Shell design tokens to the page's own palette variables.
 *
 * A panel should not carry its own skin: the learning page's dark palette was
 * tuned for a standalone browser and reads as a flat black hole next to the
 * shell's layered surfaces. Only surfaces, text and rules are bridged — the
 * page's accent, marker and relation colours are part of the answer design and
 * stay as the author set them.
 */
const PALETTE_MAP: ReadonlyArray<readonly [pageVariable: string, shellToken: string]> = [
  ["--paper", "--dsw-alias-bg-base"],
  ["--sheet", "--dsw-alias-bg-layer-1"],
  ["--code-bg", "--dsw-alias-bg-layer-2"],
  ["--ink", "--dsw-alias-label-primary"],
  ["--ink-2", "--dsw-alias-label-secondary"],
  ["--ink-3", "--dsw-alias-label-tertiary"],
  ["--rule", "--dsw-alias-border-l2"],
];

function themeNow(): Theme {
  return document.body?.hasAttribute("data-ds-dark-theme") === true ? "dark" : "light";
}

/** The shell's resolved palette for this panel, empty for any token it does not define. */
function shellPalette(): Record<string, string> {
  const host = getComputedStyle(document.body ?? document.documentElement);
  const root = getComputedStyle(document.documentElement);
  const read = (name: string): string => {
    const value = host.getPropertyValue(name).trim();
    return value !== "" ? value : root.getPropertyValue(name).trim();
  };
  const out: Record<string, string> = {};
  for (const [pageVariable, shellToken] of PALETTE_MAP) {
    const value = read(shellToken);
    if (value !== "") out[pageVariable] = value;
  }
  return out;
}

function readWindowPreference(): boolean {
  try {
    return window.localStorage.getItem(WINDOW_KEY) === "1";
  } catch {
    return false;
  }
}

function writeWindowPreference(value: boolean): void {
  try {
    if (value) window.localStorage.setItem(WINDOW_KEY, "1");
    else window.localStorage.removeItem(WINDOW_KEY);
  } catch {
    /* a locked storage is not worth an error */
  }
}

/**
 * Ask the Host whether this composition wants the page embedded at all.
 * A failure is not fatal: the iframe is still the better first attempt.
 */
async function hostEmbedMode(): Promise<"iframe" | "window"> {
  try {
    const response = await fetch(`${APP_BASE}/api/home`, { cache: "no-store" });
    if (!response.ok) return "iframe";
    const payload = (await response.json()) as { embed?: unknown };
    return payload.embed === "window" ? "window" : "iframe";
  } catch {
    return "iframe";
  }
}

export function Panel(props: { t: Translate }): React.ReactElement {
  const { t } = props;
  const [theme, setTheme] = React.useState<Theme>(themeNow);
  const [paletteRev, setPaletteRev] = React.useState(0);
  const [mode, setMode] = React.useState<"checking" | "iframe" | "window">("checking");
  const [failed, setFailed] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const frame = React.useRef<HTMLIFrameElement | null>(null);
  const loadTimer = React.useRef<number | undefined>(undefined);
  const loaded = React.useRef(false);

  // Follow the shell theme without reloading the page: the page listens for the
  // message and swaps its palette in place, so a mid-answer page keeps its state.
  React.useEffect(() => {
    // The skin and the theme both arrive as attributes on body/documentElement:
    // re-read the palette whenever either changes.
    const observer = new MutationObserver(() => {
      setTheme(themeNow());
      setPaletteRev((value) => value + 1);
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ["data-ds-dark-theme"] });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme", "data-ds-dark-theme"] });
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    let alive = true;
    void hostEmbedMode().then((decided) => {
      if (!alive) return;
      setMode(readWindowPreference() ? "window" : decided);
    });
    return () => {
      alive = false;
    };
  }, []);

  React.useEffect(() => {
    if (mode !== "iframe") return undefined;
    setFailed(false);
    // The budget covers "the frame never loaded at all". Every navigation inside
    // the frame fires onLoad and clears it, so a slow answer can never be
    // mistaken for a blocked embed.
    // `loaded` guards the race where a cached document fires onLoad before this
    // effect creates the timer. It is reset by the retry path, never here: this
    // effect may run after the frame already loaded.
    loadTimer.current = window.setTimeout(() => {
      if (!loaded.current) setFailed(true);
    }, LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(loadTimer.current);
  }, [mode, attempt]);

  /** Hand the shell theme to the frame without touching its URL (no reload). */
  const postTheme = React.useCallback((value: Theme): void => {
    const target = frame.current?.contentWindow;
    if (target === null || target === undefined) return;
    try {
      // "*" on purpose: the shell page can live under a custom scheme whose origin is opaque.
      target.postMessage({ type: "dsh-vibe-learning:theme", theme: value }, "*");
      target.postMessage({ type: "dsh-vibe-learning:palette", theme: value, vars: shellPalette() }, "*");
    } catch {
      /* the frame may still be on about:blank */
    }
  }, []);

  const markLoaded = (): void => {
    loaded.current = true;
    window.clearTimeout(loadTimer.current);
    setFailed(false);
    // The frame navigates inside the app (project page, notes, retell): every new
    // document starts from the query theme, so re-send the current one.
    postTheme(theme);
    // A message sent while the document was still parsing can be dropped; the
    // shell palette is small, so a couple of late repeats are cheap and make the
    // hand-off reliable.
    for (const delay of [150, 600]) window.setTimeout(() => postTheme(theme), delay);
  };

  React.useEffect(() => {
    if (mode !== "iframe" || failed) return;
    postTheme(theme);
  }, [mode, failed, theme, attempt, paletteRev, postTheme]);

  const openWindow = (): void => {
    window.open(`${APP_BASE}/?theme=${theme}`, "dsh-vibe-learning");
  };

  const useIframe = (): void => {
    writeWindowPreference(false);
    loaded.current = false;
    setMode("iframe");
    setAttempt((value) => value + 1);
  };

  const fallback = failed || mode === "window";

  return (
    <div className="dvl-root">
      {fallback ? (
        <div className="dvl-fallback">
          <div className="dvl-fallback-title">{t("frame.failed")}</div>
          <div className="dvl-fallback-hint">{t("frame.failedHint")}</div>
          <div className="dvl-fallback-actions">
            <button type="button" className="dvl-btn dvl-btn-solid" onClick={openWindow}>
              {t("frame.openWindow")}
            </button>
            {mode === "window" ? null : (
              <button type="button" className="dvl-btn" onClick={useIframe}>
                {t("frame.retry")}
              </button>
            )}
          </div>
        </div>
      ) : (
        <iframe
          key={attempt}
          ref={frame}
          className="dvl-frame"
          title={t("frame.title")}
          src={`${APP_BASE}/?theme=${theme}`}
          onLoad={markLoaded}
          onError={() => setFailed(true)}
          allow="clipboard-write"
        />
      )}
    </div>
  );
}
