import React from "react";

import type { Translate } from "./locale";
import { APP_BASE } from "./Panel";

interface StorageView {
  dataDir: string;
  defaultDataDir: string;
  custom: boolean;
  writable: boolean;
}

interface StorageResult {
  ok: boolean;
  dataDir?: string;
  error?: string;
  migrated?: { from: string; to: string; files: number; bytes: number; warning?: string };
}

interface Notice {
  tone: "ok" | "err";
  text: string;
}

const API = `${APP_BASE}/api/storage-settings`;

/** Windows drive/UNC and POSIX absolute paths; the host rejects anything else too. */
function looksAbsolute(path: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(path) || path.startsWith("\\\\") || path.startsWith("/");
}

function errorText(code: string | undefined, t: Translate): string {
  switch (code) {
    case "not-absolute":
      return t("settings.invalidAbsolute");
    case "unavailable":
      return t("settings.readonly");
    case "not-a-directory":
      return t("settings.notADirectory");
    case "too-long":
      return t("settings.pathTooLong");
    case "target-not-empty":
      return t("settings.targetNotEmpty");
    case "nested":
      return t("settings.nested");
    case "verify-failed":
      return t("settings.verifyFailed");
    default:
      return code ?? "";
  }
}

/**
 * DSH Settings → 学习: where learning data lives.
 *
 * The directory is the plugin row's `dataDir` config. Saving posts to the Host, which edits
 * that config through the profile's config editor; the Host plugin then restarts with the
 * new directory. Old files are not moved automatically — the page says so.
 */
export function SettingsPage(props: { t: Translate; pickDirectory?: () => Promise<string | null> }): React.ReactElement {
  const { t, pickDirectory } = props;
  const [view, setView] = React.useState<StorageView | null>(null);
  const [draft, setDraft] = React.useState("");
  const [failed, setFailed] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [migrate, setMigrate] = React.useState(true);
  const [notice, setNotice] = React.useState<Notice | null>(null);

  const reload = React.useCallback(async (soft: boolean): Promise<void> => {
    if (!soft) {
      setLoading(true);
      setFailed(false);
    }
    try {
      const response = await fetch(API, { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      const data = (await response.json()) as StorageView;
      if (data === null || typeof data !== "object" || typeof data.dataDir !== "string" || typeof data.defaultDataDir !== "string") {
        throw new Error("shape");
      }
      setView(data);
      setDraft(data.dataDir);
      setFailed(false);
    } catch {
      if (!soft) setFailed(true);
    } finally {
      if (!soft) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void reload(false);
  }, [reload]);

  const save = React.useCallback(
    async (value: string): Promise<void> => {
      if (view === null || busy) return;
      const next = value.trim();
      if (next !== "" && !looksAbsolute(next)) {
        setNotice({ tone: "err", text: t("settings.invalidAbsolute") });
        return;
      }
      setBusy(true);
      setNotice(null);
      try {
        const response = await fetch(API, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dataDir: next, migrate }),
        });
        const result = (await response.json()) as StorageResult;
        if (result.ok === true && typeof result.dataDir === "string") {
          const dataDir = result.dataDir;
          setView((old) => (old === null ? old : { ...old, dataDir, custom: dataDir !== old.defaultDataDir }));
          setDraft(dataDir);
          if (result.migrated !== undefined) {
            const suffix = result.migrated.warning !== undefined && result.migrated.warning !== "" ? `（${t("settings.migrateWarning")} ${result.migrated.warning}）` : "";
            setNotice({ tone: "ok", text: `${t("settings.savedMigrated")} ${result.migrated.files} ${t("settings.migratedFiles")}${suffix}` });
          } else {
            setNotice({ tone: "ok", text: t("settings.saved") });
          }
        } else {
          setNotice({ tone: "err", text: `${t("settings.saveFailed")} ${errorText(result.error, t)}`.trim() });
        }
      } catch (error) {
        setNotice({ tone: "err", text: `${t("settings.saveFailed")} ${String((error as Error).message ?? error)}`.trim() });
      } finally {
        setBusy(false);
      }
    },
    [view, busy, migrate, t],
  );

  const choose = React.useCallback(async (): Promise<void> => {
    if (pickDirectory === undefined) return;
    try {
      const picked = await pickDirectory();
      if (typeof picked === "string" && picked !== "") {
        setDraft(picked);
        setNotice(null);
      }
    } catch (error) {
      setNotice({ tone: "err", text: `${t("settings.pickFailed")} ${String((error as Error).message ?? error)}`.trim() });
    }
  }, [pickDirectory, t]);

  const header = (
    <header className="dvl-set-header">
      <h1 className="dvl-set-title">{t("settings.title")}</h1>
      <p className="dvl-set-intro">{t("settings.intro")}</p>
    </header>
  );

  if (loading && view === null) {
    return (
      <section className="dvl-set-page" aria-busy="true">
        {header}
        <p className="dvl-set-note">{t("settings.loading")}</p>
      </section>
    );
  }

  if (failed || view === null) {
    return (
      <section className="dvl-set-page">
        {header}
        <div className="dvl-set-group">
          <p className="dvl-set-note" data-tone="error" role="status">
            {t("settings.loadFailed")}
          </p>
          <div className="dvl-set-actions">
            <button type="button" className="dvl-set-button" onClick={() => void reload(false)}>
              {t("settings.retry")}
            </button>
          </div>
        </div>
      </section>
    );
  }

  const canSave = view.writable && !busy && draft.trim() !== "" && draft.trim() !== view.dataDir;

  return (
    <section className="dvl-set-page">
      {header}
      <div className="dvl-set-group">
        <h2 className="dvl-set-group-title">{t("settings.group")}</h2>
        <div className="dvl-set-field">
          <label className="dvl-set-field-label" htmlFor="dvl-set-dir">
            {t("settings.pathLabel")}
          </label>
          <div className="dvl-set-picker">
            <input
              id="dvl-set-dir"
              className="dvl-set-input"
              type="text"
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                setNotice(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  if (canSave) void save(draft);
                }
              }}
              spellCheck={false}
              autoComplete="off"
              disabled={!view.writable || busy}
              aria-describedby="dvl-set-hint"
            />
            {pickDirectory !== undefined ? (
              <button type="button" className="dvl-set-button" disabled={!view.writable || busy} onClick={() => void choose()}>
                {t("settings.choose")}
              </button>
            ) : null}
          </div>
          <p id="dvl-set-hint" className="dvl-set-field-hint">
            {t("settings.pathHint")}
          </p>
        </div>
        <div className="dvl-set-checkrow">
          <label className="dvl-set-check" htmlFor="dvl-set-migrate">
            <input
              id="dvl-set-migrate"
              type="checkbox"
              checked={migrate}
              onChange={(event) => setMigrate(event.target.checked)}
              disabled={!view.writable || busy}
            />
            <span>{t("settings.migrateLabel")}</span>
          </label>
          <p className="dvl-set-field-hint">{t("settings.migrateHint")}</p>
        </div>
        <dl className="dvl-set-facts">
          <div>
            <dt>{t("settings.current")}</dt>
            <dd>
              <code>{view.dataDir}</code>
              <span className="dvl-set-tag">{view.custom ? t("settings.tagCustom") : t("settings.tagDefault")}</span>
            </dd>
          </div>
          <div>
            <dt>{t("settings.defaultPath")}</dt>
            <dd>
              <code>{view.defaultDataDir}</code>
            </dd>
          </div>
        </dl>
        {!view.writable ? (
          <p className="dvl-set-note" data-tone="error">
            {t("settings.readonly")}
          </p>
        ) : null}
        <div className="dvl-set-actions">
          {view.custom && view.writable ? (
            <button
              type="button"
              className="dvl-set-button"
              disabled={busy}
              onClick={() => {
                setDraft(view.defaultDataDir);
                setNotice(null);
              }}
            >
              {t("settings.useDefault")}
            </button>
          ) : null}
          <button
            type="button"
            className="dvl-set-button"
            data-variant="primary"
            disabled={!canSave}
            onClick={() => void save(draft)}
          >
            {busy ? t("settings.saving") : migrate ? t("settings.saveMigrate") : t("settings.save")}
          </button>
        </div>
        {notice !== null ? (
          <p className="dvl-set-note" data-tone={notice.tone === "ok" ? "status" : "error"} role="status">
            {notice.text}
          </p>
        ) : null}
      </div>
    </section>
  );
}
