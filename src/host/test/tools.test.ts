import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { resolveConfig } from "../config";
import { readJson, topicDir, writeJson } from "../store";
import { createTools, type ToolDeps } from "../tools";
import { fakeHost, remove, sampleTopic, tempDataDir, TOPIC_SPEC } from "./fixture";

/** Call one tool the way the registry does, ignoring the unused exec context. */
function run(tool: { execute: (args: unknown, exec: unknown) => Promise<unknown> }, args: unknown): Promise<unknown> {
  return tool.execute(args, undefined);
}

function deps(dataDir: string): ToolDeps {
  return {
    host: fakeHost(),
    config: resolveConfig({ dataDir, research: "off" }),
    dataDir,
    topicSpec: TOPIC_SPEC,
    log: () => {},
    webServer: { getOrigin: () => "http://127.0.0.1:9999" },
  };
}

test("the agent tools expose list, create and link", () => {
  const dataDir = tempDataDir();
  try {
    const tools = createTools(deps(dataDir));
    assert.deepEqual(
      tools.map((tool) => tool.name),
      ["vibe_learning_list", "vibe_learning_create", "vibe_learning_link"],
    );
    for (const tool of tools) {
      assert.equal(tool.parameters.type, "object");
      assert.equal(typeof tool.output.render, "function");
    }
  } finally {
    remove(dataDir);
  }
});

test("create writes the project and hands back its panel address", async () => {
  const dataDir = tempDataDir();
  try {
    const [list, create, link] = createTools(deps(dataDir));
    const created = (await run(create, {
      question: "复利是怎么让钱越滚越多的？",
      brief: "底稿：复利是利息并入本金继续计息。",
      sources: [{ path: "E:/notes/复利.md", note: "自己的笔记" }],
    })) as { slug: string; url: string; title: string; errors: string[] };
    assert.match(created.slug, /^[a-z0-9][a-z0-9-]*$/);
    assert.equal(created.url, `http://127.0.0.1:9999/dsh-vibe-learning/${created.slug}/`);
    assert.deepEqual(created.errors, [], "a freshly created project passes the data lint");
    const topic = readJson<{ brief?: string; sources?: Array<{ path?: string }>; preparing?: boolean }>(
      join(topicDir(dataDir, created.slug), "topic.json"),
    );
    assert.equal(topic?.brief, "底稿：复利是利息并入本金继续计息。");
    assert.equal(topic?.sources?.[0]?.path, "E:/notes/复利.md");
    assert.equal(topic?.preparing, undefined, "a supplied brief skips background preparation");

    const listed = (await run(list, { limit: 5 })) as { projects: Array<{ slug: string; title: string }> };
    assert.equal(listed.projects.length, 1);
    assert.match(list.output.render({}, listed)[0]?.text ?? "", new RegExp(created.slug));

    const linked = (await run(link, { slug: created.slug })) as { url: string; exists: boolean };
    assert.equal(linked.exists, true);
    assert.ok(linked.url.endsWith(`/${created.slug}/`));

    const missing = (await run(link, { slug: "nope" })) as { exists: boolean };
    assert.equal(missing.exists, false);
  } finally {
    remove(dataDir);
  }
});

test("tool arguments are validated before anything is written", async () => {
  const dataDir = tempDataDir();
  try {
    const [, create] = createTools(deps(dataDir));
    await assert.rejects(() => run(create, {}), /question is required/);
    await assert.rejects(() => run(create, { question: "x".repeat(5000) }), /too long/);
    await assert.rejects(() => run(create, { question: "x", sources: "nope" }), /must be an array/);
    await assert.rejects(() => run(create, { question: "x", prepare: "yes" }), /must be a boolean/);
  } finally {
    remove(dataDir);
  }
});

test("a project created by hand shows up in the list", async () => {
  const dataDir = tempDataDir();
  try {
    writeJson(join(topicDir(dataDir, "demo"), "topic.json"), sampleTopic("demo"));
    const [list] = createTools(deps(dataDir));
    const listed = (await run(list, {})) as { projects: Array<{ slug: string }> };
    assert.deepEqual(listed.projects.map((project) => project.slug), ["demo"]);
  } finally {
    remove(dataDir);
  }
});
