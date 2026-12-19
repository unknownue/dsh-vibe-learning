import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { defaultDataDir, resolveConfig } from "../config";
import { createStorageSettings } from "../storage-settings";
import type { RawConfig } from "../types";

/** A host ctx with a fake config editor that records the complete config it was asked to save. */
function fakeCtx(): { ctx: any; edits: Array<Record<string, unknown>> } {
  const entry = { options: { id: "vibe-learning", name: "dsh-vibe-learning" } };
  const edits: Array<Record<string, unknown>> = [];
  let saved: Record<string, unknown> = {};
  const ctx = {
    fiber: { entry },
    get(name: string) {
      if (name !== "configEditor") return undefined;
      return {
        async edit(target: unknown, change: (current: Record<string, unknown>) => Record<string, unknown>) {
          assert.equal(target, entry);
          saved = change({ ...saved });
          edits.push(saved);
        },
      };
    },
  };
  return { ctx, edits };
}

function api(raw: RawConfig, ctx: any) {
  return createStorageSettings(ctx, raw, resolveConfig({ ...raw, research: "off" }));
}

/** Run a block with a throwaway DSH_HOME so the default directory never touches the real home. */
async function withHome<T>(run: () => Promise<T> | T): Promise<T> {
  const previous = process.env.DSH_HOME;
  const home = mkdtempSync(join(tmpdir(), "vl-home-"));
  process.env.DSH_HOME = home;
  try {
    return await run();
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previous;
  }
}

test("storage settings read the effective directory and say whether they are custom or editable", async () => {
  await withHome(() => {
    const { ctx } = fakeCtx();
    const def = api({}, ctx).read();
    assert.equal(def.dataDir, join(process.env.DSH_HOME ?? "", "vibe-learning"));
    assert.equal(def.defaultDataDir, defaultDataDir());
    assert.equal(def.custom, false);
    assert.equal(def.writable, true);

    const target = join(process.env.DSH_HOME ?? "", "elsewhere");
    const custom = api({ dataDir: target }, ctx).read();
    assert.equal(custom.dataDir, resolve(target));
    assert.equal(custom.custom, true);
  });
});

test("saving a new absolute directory goes through the config editor and uses the new path", async () => {
  await withHome(async () => {
    const { ctx, edits } = fakeCtx();
    const base = mkdtempSync(join(tmpdir(), "vl-store-"));
    const target = join(base, "learning data");
    const result = await api({}, ctx).write(target);
    assert.deepEqual(result, { ok: true, dataDir: resolve(target) });
    assert.equal(edits.length, 1);
    assert.equal(edits[0]?.dataDir, resolve(target));
    assert.ok(existsSync(target), "the chosen directory is created when missing");
  });
});

test("the default path clears the override instead of pinning an identical absolute path", async () => {
  await withHome(async () => {
    const { ctx, edits } = fakeCtx();
    const target = join(process.env.DSH_HOME ?? "", "custom");
    const result = await api({ dataDir: target }, ctx).write(defaultDataDir());
    assert.deepEqual(result, { ok: true, dataDir: defaultDataDir() });
    assert.equal(edits.length, 1);
    assert.equal(edits[0]?.dataDir, "");
  });
});

test("storage settings reject relative paths, files and non-string values without editing config", async () => {
  await withHome(async () => {
    const { ctx, edits } = fakeCtx();
    const settings = api({}, ctx);
    assert.deepEqual(await settings.write("relative/dir"), { ok: false, error: "not-absolute" });
    assert.deepEqual(await settings.write(42), { ok: false, error: "bad-value" });
    const file = join(mkdtempSync(join(tmpdir(), "vl-file-")), "not-a-dir.txt");
    writeFileSync(file, "x");
    const failed = await settings.write(file);
    assert.equal(failed.ok, false);
    if (!failed.ok) assert.ok(failed.error.length > 0);
    assert.equal(edits.length, 0);
  });
});

test("without a config editor storage settings are read-only and refuse writes", async () => {
  const view = api({}, undefined).read();
  assert.equal(view.writable, false);
  const result = await api({}, undefined).write(join(tmpdir(), "vl-anywhere"));
  assert.deepEqual(result, { ok: false, error: "unavailable" });
});

test("saving the directory that is already configured is a no-op", async () => {
  await withHome(async () => {
    const { ctx, edits } = fakeCtx();
    const target = join(process.env.DSH_HOME ?? "", "same");
    const settings = api({ dataDir: target }, ctx);
    assert.deepEqual(await settings.write(target), { ok: true, dataDir: resolve(target) });
    assert.equal(edits.length, 0);
  });
});

/** A tiny source tree: one project (topic + one answer), a log and a stray file. */
function seedData(dir: string, count = 1): void {
  mkdirSync(join(dir, "demo", "data", "qa"), { recursive: true });
  writeFileSync(join(dir, "demo", "topic.json"), '{"slug":"demo"}');
  for (let i = 1; i <= count; i++) writeFileSync(join(dir, "demo", "data", "qa", `q${i}.json`), `{"id":"q${i}"}`);
  writeFileSync(join(dir, "server.log"), "log\n");
}

const readFileSyncText = (file: string): string => readFileSync(file, "utf8");

test("migrating copies every record, switches config, and leaves only the logs in the old directory", async () => {
  await withHome(async () => {
    const { ctx, edits } = fakeCtx();
    const base = mkdtempSync(join(tmpdir(), "vl-mig-"));
    const from = join(base, "old");
    seedData(from, 2);
    const to = join(base, "new");
    const result = await api({ dataDir: from }, ctx).write(to, { migrate: true });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.dataDir, resolve(to));
      assert.ok(result.migrated, "the result reports the migration");
      assert.equal(result.migrated?.files, 4);
      assert.equal(result.migrated?.bytes, Buffer.byteLength('{"slug":"demo"}') + 2 * Buffer.byteLength('{"id":"q1"}') + 4);
    }
    assert.equal(edits.length, 1);
    assert.equal(edits[0]?.dataDir, resolve(to));
    // everything arrived, nothing was truncated
    assert.equal(readFileSyncText(join(to, "demo", "topic.json")), '{"slug":"demo"}');
    assert.equal(readFileSyncText(join(to, "demo", "data", "qa", "q2.json")), '{"id":"q2"}');
    assert.equal(readFileSyncText(join(to, "server.log")), "log\n");
    // records moved out of the old directory, its log stays
    assert.equal(existsSync(join(from, "demo")), false);
    assert.equal(existsSync(join(from, "server.log")), true);
  });
});

test("migrating refuses a non-empty target and leaves both directories and config alone", async () => {
  await withHome(async () => {
    const { ctx, edits } = fakeCtx();
    const base = mkdtempSync(join(tmpdir(), "vl-mig-"));
    const from = join(base, "old");
    const to = join(base, "new");
    seedData(from);
    mkdirSync(to, { recursive: true });
    writeFileSync(join(to, "existing.txt"), "keep me");
    const result = await api({ dataDir: from }, ctx).write(to, { migrate: true });
    assert.deepEqual(result, { ok: false, error: "target-not-empty" });
    assert.equal(edits.length, 0);
    assert.ok(existsSync(join(from, "demo", "topic.json")));
    assert.equal(readFileSyncText(join(to, "existing.txt")), "keep me");
    assert.equal(existsSync(join(to, "demo")), false);
  });
});

test("migrating refuses a target inside the current directory and does not create it", async () => {
  await withHome(async () => {
    const { ctx, edits } = fakeCtx();
    const base = mkdtempSync(join(tmpdir(), "vl-mig-"));
    const from = join(base, "old");
    seedData(from);
    const inside = join(from, "nested");
    const result = await api({ dataDir: from }, ctx).write(inside, { migrate: true });
    assert.deepEqual(result, { ok: false, error: "nested" });
    assert.equal(edits.length, 0);
    assert.equal(existsSync(inside), false);
  });
});

test("switching without migrate does not copy the records", async () => {
  await withHome(async () => {
    const { ctx, edits } = fakeCtx();
    const base = mkdtempSync(join(tmpdir(), "vl-mig-"));
    const from = join(base, "old");
    const to = join(base, "new");
    seedData(from);
    const result = await api({ dataDir: from }, ctx).write(to, { migrate: false });
    assert.deepEqual(result, { ok: true, dataDir: resolve(to) });
    assert.equal(edits.length, 1);
    assert.equal(existsSync(join(to, "demo")), false);
    assert.ok(existsSync(join(from, "demo", "topic.json")));
  });
});

test("migrating an empty or missing source directory just switches", async () => {
  await withHome(async () => {
    const { ctx, edits } = fakeCtx();
    const base = mkdtempSync(join(tmpdir(), "vl-mig-"));
    const from = join(base, "never-used");
    const to = join(base, "new");
    const result = await api({ dataDir: from }, ctx).write(to, { migrate: true });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.migrated?.files, 0);
      assert.equal(result.migrated?.bytes, 0);
    }
    assert.equal(edits.length, 1);
  });
});
