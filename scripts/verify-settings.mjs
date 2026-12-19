#!/usr/bin/env node
// DSH 设置 → 学习 → 存储位置（src/client/SettingsPage.tsx）的页面检查：
// 用 esbuild 把这一个 React 组件和一页 HTML 打成一个浏览器包，Chrome 无头打开，
// 对一个假的本机 API（/dsh-vibe-learning/api/storage-settings）点「保存 / 选文件夹 / 默认」。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const tmp = fs.mkdtempSync(path.join(ROOT, 'tmp', 'verify-settings-'));

const entry = path.join(tmp, 'entry.tsx');
const page = `import React from 'react';
import { createRoot } from 'react-dom/client';
import { SettingsPage } from ${JSON.stringify(path.join(ROOT, 'src', 'client', 'SettingsPage.tsx'))};

const state = { dataDir: '/data/default', defaultDataDir: '/data/default', custom: false, writable: true };
const posts = [];
window.__MOCK = { state, posts };
window.fetch = async (url, init) => {
  if (String(url).indexOf('/api/storage-settings') < 0) throw new Error('unexpected url ' + url);
  const method = (init && init.method) || 'GET';
  if (method === 'GET') return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(state)) };
  const body = JSON.parse(init.body);
  posts.push(body);
  const value = String(body.dataDir || '');
  if (value !== '' && !(value.startsWith('/') || /^[A-Za-z]:[\\\\/]/.test(value) || value.startsWith('\\\\\\\\'))) {
    return { ok: true, status: 200, json: async () => ({ ok: false, error: 'not-absolute' }) };
  }
  if (value.indexOf('notempty') >= 0) {
    return { ok: true, status: 200, json: async () => ({ ok: false, error: 'target-not-empty' }) };
  }
  const next = value === '' ? state.defaultDataDir : value;
  const migrated = body.migrate === true ? { from: state.dataDir, to: next, files: 3, bytes: 128 } : undefined;
  state.dataDir = next;
  state.custom = next !== state.defaultDataDir;
  return { ok: true, status: 200, json: async () => (migrated ? { ok: true, dataDir: next, migrated } : { ok: true, dataDir: next }) };
};
const root = createRoot(document.getElementById('root'));
const t = (key) => key;
window.__mount = (withPicker, key) => root.render(React.createElement(SettingsPage, { key: key || 'a', t, pickDirectory: withPicker ? async () => '/picked/dir' : undefined }));
window.__mount(true);
`;
fs.writeFileSync(entry, page);

const resolveTsExtensions = {
  name: 'resolve-ts-extensions',
  setup(b) {
    b.onResolve({ filter: /^\.\.?(?:\/|$)/ }, (args) => {
      const base = path.resolve(args.resolveDir, args.path);
      for (const extension of ['.ts', '.tsx', '.json', '.js']) {
        if (fs.existsSync(base + extension)) return { path: base + extension };
      }
      return undefined;
    });
  },
};
const outfile = path.join(tmp, 'app.js');
await build({
  entryPoints: [entry],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  outfile,
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'text', '.json': 'json' },
  plugins: [resolveTsExtensions],
  logLevel: 'silent',
});

const runner = `<script>
window.__VL_SETTINGS_ERRORS = [];
window.addEventListener('error', (e) => window.__VL_SETTINGS_ERRORS.push(String(e.message || e)));
(async () => {
  const out = [];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const root = document.getElementById('root');
  const text = () => (root.textContent || '').replace(/\\s+/g, ' ');
  const buttons = () => [...root.querySelectorAll('button')];
  const button = (key) => buttons().find((b) => (b.textContent || '').trim() === key);
  const input = () => document.querySelector('#dvl-set-dir');
  const setValue = (el, value) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  await sleep(400);
  if (!root.querySelector('#dvl-set-dir')) { out.push('存储位置页没有画出输入框：' + text().slice(0, 80)); finish(); return; }
  if (!text().includes('settings.title') || !text().includes('settings.group')) out.push('标题/分组没显示');
  if (!text().includes('/data/default')) out.push('没显示当前存储位置');
  if (input().value !== '/data/default') out.push('输入框一开始不是当前路径：' + input().value);
  if (text().includes('settings.tagCustom')) out.push('默认路径却标成了自定义');
  if (text().includes('settings.tagDefault') === false) out.push('默认路径没标默认');
  const checkbox = () => document.querySelector('#dvl-set-migrate');
  const saveBtn = () => buttons().find((b) => ['settings.save', 'settings.saveMigrate'].includes((b.textContent || '').trim()));
  if (!saveBtn()) out.push('没有保存按钮');
  else if (!saveBtn().disabled) out.push('什么都没改时保存不该能点');
  if (!checkbox()) out.push('没有「迁移」勾选框');
  else if (!checkbox().checked) out.push('迁移勾选框默认应该是勾上的');

  // 勾着迁移：改一个普通路径 → 按钮是「迁移并保存」→ POST 带 migrate: true → 显示迁移摘要
  setValue(input(), '/data/newplace');
  await sleep(80);
  if (saveBtn().disabled) out.push('改了路径后保存还是灰的');
  if ((saveBtn().textContent || '').trim() !== 'settings.saveMigrate') out.push('勾着迁移时按钮文案不对：' + saveBtn().textContent);
  saveBtn().click();
  await sleep(150);
  if (window.__MOCK.posts.length !== 1 || window.__MOCK.posts[0].dataDir !== '/data/newplace' || window.__MOCK.posts[0].migrate !== true) out.push('迁移保存的 POST 不对：' + JSON.stringify(window.__MOCK.posts));
  if (!text().includes('settings.savedMigrated')) out.push('迁移后没显示已迁移');
  if (!text().includes(' 3 ')) out.push('迁移后没显示迁移的文件数');
  if (!text().includes('/data/newplace')) out.push('保存后页面没换成新位置');
  if (!text().includes('settings.tagCustom')) out.push('保存后没标成自定义');
  if (!saveBtn().disabled) out.push('保存完（输入和当前一致）保存按钮还亮着');
  if (!button('settings.useDefault')) out.push('自定义位置时没有「使用默认位置」');

  // 取消勾选迁移 → 按钮变成普通保存 → POST migrate: false → 普通「已保存」
  if (checkbox()) {
    checkbox().click();
    await sleep(60);
    if (checkbox().checked) out.push('迁移勾选框点不掉');
    setValue(input(), '/data/second');
    await sleep(80);
    if ((saveBtn().textContent || '').trim() !== 'settings.save') out.push('不迁移时按钮文案不对：' + saveBtn().textContent);
    saveBtn().click();
    await sleep(150);
    const second = window.__MOCK.posts[window.__MOCK.posts.length - 1];
    if (!second || second.dataDir !== '/data/second' || second.migrate !== false) out.push('不迁移保存的 POST 不对：' + JSON.stringify(second));
    if (!text().includes('settings.saved') || text().includes('settings.savedMigrated')) out.push('不迁移时提示不对');
    checkbox().click();
    await sleep(50);
    if (!checkbox().checked) out.push('迁移勾选框点不上');
  }

  // 目标不是空目录：后端返回 target-not-empty，页面显示原因，当前位置不动
  setValue(input(), '/notempty/dir');
  await sleep(80);
  const beforeNotempty = window.__MOCK.posts.length;
  saveBtn().click();
  await sleep(150);
  if (window.__MOCK.posts.length !== beforeNotempty + 1) out.push('非空目录的保存没发请求');
  if (!text().includes('settings.targetNotEmpty')) out.push('目标不是空目录时没显示原因');
  if (input().value !== '/notempty/dir') out.push('目标不是空目录时把输入改掉了');
  if (!text().includes('/data/second')) out.push('目标不是空目录时当前路径被换掉了');

  // 相对路径：不发请求，提示完整路径
  setValue(input(), 'relative/path');
  await sleep(80);
  const beforeRelative = window.__MOCK.posts.length;
  saveBtn().click();
  await sleep(80);
  if (window.__MOCK.posts.length !== beforeRelative) out.push('相对路径不该发保存请求');
  if (!text().includes('settings.invalidAbsolute')) out.push('相对路径没提示写完整路径');

  // 选文件夹 → 输入框变成选到的路径
  const choose = button('settings.choose');
  if (!choose) out.push('有目录选择器时没有「选择文件夹…」');
  else {
    choose.click();
    await sleep(120);
    if (input().value !== '/picked/dir') out.push('选了文件夹后输入框不对：' + input().value);
  }

  // 使用默认位置 → 输入框回到默认 → 保存（仍勾着迁移）→ 发回默认路径
  const def = button('settings.useDefault');
  if (def) {
    def.click();
    await sleep(60);
    if (input().value !== '/data/default') out.push('点「使用默认位置」输入框没变回默认');
    if (!saveBtn().disabled) {
      saveBtn().click();
      await sleep(150);
      const last = window.__MOCK.posts[window.__MOCK.posts.length - 1];
      if (!last || last.dataDir !== '/data/default') out.push('恢复默认没发默认路径：' + JSON.stringify(last));
      if (text().includes('settings.tagCustom')) out.push('恢复默认后还标着自定义');
    }
  } else out.push('自定义状态找不到「使用默认位置」');

  // 只读（writable: false）：输入框和按钮都禁用
  window.__MOCK.state.writable = false;
  window.__mount(false, 'readonly');
  await sleep(250);
  const roInput = input();
  if (roInput && !roInput.disabled) out.push('只读状态下输入框还能改');
  if (saveBtn() && !saveBtn().disabled) out.push('只读状态下保存还能点');
  if (checkbox() && !checkbox().disabled) out.push('只读状态下迁移勾选框还能改');
  if (!text().includes('settings.readonly')) out.push('只读状态没说明为什么不能改');
  if (button('settings.choose')) out.push('没有目录选择器时还显示「选择文件夹…」');
  if (input() && input().value !== '/data/default') out.push('只读状态显示的不是当前（已恢复默认）路径：' + input().value);

  for (const e of window.__VL_SETTINGS_ERRORS) out.push('脚本报错：' + e);
  finish();
  function finish() {
    const pre = document.createElement('pre');
    pre.id = 'vl-settings-check';
    pre.textContent = JSON.stringify(out);
    document.body.appendChild(pre);
  }
})();
</script>`;
const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><body><div id="root"></div><script src="./app.js"></script>${runner}</body></html>`;
const htmlFile = path.join(tmp, 'index.html');
fs.writeFileSync(htmlFile, html);

const chrome = process.env.CHROME || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => fs.existsSync(p));
if (!chrome) {
  console.error('找不到 Chrome / Edge。装一个，或者用环境变量 CHROME 指定路径。');
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(1);
}
let dom = '';
try {
  dom = execFileSync(
    chrome,
    ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--window-size=1000,900', '--virtual-time-budget=15000', '--dump-dom', pathToFileURL(htmlFile).href],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], timeout: 120000 },
  );
} catch (e) {
  console.error('设置页：Chrome 没跑完（' + e.message.split('\n')[0] + '）');
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(1);
}
const found = dom.match(/<pre id="vl-settings-check">([\s\S]*?)<\/pre>/);
fs.rmSync(tmp, { recursive: true, force: true });
if (!found) {
  console.error('设置页：没拿到检查结果，页面可能没加载完。');
  process.exit(1);
}
const issues = JSON.parse(found[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'));
if (issues.length === 0) {
  console.log('设置页（学习 → 存储位置，1000×900）：没问题。读得到当前/默认路径与标签；迁移勾选框默认勾上，迁移动作文案与 POST 的 migrate:true 一致、显示迁移文件数；取消勾选后切回普通保存（migrate:false）；目标非空显示原因且不改当前路径；相对路径被拦；选文件夹回填；使用默认位置；只读时禁用并说明。');
  process.exit(0);
}
console.error(`设置页：${issues.length} 处问题`);
for (const issue of issues) console.error('- ' + issue);
process.exit(1);
