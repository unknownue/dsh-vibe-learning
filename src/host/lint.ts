import { basename, join } from "node:path";
import { readdirSync, readFileSync } from "node:fs";

import { SLUG_RE, readJson, topicDir, topicFile } from "./store";
import type { Block, QaDoc, TopicDoc } from "./types";

/** View kinds `template.html` can draw. */
export const KINDS = [
  "draw",
  "steps",
  "tree",
  "web",
  "flow",
  "compare",
  "cause",
  "analogy",
  "layers",
  "instance",
  "timeline",
  "scale",
  "formula",
  "chart",
] as const;

/** Relations the concept map (`web`) understands. */
const WEB_RELATIONS = [
  "contains",
  "partOf",
  "isa",
  "kind",
  "needs",
  "usedBy",
  "causes",
  "because",
  "contrast",
  "extends",
  "example",
];

const text = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const array = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

export interface LintReport {
  errors: string[];
  warnings: string[];
  count: number;
}

/**
 * Data-format lint for one project, ported from upstream `render.mjs`.
 *
 * The page is forgiving: it draws what it can. This reports what a reader would
 * silently lose, so the agent tools and `vibe_learning_create` can refuse a
 * document that would render wrong.
 */
export function lintTopic(dataDir: string, slug: string): LintReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const need = (condition: boolean, message: string): void => {
    if (!condition) errors.push(message);
  };
  const topic = readJson<TopicDoc>(topicFile(dataDir, slug));
  if (!topic) return { errors: [`读不了 ${topicFile(dataDir, slug)}`], warnings, count: 0 };

  need(SLUG_RE.test(topic.slug ?? ""), "slug 只能用小写字母、数字和连字符");
  need(basename(topicDir(dataDir, slug)) === topic.slug, `slug「${topic.slug}」要和目录名一样`);
  need(text(topic.title), "缺 title");
  need(text(topic.learner), "缺 learner：学习者是谁、会什么、为什么学");
  if (!text(topic.scope)) warnings.push("没有 scope：这次想弄懂什么，一句话");
  if (topic.sources != null) {
    need(
      Array.isArray(topic.sources) && topic.sources.every((source) => text(source?.path) || text(source?.url)),
      "sources 每一项要有 path 或 url",
    );
  }
  if (!text(topic.brief)) warnings.push("没有 brief（底稿）：回答只能靠模型自己的知识");
  if (!topic.course && (!Array.isArray(topic.starters) || topic.starters.length === 0)) {
    warnings.push("没有 starters：2 到 4 个可以从这里问起的问题");
  }

  let names: string[] = [];
  try {
    names = readdirSync(join(topicDir(dataDir, slug), "data", "qa")).filter((name) => name.endsWith(".json"));
  } catch {
    /* no questions yet */
  }
  const ids = new Set(names.map((name) => name.slice(0, -5)));
  for (const name of names) {
    let qa: QaDoc;
    try {
      qa = JSON.parse(readFileSync(join(topicDir(dataDir, slug), "data", "qa", name), "utf8")) as QaDoc;
    } catch (error) {
      errors.push(`问答 ${name}：不是合法 JSON（${(error as Error).message}）`);
      continue;
    }
    const at = `问答 ${name}`;
    if (!text(qa.id) || `${qa.id}.json` !== name) errors.push(`${at}：id 要和文件名一样`);
    if (!text(qa.q)) errors.push(`${at}：缺 q（问题）`);
    if (!text(qa.at)) errors.push(`${at}：缺 at（时间）`);
    if (qa.retell != null && (!text(qa.retell.qa) || !text(qa.thread))) errors.push(`${at}：retell 要有 qa，问答要有 thread`);
    else if (qa.retell && !ids.has(qa.retell.qa)) warnings.push(`${at}：复述的那个回答（${qa.retell.qa}）找不到了`);
    const blocks = array<Block>(qa.blocks);
    if (blocks.length === 0) errors.push(`${at}：blocks 是空的`);
    if (!blocks.some((block) => block?.t === "view") && !qa.lesson) warnings.push(`${at}：没有可视化（view）`);
    blocks.forEach((block, index) => checkBlock(block, `${at} 第 ${index + 1} 块`, warnings));
  }
  return { errors, warnings, count: names.length };
}

function checkBlock(block: Block, at: string, warnings: string[]): void {
  if (!block || !["text", "view", "saved", "img", "fold"].includes(block.t)) {
    warnings.push(`${at}：t 只能是 text / view / saved / img / fold`);
    return;
  }
  if (block.t === "text" && !text(block.md)) warnings.push(`${at}：text 缺 md`);
  if (block.t === "saved" && !text(block.path)) warnings.push(`${at}：saved 缺 path`);
  if (block.t === "img" && !(Array.isArray(block.items) && block.items.length > 0)) warnings.push(`${at}：img 要有 items`);
  if (block.t === "fold" && (!text(block.title) || !text(block.md))) warnings.push(`${at}：fold 要有 title 和 md`);
  if (block.t !== "view") return;

  const kind = String(block.kind ?? "");
  if (!(KINDS as readonly string[]).includes(kind)) {
    warnings.push(`${at}：kind「${kind}」不认识，只能是 ${KINDS.join(" / ")}`);
    return;
  }
  const bad = (message: string): void => {
    warnings.push(`${at}（${kind}）：${message}`);
  };
  const svgOk = (svg: unknown, where: string): void => {
    if (!/^\s*<svg[\s>]/i.test(String(svg ?? ""))) bad(`${where}svg 要是一个完整的 <svg>`);
    else if (!/viewBox=/.test(String(svg ?? ""))) bad(`${where}svg 要写 viewBox`);
    if (String(svg ?? "").length > 30_000) bad(`${where}svg 太大了（超过 30KB）`);
  };

  if (kind === "draw") svgOk(block.svg, "");
  if (kind === "steps") {
    const steps = array<Record<string, unknown>>(block.steps);
    if (steps.length < 2) bad("steps 至少两步");
    if (typeof block.svg === "string") {
      svgOk(block.svg, "");
      steps.forEach((step, index) => {
        if (!text(step?.md) && !text(step?.say)) bad(`第 ${index + 1} 步缺 say（画在图里的那句话）或 md（图上面的说明）`);
      });
      const marks = [...String(block.svg).matchAll(/data-step=(?:"([^"]*)"|'([^']*)')/g)].map((match) => match[1] ?? match[2]);
      if (marks.length === 0) bad("图里没有标 data-step，翻页时图不会变");
      for (const value of marks) {
        const parsed = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(value);
        if (!parsed) bad(`data-step「${value}」只能写成「2」或「2-3」`);
        else if (+parsed[1] < 1 || +parsed[1] > steps.length || (parsed[2] != null && +parsed[2] < +parsed[1])) {
          bad(`data-step「${value}」超出了 1 到 ${steps.length} 页`);
        }
      }
    } else {
      steps.forEach((step, index) => svgOk(step?.svg, `第 ${index + 1} 步的 `));
    }
  }
  if (kind === "tree" && !text((block.root as Record<string, unknown> | undefined)?.name)) bad("root 要有 name");
  if (kind === "web") {
    if (!text((block.center as Record<string, unknown> | undefined)?.name)) bad("center 要有 name");
    const links = array<Record<string, unknown>>(block.links);
    if (links.length === 0) bad("links 不能为空");
    for (const link of links) if (!WEB_RELATIONS.includes(String(link?.rel))) bad(`rel「${String(link?.rel)}」不认识`);
    if (links.length > 10) bad("links 超过 10 个，画不下");
  }
  if (kind === "flow") {
    if (array(block.steps).length === 0) bad("steps 不能为空");
    const actors = new Set(array<Record<string, unknown>>(block.actors).map((actor) => actor?.id));
    if (actors.size > 0) {
      for (const step of array<Record<string, unknown>>(block.steps)) {
        for (const field of ["from", "to", "at"]) {
          if (step?.[field] != null && !actors.has(step[field])) bad(`步骤「${String(step?.title)}」的 ${field}「${String(step[field])}」不在 actors 里`);
        }
      }
    }
  }
  if (kind === "compare") {
    const items = array(block.items);
    if (items.length < 2) bad("items 至少两样");
    for (const row of array<Record<string, unknown>>(block.rows)) {
      if (array(row?.values).length !== items.length) bad(`行「${String(row?.aspect)}」的 values 数量要和 items 一样`);
    }
  }
  if (kind === "cause" && array(block.chain).length < 2) bad("chain 至少两环");
  if (kind === "analogy" && (array(block.pairs).length === 0 || !text(block.breaks))) bad("要有 pairs 和 breaks（哪里不像）");
  if (kind === "layers" && array(block.layers).length < 2) bad("layers 至少两层");
  if (kind === "instance" && !text(block.code) && array(block.rows).length === 0) bad("要有 code 或 rows");
  if (kind === "timeline" && array(block.events).length === 0) bad("events 不能为空");
  if (kind === "scale" && !array<Record<string, unknown>>(block.items).every((item) => Number.isFinite(Number(item?.value)))) {
    bad("items 的 value 要是数字");
  }
  if (kind === "formula" && !text(block.tex)) bad("要有 tex");
  if (kind === "chart") {
    // 数据图：模型只给图型、轴名和几组数；坐标轴、刻度、图例由页面里的 Vega-Lite 排
    if (!["bar", "line", "area", "scatter"].includes(String(block.chart ?? ""))) bad("chart 只能是 bar / line / area / scatter");
    const series = array<Record<string, unknown>>(block.series);
    if (series.length === 0) bad("series 不能为空");
    if (series.length > 4) bad("series 最多 4 条");
    let count = 0;
    for (const [i, s] of series.entries()) {
      const pts = array<unknown>(s?.points);
      if (pts.length === 0) bad(`第 ${i + 1} 条 series 没有 points`);
      if (pts.length > 40) bad(`第 ${i + 1} 条 series 超过 40 个点，只画前 40 个`);
      count += pts.length;
      const badPoint = pts.some((p) => {
        const row = p as Record<string, unknown> | null;
        const x = Array.isArray(p) ? p[0] : row?.x;
        const y = Array.isArray(p) ? p[1] : row?.y;
        const xOk = typeof x === "number" ? Number.isFinite(x) : text(x);
        return typeof y !== "number" || !Number.isFinite(y) || !xOk;
      });
      if (badPoint) bad(`第 ${i + 1} 条 series 里每个点要是 [x, y]（或 {x, y}），y 必须是数字`);
    }
    if (count < 2) bad("chart 至少要有 2 个点");
  }
}
