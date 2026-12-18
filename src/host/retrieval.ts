import type { LlmHost } from "./llm";

interface WebFace {
  search(
    request: { query: string; maxResults?: number; llmProvider?: string },
    signal?: AbortSignal,
  ): Promise<{ content?: string; sources?: Array<{ url: string; title?: string; snippet?: string; summary?: string }> }>;
  fetch(
    request: { url: string },
    signal?: AbortSignal,
  ): Promise<{ url: string; statusCode: number; body?: { kind: string; content: string } }>;
}

export interface Material {
  text: string;
  urls: string[];
}

/** Tags, scripts and styles out; entities roughly back; whitespace collapsed. */
export function htmlToText(source: string): string {
  return source
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/** One page of the material is capped, so a fetch cannot flood the prompt. */
export const PAGE_CHAR_LIMIT = 8000;

/**
 * Gather web material for topic preparation.
 *
 * This replaces the upstream tutor's own browsing: the Host searches once, reads
 * the first pages, and hands the text to the preparation prompt. A failure is
 * never fatal — an unprepared (empty) brief is a normal, honest state.
 */
export async function gatherMaterial(
  host: LlmHost,
  query: string,
  options: { maxResults?: number; maxPages?: number; llmProvider?: string; signal?: AbortSignal } = {},
): Promise<Material> {
  const web = host.get?.("web", false) as WebFace | undefined;
  if (!web || typeof web.search !== "function") return { text: "", urls: [] };
  const maxResults = options.maxResults ?? 5;
  const maxPages = options.maxPages ?? 2;
  const urls: string[] = [];
  const parts: string[] = [];
  try {
    const result = await web.search(
      { query, maxResults, ...(options.llmProvider === undefined ? {} : { llmProvider: options.llmProvider }) },
      options.signal,
    );
    const sources = Array.isArray(result?.sources) ? result.sources : [];
    if (typeof result?.content === "string" && result.content.trim() !== "") {
      parts.push(`【搜索「${query}」的摘要】\n${result.content.trim()}`);
    }
    if (sources.length > 0) {
      const lines = sources.slice(0, maxResults).map((source, index) => {
        const head = `${index + 1}. ${source.title ?? source.url} ${source.url}`;
        const body = (source.summary ?? source.snippet ?? "").trim();
        return body === "" ? head : `${head}\n   ${body}`;
      });
      parts.push(`【搜索结果】\n${lines.join("\n")}`);
    }
    for (const source of sources.slice(0, maxPages)) {
      if (typeof source.url !== "string" || !/^https?:/i.test(source.url)) continue;
      try {
        const page = await web.fetch({ url: source.url }, options.signal);
        const body = page?.body;
        if (body === undefined || typeof body.content !== "string") continue;
        const content = body.kind === "html" ? htmlToText(body.content) : body.content.trim();
        if (content === "") continue;
        urls.push(source.url);
        parts.push(`【网页 ${source.url}】\n${content.slice(0, PAGE_CHAR_LIMIT)}`);
      } catch {
        /* one dead page must not lose the search summary */
      }
    }
  } catch {
    return { text: parts.join("\n\n"), urls };
  }
  return { text: parts.join("\n\n"), urls };
}
