import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { assetsDir, resolveConfig } from "../config";
import { ROUTE_BASE } from "../http";
import type { ModelCatalogApi } from "../models";
import { createHandler } from "../routes";
import type { StorageSettingsApi } from "../storage-settings";
import { readJson, topicDir, writeJson } from "../store";
import type { QaDoc } from "../types";
import { fakeHost, remove, sampleQa, sampleTopic, tempDataDir, type FakeHost } from "./fixture";

interface Harness {
  base: string;
  dataDir: string;
  close(): Promise<void>;
}

async function start(options: { failWith?: Error; settings?: StorageSettingsApi; models?: ModelCatalogApi; host?: FakeHost } = {}): Promise<Harness> {
  const dataDir = tempDataDir();
  const dir = topicDir(dataDir, "demo");
  writeJson(join(dir, "topic.json"), sampleTopic("demo"));
  mkdirSync(join(dir, "data", "qa"), { recursive: true });
  mkdirSync(join(dir, "files"), { recursive: true });
  writeJson(join(dir, "data", "qa", "qa1.json"), sampleQa("qa1"));
  writeFileSync(join(dir, "files", "速查.md"), "# 速查\n", "utf8");

  const host = options.host ?? fakeHost({ failWith: options.failWith });
  const handler = createHandler({
    host,
    config: resolveConfig({ dataDir, research: "off" }),
    dataDir,
    assetsDir: assetsDir(),
    log: () => {},
    settings: options.settings,
    models: options.models,
  });
  const server: Server = createServer((request, response) => {
    void handler(request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return {
    base: `http://127.0.0.1:${port}${ROUTE_BASE}`,
    dataDir,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      remove(dataDir);
    },
  };
}

test("pages and the home API answer under the bundle prefix", async () => {
  const harness = await start();
  try {
    const home = await fetch(`${harness.base}/`);
    assert.equal(home.status, 200);
    assert.match(home.headers.get("content-type") ?? "", /text\/html/);
    assert.match(await home.text(), /Vibe Learning/);

    const withoutSlash = await fetch(`${harness.base}/demo`, { redirect: "manual" });
    assert.equal(withoutSlash.status, 302);
    assert.equal(withoutSlash.headers.get("location"), `${ROUTE_BASE}/demo/`);

    const page = await fetch(`${harness.base}/demo/`);
    const body = await page.text();
    assert.equal(page.status, 200);
    assert.ok(body.includes(`data-base="${ROUTE_BASE}"`));
    assert.ok(body.includes("复利为什么越滚越快"));

    const dark = await fetch(`${harness.base}/demo/?theme=dark`);
    assert.ok((await dark.text()).includes('data-theme="dark"'));

    const homeJson = (await (await fetch(`${harness.base}/api/home`)).json()) as { topics: unknown[]; embed: string };
    assert.equal(homeJson.topics.length, 1);
    assert.equal(homeJson.embed, "iframe");

    assert.equal((await fetch(`${harness.base}/nope/`)).status, 404);
    assert.equal((await fetch(`${harness.base}/`)).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${new URL(harness.base).port}/`)).status, 404, "paths outside the prefix stay 404");
  } finally {
    await harness.close();
  }
});

test("storage settings API reads the current directory and posts saves through the injected settings", async () => {
  const calls: Array<{ value: unknown; options: { migrate?: boolean } | undefined }> = [];
  const settings: StorageSettingsApi = {
    read: () => ({ dataDir: join(tmpdir(), "vl-current"), defaultDataDir: join(tmpdir(), "vl-default"), custom: true, writable: true }),
    write: async (value, options) => {
      calls.push({ value, options });
      return typeof value === "string" && value !== ""
        ? options?.migrate === true
          ? { ok: true, dataDir: value, migrated: { from: join(tmpdir(), "vl-current"), to: value, files: 2, bytes: 10 } }
          : { ok: true, dataDir: value }
        : { ok: false, error: "bad-value" };
    },
  };
  const harness = await start({ settings });
  try {
    const read = (await (await fetch(`${harness.base}/api/storage-settings`)).json()) as {
      dataDir: string;
      defaultDataDir: string;
      custom: boolean;
      writable: boolean;
    };
    assert.equal(read.dataDir, join(tmpdir(), "vl-current"));
    assert.equal(read.defaultDataDir, join(tmpdir(), "vl-default"));
    assert.equal(read.custom, true);
    assert.equal(read.writable, true);

    const ok = await fetch(`${harness.base}/api/storage-settings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dataDir: join(tmpdir(), "vl-next") }),
    });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { ok: true, dataDir: join(tmpdir(), "vl-next") });
    assert.deepEqual(calls[0], { value: join(tmpdir(), "vl-next"), options: { migrate: false } });

    // migrate 标志原样送到 settings 服务，响应里的迁移摘要原样回给页面
    const migrated = await fetch(`${harness.base}/api/storage-settings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dataDir: join(tmpdir(), "vl-next"), migrate: true }),
    });
    assert.deepEqual(await migrated.json(), {
      ok: true,
      dataDir: join(tmpdir(), "vl-next"),
      migrated: { from: join(tmpdir(), "vl-current"), to: join(tmpdir(), "vl-next"), files: 2, bytes: 10 },
    });
    assert.deepEqual(calls[1], { value: join(tmpdir(), "vl-next"), options: { migrate: true } });

    const bad = await fetch(`${harness.base}/api/storage-settings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dataDir: "" }),
    });
    assert.deepEqual(await bad.json(), { ok: false, error: "bad-value" });

    assert.equal((await fetch(`${harness.base}/api/storage-settings`, { method: "DELETE" })).status, 405);
  } finally {
    await harness.close();
  }
});

test("storage settings API is read-only when no settings service is wired", async () => {
  const harness = await start();
  try {
    const read = (await (await fetch(`${harness.base}/api/storage-settings`)).json()) as { dataDir: string; writable: boolean };
    assert.equal(read.dataDir, harness.dataDir);
    assert.equal(read.writable, false);
    const save = await fetch(`${harness.base}/api/storage-settings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dataDir: join(tmpdir(), "vl-nowhere") }),
    });
    assert.deepEqual(await save.json(), { ok: false, error: "unavailable" });
  } finally {
    await harness.close();
  }
});

test("the vendored libraries are served locally and traversal is refused", async () => {
  const harness = await start();
  try {
    const script = await fetch(`${harness.base}/_vendor/purify.min.js`);
    assert.equal(script.status, 200);
    assert.match(script.headers.get("content-type") ?? "", /javascript/);
    assert.ok((await script.text()).length > 1000);

    const fontOk = await fetch(`${harness.base}/_vendor/katex/katex.min.css`);
    assert.equal(fontOk.status, 200);

    // 数据图用的两个库在子目录里，同样从本机 serve（页面里的 ../_vendor/vega/… 指到这里）
    for (const file of ["vega/vega.min.js", "vega/vega-lite.min.js"]) {
      const lib = await fetch(`${harness.base}/_vendor/${file}`);
      assert.equal(lib.status, 200);
      assert.match(lib.headers.get("content-type") ?? "", /javascript/);
    }

    const escape = await fetch(`${harness.base}/_vendor/..%2Fpackage.json`);
    assert.equal(escape.status, 404);

    const missing = await fetch(`${harness.base}/_vendor/nope.js`);
    assert.equal(missing.status, 404);
  } finally {
    await harness.close();
  }
});

test("answers stream back as one NDJSON line per delta", async () => {
  const harness = await start();
  try {
    const response = await fetch(`${harness.base}/demo/api/ask`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ turns: [{ role: "user", content: "复利是什么" }] }),
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /ndjson/);
    const lines = (await response.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    const deltas = lines.filter((line) => typeof line.delta === "string");
    assert.ok(deltas.length >= 2, "token deltas arrive one by one");
    const done = lines.find((line) => line.done === true);
    assert.ok(done);
    assert.equal(done?.model, "test-model");
    assert.match(String(done?.text), /先给答案/);
  } finally {
    await harness.close();
  }
});

test("a failed answer reports the code and the partial text", async () => {
  const harness = await start({ failWith: Object.assign(new Error("rate limit reached"), { status: 429 }) });
  try {
    const response = await fetch(`${harness.base}/demo/api/ask`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ turns: [{ role: "user", content: "复利是什么" }] }),
    });
    const last = (await response.text()).trim().split("\n").pop() ?? "{}";
    const parsed = JSON.parse(last) as Record<string, unknown>;
    assert.equal(parsed.error, "rate_limited");
    assert.equal(parsed.text, "");
  } finally {
    await harness.close();
  }
});

test("documents round-trip and deletes move aside", async () => {
  const harness = await start();
  try {
    const saved: QaDoc = sampleQa("qa2");
    const put = await fetch(`${harness.base}/demo/api/doc?path=qa/qa2`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(saved),
    });
    assert.equal(put.status, 200);
    const read = (await (await fetch(`${harness.base}/demo/api/doc?path=qa/qa2`)).json()) as { data: QaDoc };
    assert.equal(read.data.id, "qa2");

    const rev = (await (await fetch(`${harness.base}/demo/api/rev`)).json()) as { docs: Record<string, number> };
    assert.ok(Object.keys(rev.docs).includes("qa/qa2"));

    const bad = await fetch(`${harness.base}/demo/api/doc?path=qa/..%2F..%2Fevil`);
    assert.equal(bad.status, 400);

    const del = await fetch(`${harness.base}/demo/api/doc?path=qa/qa2`, { method: "DELETE" });
    assert.equal(del.status, 200);
    assert.equal((await fetch(`${harness.base}/demo/api/doc?path=qa/qa2`)).status, 200);
    const after = (await (await fetch(`${harness.base}/demo/api/doc?path=qa/qa2`)).json()) as { data: unknown };
    assert.equal(after.data, null, "a soft-deleted document reads back as missing");
  } finally {
    await harness.close();
  }
});

test("collections, files and method guards behave", async () => {
  const harness = await start();
  try {
    const col = (await (await fetch(`${harness.base}/demo/api/col?col=qa&orderBy=at`)).json()) as { docs: unknown[] };
    assert.equal(col.docs.length, 1);
    assert.equal((await fetch(`${harness.base}/demo/api/col?col=nope`)).status, 400);

    const files = (await (await fetch(`${harness.base}/demo/api/files`)).json()) as { files: Array<{ name: string }> };
    assert.deepEqual(files.files.map((file) => file.name), ["速查.md"]);

    const file = (await (await fetch(`${harness.base}/demo/api/file?name=${encodeURIComponent("速查.md")}`)).json()) as { text: string };
    assert.match(file.text, /速查/);
    assert.equal((await fetch(`${harness.base}/demo/api/file?name=${encodeURIComponent("../topic.json")}`)).status, 404);

    const wrongType = await fetch(`${harness.base}/demo/api/ask`, { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" });
    assert.equal(wrongType.status, 415);

    const noTurns = await fetch(`${harness.base}/demo/api/ask`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ turns: [] }),
    });
    assert.equal(noTurns.status, 400);
  } finally {
    await harness.close();
  }
});

test("a new project is created and a project can be deleted", async () => {
  const harness = await start();
  try {
    const created = (await (
      await fetch(`${harness.base}/api/new`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ q: "飞机为什么能飞起来？" }),
      })
    ).json()) as { slug: string };
    assert.match(created.slug, /^[a-z0-9][a-z0-9-]*$/);
    const topic = readJson<{ title: string }>(join(topicDir(harness.dataDir, created.slug), "topic.json"));
    assert.ok(topic !== null, "the project exists before the page navigates");
    assert.ok(String(topic?.title).startsWith("飞机为什么能飞起来"));

    const removed = await fetch(`${harness.base}/api/project?slug=demo`, { method: "DELETE" });
    assert.equal(removed.status, 200);
    assert.equal((await fetch(`${harness.base}/demo/`)).status, 404);
    assert.equal((await fetch(`${harness.base}/api/project?slug=demo`, { method: "DELETE" })).status, 404);
  } finally {
    await harness.close();
  }
});

test("the models API proxies DSH's model catalog plus the plugin baseline, or reports it unavailable", async () => {
  const catalog = {
    default: { provider: "p1", model: "m1", reasoningEffort: "high" },
    routableProviders: ["p1"],
    groups: [{ id: "p1", name: "Provider One", models: [{ id: "m1", name: "Model One", reasoning: { efforts: [{ id: "high", name: "High" }, { id: "max", name: "Max" }], defaultEffort: "high" } }] }],
    failures: [],
  };
  const models: ModelCatalogApi = { read: async () => ({ catalog, baseline: { provider: "p1", model: "m1" } }) };
  const harness = await start({ models });
  try {
    const response = await fetch(`${harness.base}/api/models`);
    assert.equal(response.status, 200);
    const body = (await response.json()) as { ok: boolean; catalog: typeof catalog; baseline: { provider: string; model: string } };
    assert.equal(body.ok, true);
    assert.equal(body.baseline.model, "m1");
    assert.equal(body.catalog.groups[0]?.models[0]?.reasoning?.efforts[0]?.id, "high");
    // the page lives under /<slug>/ and calls the relative `api/models` → the per-project route must answer too
    const project = await fetch(`${harness.base}/demo/api/models`);
    assert.equal(project.status, 200);
    const projectBody = (await project.json()) as { ok: boolean; baseline: { model: string } };
    assert.equal(projectBody.ok, true);
    assert.equal(projectBody.baseline.model, "m1");
  } finally {
    await harness.close();
  }

  const bare = await start();
  try {
    assert.deepEqual(await (await fetch(`${bare.base}/api/models`)).json(), { ok: false, error: "unavailable" });
    assert.deepEqual(await (await fetch(`${bare.base}/demo/api/models`)).json(), { ok: false, error: "unavailable" });
  } finally {
    await bare.close();
  }
});

test("a posted route overrides the model and reasoning effort for one answer, malformed routes fall back", async () => {
  const host = fakeHost();
  const calls: Array<Record<string, unknown>> = [];
  const original = host.llm.prepareCall;
  host.llm.prepareCall = async (config, signal) => {
    calls.push(config);
    return original.call(host.llm, config, signal);
  };
  const harness = await start({ host });
  try {
    const ask = (route: unknown) =>
      fetch(`${harness.base}/demo/api/ask`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ turns: [{ role: "user", content: "复利是什么" }], route }),
      });
    const response = await ask({ provider: "chosen", model: "model-x", reasoningEffort: "max" });
    assert.equal(response.status, 200);
    assert.match(await response.text(), /"model":"model-x"/);
    assert.deepEqual(calls[0], { provider: "chosen", model: "model-x", maxTokens: 12000, reasoningEffort: "max" });

    // an empty or malformed route is ignored → the agent default model is used
    const bad = await ask({ provider: "", model: "" });
    assert.match(await bad.text(), /"model":"test-model"/);
    assert.equal(calls[1]?.model, "test-model");
  } finally {
    await harness.close();
  }
});
