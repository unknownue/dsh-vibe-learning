import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { Readable } from "node:stream";

import { defaultDataDir, isLoopbackAddress, isLoopbackHost } from "./config";
import { ROUTE_BASE, VENDOR_TYPES, html, json, messageOf, methodNotAllowed, notFound } from "./http";
import { errorCodeOf, streamAnswer, type LlmHost, type ModelRoute } from "./llm";
import type { ModelCatalogApi } from "./models";
import { codeRev, homeHtml, readSpec, readTopicSpec, themeOf, topicHtml } from "./pages";
import type { StorageSettingsApi } from "./storage-settings";
import {
  COLS,
  SLUG_RE,
  docFile,
  filePath,
  listCol,
  listFiles,
  listModels,
  listTopics,
  readJson,
  readTopic,
  revOf,
  softDeleteDoc,
  softDeleteTopic,
  topicDir,
  writeJson,
} from "./store";
import { createTopic } from "./topics";
import type { ResolvedConfig } from "./types";

const MAX_BODY = 1 << 20;
const MAX_FILE = 512 * 1024;
/** The tutor's own instruction; every rule lives in the user message (`answer-spec.md`). */
const SYSTEM = "你在学习者自己电脑上的学习页面里当导师。回答格式、规则和材料都在用户消息里，严格照着做。";

export interface RouteDeps {
  host: LlmHost;
  config: ResolvedConfig;
  dataDir: string;
  assetsDir: string;
  log: (message: string) => void;
  /** Storage-location settings behind the DSH Settings page (absent in tests → read-only default). */
  settings?: StorageSettingsApi;
  /** DSH's model catalog for the page's per-answer model picker. */
  models?: ModelCatalogApi;
}

interface Fence {
  requestRejection?(request: unknown): number | undefined;
}

function send(res: ServerResponse, response: Response): void {
  const headers: Record<string, string> = {};
  response.headers.forEach((value, name) => {
    headers[name] = value;
  });
  res.writeHead(response.status, headers);
  void response
    .arrayBuffer()
    .then((buffer) => res.end(Buffer.from(buffer)))
    .catch(() => res.destroy());
}

function redirect(res: ServerResponse, location: string): void {
  res.writeHead(302, { location, "cache-control": "no-store" });
  res.end();
}

async function readBody(req: IncomingMessage, res: ServerResponse): Promise<unknown | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY) {
      send(res, json(413, { error: "too_large" }));
      req.destroy();
      return undefined;
    }
    chunks.push(buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    send(res, json(400, { error: "json" }));
    return undefined;
  }
}

/** The page posts a short conversation; the model receives one message. */
export function flatten(turns: Array<{ role?: string; content: string }>): string {
  if (turns.length === 1) return turns[0]?.content ?? "";
  const [first, ...rest] = turns;
  const last = rest.pop();
  const history = rest
    .map((turn) => (turn.role === "assistant" ? "导师（你）：" : "学习者：") + turn.content)
    .join("\n\n");
  const tail = last === undefined ? "" : `\n\n【学习者现在说】\n${last.content}`;
  return (first?.content ?? "") + (history === "" ? "" : `\n\n【之前的对话】\n${history}`) + tail;
}

function stringOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** The optional per-answer route posted by the page's model selector. Anything malformed is ignored. */
function routeOf(value: unknown): ModelRoute | undefined {
  if (value === null || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const provider = typeof record.provider === "string" ? record.provider.trim() : "";
  const model = typeof record.model === "string" ? record.model.trim() : "";
  if (provider === "" || model === "" || provider.length > 200 || model.length > 200) return undefined;
  const effort = typeof record.reasoningEffort === "string" ? record.reasoningEffort.trim() : "";
  return effort === "" ? { provider, model } : { provider, model, reasoningEffort: effort.slice(0, 100) };
}

/**
 * The Node request handler for every route this bundle owns.
 *
 * Node's raw `ServerResponse` is used deliberately: the answer route streams
 * NDJSON as tokens arrive, which a buffered `Response` body would defeat.
 */
export function createHandler(deps: RouteDeps) {
  const pageRev = codeRev(deps.assetsDir);
  const spec = readSpec(deps.assetsDir);
  const topicSpec = readTopicSpec(deps.assetsDir);
  const runs = new Map<string, Set<AbortController>>();

  /** DSH's model catalogue for the page's model picker; both the home-level and per-project API serve it. */
  const modelsResponse = async (): Promise<unknown> => {
    if (!deps.models) return { ok: false, error: "unavailable" };
    try {
      const view = await deps.models.read();
      const catalog = (view.catalog ?? {}) as { groups?: Array<{ models?: unknown[] }> };
      const groups = Array.isArray(catalog.groups) ? catalog.groups : [];
      const count = groups.reduce((n, group) => n + (Array.isArray(group?.models) ? group.models.length : 0), 0);
      deps.log(`models: ${groups.length} providers, ${count} models, baseline=${view.baseline ? `${view.baseline.provider}/${view.baseline.model}` : "none"}`);
      return { ok: true, ...view };
    } catch (error) {
      deps.log(`models: ${messageOf(error)}`);
      return { ok: false, error: messageOf(error) };
    }
  };

  const track = (slug: string, controller: AbortController): (() => void) => {
    const set = runs.get(slug) ?? new Set<AbortController>();
    runs.set(slug, set);
    set.add(controller);
    return () => {
      set.delete(controller);
      if (set.size === 0) runs.delete(slug);
    };
  };

  const home = (): Response =>
    html(
      homeHtml(deps.assetsDir, {
        topics: listTopics(deps.dataDir),
        models: listModels(deps.dataDir),
        page: pageRev,
      }),
    );

  const vendor = (relativePath: string): Response => {
    const base = join(deps.assetsDir, "vendor");
    const file = resolve(base, relativePath);
    const type = VENDOR_TYPES[extname(file).toLowerCase()];
    if (type === undefined || !file.startsWith(base + sep) || !existsSync(file) || !statSync(file).isFile()) {
      return notFound();
    }
    const body = Readable.toWeb(createReadStream(file)) as unknown as ReadableStream<Uint8Array>;
    return new Response(body, {
      status: 200,
      headers: {
        "content-type": type,
        "cache-control": "max-age=86400",
        "x-content-type-options": "nosniff",
      },
    });
  };

  const ask = async (req: IncomingMessage, res: ServerResponse, slug: string): Promise<void> => {
    const body = (await readBody(req, res)) as { turns?: unknown; route?: unknown } | undefined;
    if (body === undefined) return;
    const raw = Array.isArray(body?.turns) ? body.turns : [];
    const turns = raw
      .map((turn) => turn as { role?: unknown; content?: unknown })
      .filter((turn) => typeof turn.content === "string" && turn.content !== "")
      .map((turn) => ({ role: typeof turn.role === "string" ? turn.role : "user", content: turn.content as string }));
    if (turns.length === 0) {
      send(res, json(400, { error: "turns" }));
      return;
    }
    const route = routeOf(body?.route);

    const controller = new AbortController();
    const untrack = track(slug, controller);
    let finished = false;
    const onClose = (): void => {
      if (!finished) controller.abort();
    };
    res.on("close", onClose);
    res.writeHead(200, {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    let text = "";
    const write = (payload: unknown): void => {
      if (!res.destroyed && !res.writableEnded) res.write(`${JSON.stringify(payload)}\n`);
    };
    try {
      const result = await streamAnswer(
        {
          host: deps.host,
          config: deps.config,
          system: SYSTEM,
          prompt: flatten(turns),
          route,
          signal: controller.signal,
          trace: (line) => deps.log(`ask ${slug}: ${line}`),
        },
        (delta) => {
          text += delta;
          write({ delta });
        },
      );
      write({ done: true, text: result.text, model: result.model });
      deps.log(`ask ${slug}: ok text=${result.text.length}B model=${result.model}`);
    } catch (error) {
      const code = errorCodeOf(error);
      if (code !== "cancelled") deps.log(`ask ${slug}: ${code}: ${messageOf(error)}`);
      write({ error: code, message: messageOf(error).slice(0, 400), text });
    } finally {
      finished = true;
      res.off("close", onClose);
      untrack();
      if (!res.writableEnded) res.end();
    }
  };

  const dispatch = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const fence = deps.host.get?.("connection", false) as Fence | undefined;
    if (typeof fence?.requestRejection === "function" && fence.requestRejection(req) !== undefined) {
      send(res, json(403, { error: "rejected" }));
      return;
    }
    if (deps.config.loopbackOnly && (!isLoopbackAddress(req.socket.remoteAddress) || !isLoopbackHost(req.headers.host))) {
      send(res, json(403, { error: "loopback-only" }));
      return;
    }
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const pathname = url.pathname;
    if (pathname === ROUTE_BASE) {
      redirect(res, `${ROUTE_BASE}/${url.search}`);
      return;
    }
    if (!pathname.startsWith(`${ROUTE_BASE}/`)) {
      send(res, notFound());
      return;
    }
    if (method !== "GET" && method !== "DELETE" && !String(req.headers["content-type"] ?? "").startsWith("application/json")) {
      send(res, json(415, { error: "type" }));
      return;
    }
    const rest = pathname.slice(ROUTE_BASE.length);
    const parts = rest.split("/").filter(Boolean);

    // Home page.
    if (parts.length === 0) {
      if (method !== "GET") return send(res, methodNotAllowed("GET"));
      send(res, home());
      return;
    }
    // The vendored browser libraries, served locally so the page works offline.
    if (parts[0] === "_vendor") {
      if (method !== "GET") return send(res, methodNotAllowed("GET"));
      let relativePath: string;
      try {
        relativePath = parts.slice(1).map((part) => decodeURIComponent(part)).join("/");
      } catch {
        return send(res, json(400, { error: "path" }));
      }
      send(res, vendor(relativePath));
      return;
    }

    // Home-level API: what the home page polls and posts.
    if (parts[0] === "api") {
      if (parts.length !== 2) return send(res, notFound());
      if (method === "GET" && parts[1] === "home") {
        send(
          res,
          json(200, {
            topics: listTopics(deps.dataDir),
            models: listModels(deps.dataDir),
            page: pageRev,
            embed: deps.config.embed,
          }),
        );
        return;
      }
      if (method === "POST" && parts[1] === "new") {
        const body = (await readBody(req, res)) as { q?: unknown } | undefined;
        if (body === undefined) return;
        const question = stringOf(body?.q).trim();
        if (question === "" || question.length > 4000) return send(res, json(400, { error: "q" }));
        const created = createTopic(
          { host: deps.host, config: deps.config, dataDir: deps.dataDir, topicSpec, log: deps.log },
          { question },
        );
        send(res, json(200, { slug: created.slug }));
        return;
      }
      if (method === "GET" && parts[1] === "models") {
        send(res, json(200, await modelsResponse()));
        return;
      }
      if (parts[1] === "storage-settings") {
        if (method === "GET") {
          send(
            res,
            json(
              200,
              deps.settings
                ? deps.settings.read()
                : { dataDir: deps.dataDir, defaultDataDir: defaultDataDir(), custom: deps.dataDir !== defaultDataDir(), writable: false },
            ),
          );
          return;
        }
        if (method !== "POST") return send(res, methodNotAllowed("GET, POST"));
        const body = (await readBody(req, res)) as { dataDir?: unknown; migrate?: unknown } | undefined;
        if (body === undefined) return;
        if (!deps.settings) {
          send(res, json(200, { ok: false, error: "unavailable" }));
          return;
        }
        send(res, json(200, await deps.settings.write(body?.dataDir, { migrate: body?.migrate === true })));
        return;
      }
      if (method === "DELETE" && parts[1] === "project") {
        const slug = String(url.searchParams.get("slug") ?? "");
        if (!SLUG_RE.test(slug) || readTopic(deps.dataDir, slug) === null) return send(res, notFound());
        for (const controller of runs.get(slug) ?? []) controller.abort();
        const moved = softDeleteTopic(deps.dataDir, slug);
        deps.log(`topic ${slug} deleted -> ${moved}`);
        send(res, json(200, { ok: true }));
        return;
      }
      return send(res, notFound());
    }

    // One learning project.
    let slug: string;
    try {
      slug = decodeURIComponent(parts[0]);
    } catch {
      return send(res, json(400, { error: "path" }));
    }
    if (!SLUG_RE.test(slug) || readTopic(deps.dataDir, slug) === null) return send(res, notFound());
    if (parts.length === 1) {
      if (method !== "GET") return send(res, methodNotAllowed("GET"));
      if (!rest.endsWith("/")) {
        redirect(res, `${ROUTE_BASE}/${slug}/${url.search}`);
        return;
      }
      const topic = readTopic(deps.dataDir, slug);
      if (topic === null) return send(res, notFound());
      send(res, html(topicHtml({ assetsDir: deps.assetsDir, topic, spec, theme: themeOf(url.search) })));
      return;
    }
    if (parts[1] !== "api" || parts.length !== 3) return send(res, notFound());

    switch (`${method} ${parts[2]}`) {
      // 页面挂在 /dsh-vibe-learning/<slug>/ 下，它的相对地址 api/models 落在这里
      case "GET models": {
        send(res, json(200, await modelsResponse()));
        return;
      }
      case "GET rev": {
        send(res, json(200, revOf(deps.dataDir, slug, pageRev)));
        return;
      }
      case "GET topic": {
        send(res, json(200, { topic: readJson(join(topicDir(deps.dataDir, slug), "topic.json")) }));
        return;
      }
      case "GET doc": {
        const file = docFile(deps.dataDir, slug, url.searchParams.get("path"));
        if (file === null) return send(res, json(400, { error: "path" }));
        send(res, json(200, { data: readJson(file) }));
        return;
      }
      case "PUT doc": {
        const file = docFile(deps.dataDir, slug, url.searchParams.get("path"));
        if (file === null) return send(res, json(400, { error: "path" }));
        const body = await readBody(req, res);
        if (body === undefined) return;
        writeJson(file, body);
        send(res, json(200, { ok: true }));
        return;
      }
      case "DELETE doc": {
        const docPath = url.searchParams.get("path");
        if (docPath === null || docFile(deps.dataDir, slug, docPath) === null) {
          return send(res, json(400, { error: "path" }));
        }
        softDeleteDoc(deps.dataDir, slug, docPath);
        send(res, json(200, { ok: true }));
        return;
      }
      case "GET col": {
        const col = String(url.searchParams.get("col") ?? "");
        if (!(COLS as readonly string[]).includes(col)) return send(res, json(400, { error: "col" }));
        const orderBy = url.searchParams.get("orderBy") ?? "";
        send(res, json(200, { docs: listCol(deps.dataDir, slug, col as (typeof COLS)[number], orderBy) }));
        return;
      }
      case "POST add": {
        const col = String(url.searchParams.get("col") ?? "");
        if (!(COLS as readonly string[]).includes(col)) return send(res, json(400, { error: "col" }));
        const body = await readBody(req, res);
        if (body === undefined) return;
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        writeJson(join(topicDir(deps.dataDir, slug), "data", col, `${id}.json`), body);
        send(res, json(200, { id }));
        return;
      }
      case "GET files": {
        send(res, json(200, { files: listFiles(deps.dataDir, slug) }));
        return;
      }
      case "GET file": {
        const name = url.searchParams.get("name");
        const file = filePath(deps.dataDir, slug, name);
        if (file === null || !existsSync(file)) return send(res, json(404, { error: "not_found" }));
        const stat = statSync(file);
        if (!stat.isFile() || stat.size > MAX_FILE) return send(res, json(413, { error: "too_large" }));
        send(res, json(200, { name, text: readFileSync(file, "utf8"), mtime: stat.mtimeMs }));
        return;
      }
      case "POST ask": {
        await ask(req, res, slug);
        return;
      }
      default:
        send(res, notFound());
    }
  };

  return async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // Every reply logs one line, path and status: the desktop shell has no console,
    // so this file is the only trace of a failing embedded request.
    const writeHead = res.writeHead.bind(res) as (...args: unknown[]) => ServerResponse;
    res.writeHead = ((status: number, ...rest: unknown[]) => {
      // The page polls `api/rev` every two seconds; logging it would drown the file.
      const url = req.url ?? "/";
      if (!url.includes("/api/rev")) deps.log(`${req.method ?? "GET"} ${url} -> ${status}`);
      return writeHead(status, ...rest);
    }) as typeof res.writeHead;
    try {
      await dispatch(req, res);
    } catch (error) {
      deps.log(`route failure: ${messageOf(error)}`);
      if (!res.headersSent) send(res, json(500, { error: "server" }));
      else res.end();
    }
  };
}
