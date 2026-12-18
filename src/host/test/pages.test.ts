import assert from "node:assert/strict";
import { test } from "node:test";

import { assetsDir } from "../config";
import { codeRev, embed, escapeHtml, homeHtml, readSpec, readTopicSpec, themeOf, topicHtml } from "../pages";
import { sampleTopic } from "./fixture";

test("the panel theme comes from the query string only", () => {
  assert.equal(themeOf("?theme=dark"), "dark");
  assert.equal(themeOf("?theme=light"), "light");
  assert.equal(themeOf("?theme=blue"), "");
  assert.equal(themeOf(""), "");
  assert.equal(themeOf(null), "");
});

test("embedded JSON cannot close the script tag", () => {
  const encoded = embed({ text: "</script><script>alert(1)</script>" });
  assert.ok(!encoded.includes("</script>"));
  assert.ok(encoded.includes("\\u003c"));
  assert.deepEqual(JSON.parse(encoded), { text: "</script><script>alert(1)</script>" });
  assert.equal(escapeHtml('a<b>&"c"'), "a&lt;b&gt;&amp;&quot;c&quot;");
});

test("the learning page carries its base, theme, title and the full spec", () => {
  const assets = assetsDir();
  const topic = sampleTopic("demo");
  const spec = readSpec(assets);
  const page = topicHtml({ assetsDir: assets, topic, spec, theme: "dark" });
  assert.ok(page.startsWith("<!DOCTYPE html>"));
  assert.ok(page.includes('data-base="/dsh-vibe-learning"'));
  assert.ok(page.includes('data-theme="dark"'));
  assert.ok(page.includes("复利为什么越滚越快"));
  assert.ok(page.includes("回答格式"));
  assert.ok(!page.includes("__TOPIC_JSON__"));
  assert.ok(!page.includes("__SPEC_JSON__"));
  assert.ok(page.includes("../_vendor/marked.min.js"), "vendor is addressed relative to the project page");
  assert.ok(!page.includes('"/_vendor/'), "no absolute vendor path survives");
  assert.ok(page.includes("fetch('api/ask'"), "the page calls its API relative to the project route");
  assert.ok(page.includes(':root[data-theme="dark"]'), "the dark palette is switchable from the panel");

  const plain = topicHtml({ assetsDir: assets, topic, spec, theme: "" });
  const openingTag = plain.split("\n")[1] ?? "";
  assert.match(openingTag, /^<html /);
  assert.ok(!openingTag.includes("data-theme="), "an empty theme follows the operating system");
});

test("a title with markup is escaped in the document head", () => {
  const assets = assetsDir();
  const topic = { ...sampleTopic("demo"), title: '<img src=x onerror="alert(1)">' };
  const page = topicHtml({ assetsDir: assets, topic, spec: readSpec(assets), theme: "" });
  assert.ok(!page.includes("<img src=x"));
  assert.ok(page.includes("&lt;img src=x"));
});

test("the home page receives its data as one embedded document", () => {
  const page = homeHtml(assetsDir(), { topics: [], models: [], page: 7 });
  assert.ok(!page.includes("__HOME_JSON__"));
  assert.ok(page.includes('"page":7'));
  assert.ok(page.includes('src="_vendor/purify.min.js"'), "the home page addresses vendor relatively");
  assert.ok(page.includes('id="list"') && page.includes('id="mlist"'), "the workbench lists keep their hooks");
  assert.ok(page.includes("dsh-vibe-learning:palette"), "the home page accepts the shell palette");
  assert.ok(page.includes("data-theme"), "the home page can be pinned light or dark");
});

test("the page revision and the specs are readable from disk", () => {
  const assets = assetsDir();
  assert.ok(codeRev(assets) > 0);
  assert.ok(readSpec(assets).includes("回答格式"));
  assert.ok(readTopicSpec(assets).includes("开一个学习项目"));
});
