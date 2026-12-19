#!/usr/bin/env node
// Client-bundle gate: shape, externals, size and stylesheet scope.
//
// The panel is a thin shell around the upstream learning page (which keeps its
// own complete stylesheet), so this gate stays deliberately small: it proves the
// artifact is a DSH client module, that React stays a host-provided external, and
// that nothing here restyles or reparents the page shell.
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BUNDLE = path.resolve(HERE, "..", "lib", "client.js");
const LIMIT_BYTES = 150 * 1024;

const problems = [];
const check = (condition, message) => {
  if (!condition) problems.push(message);
};

let source = "";
try {
  source = readFileSync(BUNDLE, "utf8");
} catch {
  console.error(`找不到 ${BUNDLE}：先运行 node esbuild.config.mjs client`);
  process.exit(1);
}

// 1. It must be a lazy module factory for this exact plugin id.
check(/window\.__ModuleLoader__\.load\(/.test(source), "开局没有 window.__ModuleLoader__.load(");
check(/id:\s*"dsh-vibe-learning"/.test(source), "模块 id 不是 dsh-vibe-learning");
check(/factory:\s*\(?require\)?\s*=>/.test(source), "找不到 factory(require)");
check(/module\.exports/.test(source), "factory 没有返回 module.exports");

// 2. React and react-dom must resolve from the Host module table.
check(/require\("react"\)/.test(source), "没有 require(\"react\")：React 被内联进来了");
check(!/react\.production\.min|Minified React error/.test(source), "client bundle 里内联了一份 React");
check(/require\("react\/jsx-runtime"\)/.test(source), "没有 require(\"react/jsx-runtime\")");

// 3. Stylesheet scope: the shell must not style the app inside the iframe.
check(/data-dsh-vibe-learning-styles/.test(source), "样式注入标记不在 bundle 里");
check(/\.dvl-root/.test(source), "缺少 .dvl-root 面板根类名");
check(!/appearance:|font-family:\s*"PingFang SC"/.test(source), "面板壳里出现了会和外层页面打架的全局排版");
const styleTags = (source.match(/<style/g) ?? []).length;
check(styleTags === 0, `bundle 里出现 ${styleTags} 个 <style> 标签：样式应走文本注入`);

// 4. It must not take over the document.
check(!/document\.body\.appendChild\(/.test(source), "bundle 往 document.body 挂东西，会破坏宿主页面");
check(!/document\.documentElement\.innerHTML/.test(source), "bundle 改写了 documentElement");

// 5. The frame carries the app route, and the fallback is reachable.
check(/\/dsh-vibe-learning/.test(source), "iframe 没有指向 /dsh-vibe-learning");
check(/dsh-vibe-learning:theme/.test(source), "缺少 postMessage 主题同步");
check(/dsh-vibe-learning:window/.test(source), "缺少「在新窗口打开」偏好");
check(/settings\.section/.test(source), "缺少 DSH 设置里的存储位置页（settings.section）");
check(/storage-settings/.test(source), "缺少存储位置的接口地址");

// 6. Size budget.
const bytes = statSync(BUNDLE).size;
check(bytes <= LIMIT_BYTES, `client.js 有 ${(bytes / 1024).toFixed(1)} KB，超过 ${LIMIT_BYTES / 1024} KB 上限`);

if (problems.length > 0) {
  console.error(`client 门禁未通过（${problems.length} 项）：`);
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}
console.log(`client 门禁通过（${(bytes / 1024).toFixed(1)} KB）`);
