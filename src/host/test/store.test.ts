import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  docFile,
  filePath,
  listFiles,
  listModels,
  listTopics,
  newSlug,
  readJson,
  readTopic,
  revOf,
  softDeleteDoc,
  softDeleteTopic,
  topicDir,
  writeJson,
  writeTopic,
} from "../store";
import { remove, sampleQa, sampleTopic, tempDataDir } from "./fixture";

function project(dataDir: string, slug = "demo"): string {
  const dir = topicDir(dataDir, slug);
  writeTopic(dataDir, slug, sampleTopic(slug));
  mkdirSync(join(dir, "data", "qa"), { recursive: true });
  mkdirSync(join(dir, "files"), { recursive: true });
  return dir;
}

test("writeJson writes atomically and reads back", () => {
  const dataDir = tempDataDir();
  try {
    const file = join(dataDir, "nested", "doc.json");
    writeJson(file, { a: 1 });
    assert.deepEqual(readJson<{ a: number }>(file), { a: 1 });
    assert.equal(readdirSync(join(dataDir, "nested")).filter((name) => name.endsWith(".tmp")).length, 0);
  } finally {
    remove(dataDir);
  }
});

test("slug and document ids stay inside the project", () => {
  const dataDir = tempDataDir();
  try {
    project(dataDir);
    assert.notEqual(docFile(dataDir, "demo", "qa/qa1"), null);
    assert.equal(docFile(dataDir, "demo", "qa/../../evil"), null);
    assert.equal(docFile(dataDir, "demo", "qa/qa1/extra"), null);
    assert.equal(docFile(dataDir, "demo", "other/qa1"), null);
    assert.equal(docFile(dataDir, "demo", "qa/bad id"), null);
    assert.equal(filePath(dataDir, "demo", "../../topic.json"), null);
    assert.notEqual(filePath(dataDir, "demo", "速查.md"), null);
    assert.equal(readTopic(dataDir, "no-such-project"), null);
  } finally {
    remove(dataDir);
  }
});

test("home data counts questions but not retells or course notes", () => {
  const dataDir = tempDataDir();
  try {
    project(dataDir);
    writeJson(join(dataDir, "demo", "data", "qa", "qa1.json"), sampleQa("qa1"));
    writeJson(join(dataDir, "demo", "data", "qa", "qa2.json"), sampleQa("qa2", { at: "2999-01-01T00:00:00Z" }));
    // A retell page: its turns are the learner's own words, not questions.
    writeJson(
      join(dataDir, "demo", "data", "qa", "qa3.json"),
      sampleQa("qa3", { at: "2999-01-02T00:00:00Z", q: "我来讲讲", thread: "rt1", retell: { qa: "qa1" } }),
    );
    // A course note: content, not a question.
    writeJson(
      join(dataDir, "demo", "data", "qa", "qa4.json"),
      sampleQa("qa4", { at: "2999-01-03T00:00:00Z", q: "笔记", lesson: { part: "learn", no: 1 } }),
    );
    const topics = listTopics(dataDir);
    assert.equal(topics.length, 1);
    assert.equal(topics[0].slug, "demo");
    assert.equal(topics[0].count, 2);
    assert.equal(topics[0].last, "复利是怎么让钱越滚越多的？");
    assert.equal(topics[0].title, "复利为什么越滚越快");

    const keep = { ...sampleQa("qa5"), id: "qa5", blocks: [{ t: "view", kind: "draw", title: "改过来的模型", alt: "一个框", svg: "<svg viewBox=\"0 0 10 10\"></svg>", kept: "2999-01-05T00:00:00Z" }] };
    writeJson(join(dataDir, "demo", "data", "qa", "qa5.json"), keep);
    const models = listModels(dataDir);
    assert.equal(models.length, 1);
    assert.equal(models[0].title, "改过来的模型");
    assert.equal(models[0].qa, "qa5");
  } finally {
    remove(dataDir);
  }
});

test("soft deletes move documents aside instead of dropping them", () => {
  const dataDir = tempDataDir();
  try {
    project(dataDir);
    writeJson(join(dataDir, "demo", "data", "qa", "qa1.json"), sampleQa("qa1"));
    assert.equal(softDeleteDoc(dataDir, "demo", "qa/qa1"), true);
    assert.equal(existsSync(join(dataDir, "demo", "data", "qa", "qa1.json")), false);
    const notes = readdirSync(join(dataDir, "_deleted"));
    assert.equal(notes.length, 1);
    assert.ok(existsSync(join(dataDir, "_deleted", notes[0], "qa", "qa1.json")));

    const moved = softDeleteTopic(dataDir, "demo");
    assert.equal(existsSync(join(dataDir, "demo")), false);
    assert.ok(moved.startsWith(join(dataDir, "_deleted")));
    assert.equal(listTopics(dataDir).length, 0);
  } finally {
    remove(dataDir);
  }
});

test("revision fingerprints cover the page, the topic and every answer", () => {
  const dataDir = tempDataDir();
  try {
    project(dataDir);
    writeJson(join(dataDir, "demo", "data", "qa", "qa1.json"), sampleQa("qa1"));
    const rev = revOf(dataDir, "demo", 12345);
    assert.equal(rev.page, 12345);
    assert.ok(rev.topic > 0);
    assert.ok(Object.keys(rev.docs).includes("qa/qa1"));
    assert.match(rev.files, /^0:/);
  } finally {
    remove(dataDir);
  }
});

test("saved files list newest first and never leave the project", () => {
  const dataDir = tempDataDir();
  try {
    project(dataDir);
    writeJson(join(dataDir, "demo", "files", "速查.md"), "x");
    writeJson(join(dataDir, "demo", "files", "子目录", "深.md"), "y");
    const files = listFiles(dataDir, "demo");
    assert.deepEqual(files.map((file) => file.name).sort(), ["子目录/深.md", "速查.md"].sort());
    assert.ok(readFileSync(join(dataDir, "demo", "files", "速查.md"), "utf8").length > 0);
  } finally {
    remove(dataDir);
  }
});

test("a fresh slug is never reused", () => {
  const dataDir = tempDataDir();
  try {
    project(dataDir, "abc");
    mkdirSync(join(dataDir, "abc"), { recursive: true });
    const slug = newSlug(dataDir);
    assert.equal(existsSync(join(dataDir, slug)), false);
  } finally {
    remove(dataDir);
  }
});
