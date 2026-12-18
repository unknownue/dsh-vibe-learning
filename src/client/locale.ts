import en from "../../locale/en.json";
import zh from "../../locale/zh.json";

export const LOCALE_NAMESPACE = "dsh-vibe-learning";

export type Translate = (key: string, params?: Record<string, unknown>) => string;

/**
 * The locale JSON files double as plugin-manager metadata (`meta.title` etc.) and
 * as runtime dictionaries. The locale service wants a flat `{ 'a.b': text }` map
 * of strings, so flatten the nested objects and drop the package `meta` block.
 */
function flattenDictionary(value: unknown, prefix = "", out: Record<string, string> = {}): Record<string, string> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (prefix === "" && key === "meta") continue;
    const path = prefix === "" ? key : `${prefix}.${key}`;
    if (typeof child === "string") out[path] = child;
    else if (child !== null && typeof child === "object" && !Array.isArray(child)) flattenDictionary(child, path, out);
  }
  return out;
}

/** Register the bundle's UI dictionaries and return the bound translate function. */
export function registerLocale(ctx: any): Translate {
  const dictionaries = {
    zh: flattenDictionary(zh),
    en: flattenDictionary(en),
  };
  ctx.effect(() => ctx.locale.register(LOCALE_NAMESPACE, dictionaries), "vibe-learning: locale dictionaries");
  return ctx.locale.bind(LOCALE_NAMESPACE);
}
