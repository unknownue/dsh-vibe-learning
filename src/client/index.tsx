import React from "react";

import styles from "./styles.css";
import { LOCALE_NAMESPACE, registerLocale } from "./locale";
import { Panel } from "./Panel";
import { SettingsPage } from "./SettingsPage";
import { SidebarIcon } from "./SidebarIcon";

const PLUGIN_ID = "dsh-vibe-learning";
const PANEL_ID = "vibe-learning";
const SETTINGS_ID = "dsh-vibe-learning/settings";

/**
 * One directory chooser for the storage setting, resolved at call time.
 *
 * The shell's `ctx.uiWorkspace.pickDirectory()` is what DSH's own directory flows use
 * (native chooser or in-app browse picker); Desktop also exposes `__DSH_DIRECTORY_PICKER__`.
 * With neither, typing the path still works and the button reports that no picker is available.
 */
function pickDirectoryWith(ctx: any): () => Promise<string | null> {
  return async () => {
    const workspace = typeof ctx.get === "function" ? ctx.get("uiWorkspace", false) : undefined;
    if (workspace !== undefined && workspace !== null && typeof workspace.pickDirectory === "function") {
      return (await workspace.pickDirectory()) as string | null;
    }
    const bridge = (globalThis as { __DSH_DIRECTORY_PICKER__?: { pick?: () => Promise<string | null> } }).__DSH_DIRECTORY_PICKER__;
    if (bridge !== undefined && bridge !== null && typeof bridge.pick === "function") {
      return await bridge.pick();
    }
    throw new Error("no directory picker");
  };
}

/** Idempotent, plugin-owned stylesheet injection. */
function ensureStyles(): void {
  if (typeof document === "undefined") return;
  const existing = document.querySelector<HTMLStyleElement>("style[data-dsh-vibe-learning-styles]");
  const style = existing ?? document.createElement("style");
  style.setAttribute("data-plugin", PLUGIN_ID);
  style.setAttribute("data-dsh-vibe-learning-styles", "");
  if (style.textContent !== styles) style.textContent = styles;
  if (existing === null) document.head.appendChild(style);
}

export const inject = ["slots", "locale"];

function apply(ctx: any): void {
  ensureStyles();
  const t = registerLocale(ctx);

  ctx.effect(
    () =>
      ctx.slots.inject("sidebar.panellist", () =>
        ctx.slots.register(
          {
            name: "sidebar.panellist",
            id: PANEL_ID,
            order: 40,
            label: () => t("panel"),
            locale: LOCALE_NAMESPACE,
            registrant: PLUGIN_ID,
          },
          SidebarIcon,
        ),
      ),
    "vibe-learning: sidebar icon",
  );

  ctx.effect(
    () =>
      ctx.slots.inject("main", () =>
        ctx.slots.register(
          {
            name: "main",
            key: PANEL_ID,
            locale: LOCALE_NAMESPACE,
            registrant: PLUGIN_ID,
          },
          function PanelSlot() {
            return <Panel t={t} />;
          },
        ),
      ),
    "vibe-learning: main panel",
  );

  // DSH Settings → 学习：存储位置（学习记录放在哪个文件夹）。页面读写本 bundle 的
  // /dsh-vibe-learning/api/storage-settings；保存走宿主 profile 的 configEditor。
  ctx.effect(
    () =>
      ctx.slots.inject("settings.section", () =>
        ctx.slots.register(
          {
            name: "settings.section",
            id: SETTINGS_ID,
            order: 46,
            label: () => t("settings.nav"),
            locale: LOCALE_NAMESPACE,
            registrant: PLUGIN_ID,
          },
          function SettingsSlot() {
            return <SettingsPage t={t} pickDirectory={pickDirectoryWith(ctx)} />;
          },
        ),
      ),
    "vibe-learning: settings section",
  );

  ctx.effect(
    () =>
      ctx.slots.inject("settings.section.icon", () =>
        ctx.slots.register(
          { name: "settings.section.icon", id: SETTINGS_ID, order: 46, registrant: PLUGIN_ID },
          SidebarIcon,
        ),
      ),
    "vibe-learning: settings section icon",
  );
}

export { apply };
