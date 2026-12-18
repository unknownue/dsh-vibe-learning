import React from "react";

import styles from "./styles.css";
import { LOCALE_NAMESPACE, registerLocale } from "./locale";
import { Panel } from "./Panel";
import { SidebarIcon } from "./SidebarIcon";

const PLUGIN_ID = "dsh-vibe-learning";
const PANEL_ID = "vibe-learning";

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
}

export { apply };
