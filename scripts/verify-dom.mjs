#!/usr/bin/env node
// 学习页的排版与交互检查（移植自上游 vibe-learning 的 check.mjs）。
// 用无头 Chrome 打开学习页，宽屏、中等窗口、大屏、手机各一次，把各项交互都点一遍。
// 页面用 file:// 打开，问答由 probe 注入（window.__VL_DATA）：不起服务、不写数据目录。
// 页面里放进现有的问答，再加一条把 11 种图都用上的样例问答（回答和问题里各带一处标记、两条备注），再试一遍：点备注、选中后标记和加备注、
// 展开成整页、左边的目录、打开地图跳回来；点标记再取消、在问题里标记、从地图里的标记节点跳到那处标记；
// 复述：白框右上角的图标、复述页（看不到原回答、图能收进思维模型、能回到原回答）、复述合集、新开一页复述再返回。
// 删除备注：卡片上和备注页顶上的「删除」，点两下才删，连同下面挂着的备注一起删。
// 跟着窗口大小变：没有备注的页问答在窗口正中，大窗口里问答区等比放大，目录不超出窗口。
// 整页会不会被滚动、文字有没有撑出框、图有没有比回答区还宽、每种图有没有画出来、脚本有没有报错。有问题时退出码是 1。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { homeHtml, readSpec, topicHtml } from '../lib/pages.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = path.resolve(HERE, '..', 'assets');
const VENDOR = pathToFileURL(path.join(ASSETS, 'vendor')).href;

// 页面从本机服务的 _vendor/ 取开源库；这里用 file:// 打开，换成 vendor/ 的文件地址。
// 学习页挂在 /<项目>/ 下，模板里写的是 ../_vendor/。
const pageHtml = topicHtml({
  assetsDir: ASSETS,
  topic: {
    schema: 2,
    slug: 'zz-check',
    title: '排版检查',
    scope: '',
    learner: '测试',
    sources: [],
    brief: '',
    starters: [],
    createdAt: '9999-01-01T00:00:00Z',
  },
  spec: readSpec(ASSETS),
  theme: '',
}).replaceAll('"../_vendor/', '"' + VENDOR + '/');

// 浏览器：CHROME 环境变量优先，否则按 Windows / macOS 的常见安装位置找。
const chrome = process.env.CHROME || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => fs.existsSync(p));
if (!chrome) {
  console.error('找不到 Chrome / Edge。装一个，或者用环境变量 CHROME 指定路径。');
  process.exit(1);
}
// 交互动画的样例：模型写的 html + js（GSAP 时间线）。内容高度 260，初始 height 写 120，让页面自己调高。
const ANIM_FIXTURE_HTML = '<div id="anim-stage" style="height:260px;position:relative;border:1px solid var(--rule);border-radius:10px;overflow:hidden"><div id="anim-box" style="position:absolute;left:10px;top:20px;width:44px;height:44px;border-radius:8px;background:var(--accent)"></div><p style="position:absolute;left:12px;bottom:10px;margin:0">交互动画样例</p></div>';
// 无头 Chrome 的 --virtual-time-budget 不推进沙箱 iframe 里的 rAF / 定时器，用 tl.progress(1) 同步走完再收回调
const ANIM_FIXTURE_JS = "var tl=gsap.timeline(); tl.to('#anim-box',{x:260,duration:0.2,ease:'none'}).to('#anim-box',{y:110,duration:0.2,ease:'none'}).call(function(){parent.postMessage({__vlAnimTest:'done'},'*');}); tl.progress(1); try{window.parent.document.body.setAttribute('data-anim-leak','1');parent.postMessage({__vlAnimTest:'leak'},'*');}catch(e){parent.postMessage({__vlAnimTest:'blocked'},'*');} try{localStorage.setItem('anim-leak','1');parent.postMessage({__vlAnimTest:'ls'},'*');}catch(e){parent.postMessage({__vlAnimTest:'ls-blocked'},'*');}";
// 页面在正式环境从 _vendor/gsap/ 一个文件一个文件读；file:// 下 fetch 不通，这里像前端的库一样直接喂给页面。
const GSAP_FILES = ['gsap.min.js', 'DrawSVGPlugin.min.js', 'MotionPathPlugin.min.js', 'MorphSVGPlugin.min.js', 'Flip.min.js', 'Draggable.min.js', 'InertiaPlugin.min.js', 'Physics2DPlugin.min.js', 'SplitText.min.js', 'TextPlugin.min.js', 'CustomEase.min.js'];
const GSAP_SRC = GSAP_FILES.map((f) => fs.readFileSync(path.join(ASSETS, 'vendor', 'gsap', f), 'utf8')).join('\n;\n');
const fixture = {
  id: 'zz-check', at: '9999-01-01T00:00:00Z', q: '（排版检查用的样例：11 种图）',
  marks: [{ start: 0, end: 5, text: '一句话回答' }],
  qmarks: [{ start: 1, end: 5, text: '排版检查' }],
  blocks: [
    { t: 'text', md: '一句话回答，带 **加粗** 和 `代码`。' },
    // 自己画的图：带箭头 marker（id 会被改名）、一段混进来的脚本和外部图片（要被去掉）
    { t: 'view', kind: 'draw', title: '自己画的图', alt: '两个框，一个箭头', svg: '<svg viewBox="0 0 720 200" width="720" height="200"><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0L10 5L0 10z" style="fill:var(--accent)"/></marker></defs><rect x="20" y="60" width="200" height="80" rx="10" style="fill:var(--accent-soft);stroke:var(--accent)"/><text x="120" y="106" text-anchor="middle" font-size="16">你的电脑</text><line x1="220" y1="100" x2="480" y2="100" style="stroke:var(--accent);stroke-width:2" marker-end="url(#arrow)"/><rect x="480" y="60" width="220" height="80" rx="10" style="fill:var(--sheet);stroke:var(--ink-3)"/><text x="590" y="106" text-anchor="middle" font-size="16">claude.ai</text><script>window.__BAD = 1</script><image href="http://example.com/x.png" x="0" y="0" width="10" height="10"/><rect onclick="window.__BAD = 2" x="0" y="0" width="5" height="5"/></svg>' },
    // 模型画图偶尔把两段字压在一起、或先写字再画格子把字盖住：页面要把压住的那段挪到空位，没压着的不动
    { t: 'view', kind: 'draw', title: '压在一起的字会自己让开', alt: '两段字一开始叠在一起，一个标签被后画的格子盖住，一行字出到图外', svg: '<svg viewBox="0 0 720 240"><text x="20" y="40" font-size="16">一段很长很长的说明文字会和右边那段字压在一起</text><text x="120" y="44" font-size="16">右边的短标题</text><text x="26" y="95" font-size="16">会被格子盖住的标签</text><rect x="20" y="70" width="220" height="60" style="fill:var(--accent-soft);stroke:var(--accent)"/><text x="20" y="200" font-size="16">底下这行本来就不压着什么</text><text x="640" y="220" font-size="16">出到图右边的文字</text></svg>' },
    // 数据图：只给图型、轴名和几组数；坐标轴、刻度、图例、配色由页面里的 Vega-Lite 排
    { t: 'view', kind: 'chart', chart: 'line', title: '数据图：两条线随横轴怎么变', alt: '两条折线，甲从 1 涨到 4，乙先平后降', x: '时间 / 秒', y: '距离 / 米', series: [{ name: '甲', points: [[0, 1], [1, 2], [2, 3], [3, 4]] }, { name: '乙', points: [[0, 4], [1, 4], [2, 2], [3, 1]] }], note: '甲一直涨，乙先平后降。' },
    { t: 'view', kind: 'tree', title: '组成', root: { name: '一个很长很长的根节点名字用来测试换行', note: '一句很长的说明文字，看看会不会把框撑破，再长一点再长一点', children: [{ name: '子一', note: '说明', mark: true }, { name: '子二', children: [{ name: '孙一' }, { name: '孙二' }] }] } },
    { t: 'view', kind: 'web', center: { name: '中心概念', note: '说明' }, links: ['contains', 'partOf', 'isa', 'needs', 'causes', 'contrast', 'extends', 'example'].map((rel, i) => ({ name: '相关概念 ' + (i + 1), rel, note: '一句说明' })) },
    { t: 'view', kind: 'flow', title: '时序图', actors: [{ id: 'a', name: '浏览器' }, { id: 'b', name: '家里的路由器' }, { id: 'c', name: '网站的服务器' }, { id: 'd', name: 'claude.ai' }], steps: [{ title: '交给路由器', body: '目的地不在家里的网络里，浏览器把请求交给路由器', from: 'a', to: 'b' }, { title: '查路由表', body: '按路由表决定下一站交给谁', at: 'b' }, { title: '加密发出', body: '一句比较长的说明文字，用来测试换行会不会把格子撑破，再长一点', from: 'b', to: 'c' }, { title: '再转一站', from: 'c', to: 'd' }, { title: '原路送回', body: '说明', from: 'd', to: 'a' }] },
    { t: 'view', kind: 'flow', steps: [{ title: '没有角色的第一步', body: '说明' }, { title: '第二步', body: '说明' }] },
    { t: 'view', kind: 'compare', items: [{ name: '方案一' }, { name: '方案二' }, { name: '方案三' }], rows: [{ aspect: '改了什么', values: ['一个网址', '两个端口', '路由表和一块虚拟网卡，很长的一句'] }, { aspect: '谁会听', values: ['浏览器', '大部分 App', '几乎所有程序'] }], bottom: '一句话结论' },
    { t: 'view', kind: 'cause', chain: [{ text: '原因' }, { text: '中间' }, { text: '结果' }], flip: '反过来想：如果没有……' },
    { t: 'view', kind: 'analogy', source: '寄国际件', pairs: [{ real: '路由表', like: '桌上的便签' }, { real: '默认网关', like: '楼下快递窗口' }], breaks: '哪里不像' },
    { t: 'view', kind: 'layers', label: '从外到内', layers: [{ name: '外层', note: '说明' }, { name: '中层' }, { name: '内层' }, { name: '最里层' }] },
    { t: 'view', kind: 'instance', title: '一段代码', lang: 'js', code: 'function price(total, member) {\n  if (member && total > 100) return Math.round(total * 0.9 * 100) / 100; // 这一行比较长，用来测试横向滚动是不是在代码框里面\n  return total;\n}', marks: [{ line: 2, note: '打折' }] },
    { t: 'view', kind: 'instance', title: '设置', rows: [{ label: '端口', value: '8080' }, { label: '一个很长的值', value: 'http://127.0.0.1:8080/index.html?some=very-long-query-string-to-test-wrapping' }] },
    { t: 'view', kind: 'timeline', events: [{ when: '2016-02', what: '事件', note: '说明' }, { when: '2020-11', what: '事件二' }] },
    { t: 'view', kind: 'scale', unit: '毫秒', log: true, items: [{ name: '本机', value: 0.1 }, { name: '同城', value: 5 }, { name: '另一个大洲的服务器', value: 180 }] },
    { t: 'view', kind: 'formula', tex: 'E = mc^2', parts: [{ sym: 'E', means: '能量' }, { sym: 'c', means: '光速' }], read: '能量等于质量乘以光速的平方。' },
    { t: 'saved', path: 'files/样例.md', note: '说明' },
    // 一步步的图、截图、折叠块（课程里用的）
    { t: 'view', kind: 'steps', title: '一步步', alt: '两步', steps: [{ svg: '<svg viewBox="0 0 720 120"><rect x="20" y="20" width="200" height="80" rx="10" style="fill:var(--accent-soft)"/><text x="120" y="66" text-anchor="middle">第一步</text></svg>', md: '第一步的说明' }, { svg: '<svg viewBox="0 0 720 120"><rect x="260" y="20" width="200" height="80" rx="10" style="fill:var(--marker)"/><text x="360" y="66" text-anchor="middle">第二步</text></svg>', md: '第二步的说明，长一点，看看会不会撑出框。' }] },
    // 一张图分几页亮出来（页面上 AI 的回答用的）：底子一直在，data-step="2" 第 2 页起出来，"2-2" 只在第 2 页，"3" 第 3 页起
    { t: 'view', kind: 'steps', title: '一张图分几页亮', alt: '三页', steps: [{ md: '第一页只有底子' }, { md: '第二页多出一个框，外面亮一圈' }, { md: '第三页再多一个框，亮的那圈没了' }], svg: '<svg viewBox="0 0 720 120"><rect x="20" y="20" width="200" height="80" rx="10" style="fill:var(--accent-soft)"/><g data-step="2"><rect x="260" y="20" width="200" height="80" rx="10" style="fill:var(--sheet);stroke:var(--ink-3)"/></g><rect data-step="2-2" x="255" y="15" width="210" height="90" rx="12" style="fill:none;stroke:var(--marker);stroke-width:4"/><g data-step="3"><rect x="500" y="20" width="200" height="80" rx="10" style="fill:var(--marker)"/></g></svg>' },
    // 分页图里「先写字、再画实心格子把旧字盖住」是换掉旧值的正规画法：被完整盖住的旧字不该被 relax 挪出来（不然会凭空多一个旧值）
    { t: 'view', kind: 'steps', title: '旧值让位给新值', alt: '两页，第二页的新格子把第一页的旧数字盖住', steps: [{ md: '第一页：格子里是 6' }, { md: '第二页：格子换成 9' }], svg: '<svg viewBox="0 0 720 140"><g data-step="1"><rect x="20" y="20" width="140" height="70" rx="8" style="fill:var(--accent-soft);stroke:var(--accent)"/><text x="90" y="62" text-anchor="middle" font-size="22">6</text></g><g data-step="2"><rect x="20" y="20" width="140" height="70" rx="8" style="fill:var(--marker);stroke:var(--ink-3)"/><text x="90" y="62" text-anchor="middle" font-size="22">9</text></g></svg>' },
    // 边讲边画：每页的话画在图里（data-say），上面不放说明；翻过去以后变淡
    { t: 'view', kind: 'steps', title: '边讲边画', alt: '三页，话在图里', steps: [{ say: '第一页的话' }, { say: '第二页的话' }, { say: '第三页的话' }], svg: '<svg viewBox="0 0 600 120"><g data-say="1"><text x="20" y="30">第一页的话</text></g><g data-step="2"><rect x="300" y="40" width="120" height="30" rx="6" style="fill:var(--accent-soft)"/></g><g data-say="2"><text x="20" y="60">第二页的话</text></g><g data-say="3"><text x="20" y="90">第三页的话</text></g></svg>' },
    // 交互动画：沙箱 iframe + 本地 GSAP；自己报高度、读不到父页面和 localStorage
    { t: 'view', kind: 'anim', title: '交互动画样例：蓝色方块走两步', alt: '蓝色方块在框里走两步；自动播放，带重播按钮', height: 120, html: ANIM_FIXTURE_HTML, js: ANIM_FIXTURE_JS },
    { t: 'img', items: [{ src: 'media/样例.jpg', caption: '一张截图的说明，长一点看看换行' }, { src: 'media/样例二.jpg', caption: '第二张' }] },
    { t: 'fold', kind: 'quiz', title: 'Q1　一道自测题，题目比较长，看看折起来的时候怎么换行', md: '答案。' },
  ],
};
// 两条备注：一条从样例回答的开头长出来、里面追问过一次；另一条是备注的备注
const notes = [
  { id: 'zz-n1', at: '9999-01-02T00:00:00Z', q: '备注里的第一个问题，问得比较长一点看看卡片里怎么换行', thread: 'zz-t1', anchor: { qa: 'zz-check', start: 0, end: 5, text: '一句话回答' },
    blocks: [{ t: 'text', md: '备注卡片里的回答，一两句。' }, { t: 'view', kind: 'compare', items: [{ name: '方案一' }, { name: '方案二' }], rows: [{ aspect: '改了什么', values: ['一个网址', '两个端口'] }] }] },
  { id: 'zz-n2', at: '9999-01-03T00:00:00Z', q: '在备注里追问', thread: 'zz-t1', blocks: [{ t: 'text', md: '追问的回答。' }, { t: 'view', kind: 'flow', actors: [{ id: 'a', name: '浏览器' }, { id: 'b', name: '家里的路由器' }], steps: [{ title: '交给路由器', from: 'a', to: 'b' }, { title: '查路由表', at: 'b' }] },
    { t: 'view', kind: 'steps', title: '卡片里边讲边画', alt: '两页，话在图里', steps: [{ say: '卡片第一页' }, { say: '卡片第二页' }], svg: '<svg viewBox="0 0 300 80"><g data-say="1"><text x="10" y="30">卡片第一页</text></g><g data-say="2"><text x="10" y="60">卡片第二页</text></g></svg>' }] },
  { id: 'zz-n3', at: '9999-01-04T00:00:00Z', q: '备注的备注', thread: 'zz-t2', anchor: { qa: 'zz-n1', start: 0, end: 4, text: '备注卡片' }, blocks: [{ t: 'text', md: '更深一层。' }] },
];
// 一页复述：复述的是样例回答，第一个回答画了两张图（第二张收进了思维模型），后面追问过一次
const tinySvg = (label) => '<svg viewBox="0 0 720 160"><rect x="20" y="40" width="300" height="80" rx="10" style="fill:var(--accent-soft);stroke:var(--accent)"/><text x="170" y="86" text-anchor="middle" font-size="16">' + label + '</text></svg>';
const retells = [
  { id: 'zz-r1', at: '9999-01-05T00:00:00Z', q: '我来讲讲：一句话回答就是先说结论，再配一张图。', thread: 'zz-rt', retell: { qa: 'zz-check' },
    blocks: [{ t: 'text', md: '讲对了一半。' }, { t: 'view', kind: 'draw', title: '你讲的模型', alt: '一个框', svg: tinySvg('你讲的') }, { t: 'view', kind: 'draw', title: '改过来的模型', alt: '一个框', svg: tinySvg('改过来的'), kept: '9999-01-05T00:00:01Z' }] },
  { id: 'zz-r2', at: '9999-01-06T00:00:00Z', q: '为什么要先说结论？', thread: 'zz-rt', blocks: [{ t: 'text', md: '复述页里的追问。' }] },
];
const qas = [fixture].concat(notes, retells);
const DATA = { qa: qas };
const KINDS = ['draw', 'steps', 'tree', 'web', 'flow', 'compare', 'cause', 'analogy', 'layers', 'instance', 'timeline', 'scale', 'formula', 'chart'];
// 页面里假装的 DSH 模型目录（/api/models 的响应）：两个 provider、三个模型，只有一个带思考强度
const MODELS = {
  ok: true,
  baseline: { provider: 'p1', model: 'm1' },
  catalog: {
    default: { provider: 'p1', model: 'm1' },
    routableProviders: ['p1', 'p2'],
    groups: [
      { id: 'p1', name: 'Provider One', models: [{ id: 'm1', name: 'Model One', reasoning: { efforts: [{ id: 'off', name: 'Off' }, { id: 'high', name: 'High' }, { id: 'max', name: 'Max' }], defaultEffort: 'high' } }] },
      { id: 'p2', name: 'Provider Two', models: [{ id: 'm2', name: 'Model Two' }] },
    ],
    failures: [],
  },
};

const probe = `<script>
window.__VL_DATA = ${JSON.stringify(DATA).replace(/</g, '\\u003c')};
window.__VL_MODELS = ${JSON.stringify(MODELS).replace(/</g, '\\u003c')};
window.__VL_GSAP_SRC = ${JSON.stringify(GSAP_SRC).replace(/</g, '\\u003c')};
window.__VL_ANIM_TEST = { msgs: [] };
window.addEventListener('message', (e) => { var d = e.data; if (d && d.__vlAnimTest) window.__VL_ANIM_TEST.msgs.push(d); });
window.__VL_ANIM_TEST.cmd = [];
window.addEventListener('message', (e) => { var d = e.data; if (d && d.__vlAnim === 1) window.__VL_ANIM_TEST.cmd.push(Object.assign({ srcMatch: [...document.querySelectorAll('iframe.anim-frame')].some((f) => f.contentWindow === e.source) }, d)); });
window.__VL_ERRORS = [];
window.__VL_COURSE = false;
window.__VL_PARTS = [];
window.addEventListener('error', (e) => window.__VL_ERRORS.push(String(e.message || e)));
</script>`;
const runner = `<script>
(() => {
  const out = [];
  const name = (el) => el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).join('.') : '');
  const text = (el) => (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 40);
  const pageScroll = (where) => {
    document.querySelectorAll('.scroll').forEach((s) => { s.scrollTop = 1e7; });
    window.scrollTo(0, 1e7);
    const se = document.scrollingElement;
    if (se.scrollHeight > innerHeight + 1 || window.scrollY > 0) out.push({ where, kind: '整页会滚动', detail: 'scrollHeight ' + se.scrollHeight + ' > 视口 ' + innerHeight });
    window.scrollTo(0, 0);
  };
  // 跟着窗口大小变：没有备注的页，问答在窗口正中；窗口比 1440 宽，问答区等比放大（最多 1.3 倍）；左边的目录放大后不超出窗口
  const layout = (where) => {
    const main = document.getElementById('main');
    if (!main || innerWidth < 900) return;
    const r = main.getBoundingClientRect();
    const box = document.getElementById('stream-scroll');
    const right = box.getBoundingClientRect().left + box.clientWidth - r.right;
    if (!document.querySelector('#rail .card') && Math.abs(r.left - right) > 12) out.push({ where, kind: '这一页没有备注，问答却没在窗口正中', detail: '左边空 ' + Math.round(r.left) + '，右边空 ' + Math.round(right) });
    const z = Math.min(1.3, Math.max(1, innerWidth / 1440));
    if (z > 1.05 && r.width < 780 * z - 20) out.push({ where, kind: '大窗口里问答区没跟着放大', detail: '问答区宽 ' + Math.round(r.width) + '，应该有 ' + Math.round(780 * z) });
    const toc = document.querySelector('#stream > .toc');
    if (toc && getComputedStyle(toc).display !== 'none' && parseFloat(getComputedStyle(toc).maxHeight) * (toc.currentCSSZoom || 1) > innerHeight - 150) out.push({ where, kind: '左边的目录放大后会超出窗口', detail: '' });
  };
  function checkStream(where) {
    where = where || '学习流';
    layout(where);
    const box = document.getElementById('stream-scroll');
    if (box.scrollWidth > box.clientWidth + 2) out.push({ where: '学习流', kind: '横向溢出', detail: '内容宽 ' + box.scrollWidth + '，可见宽 ' + box.clientWidth });
    if (where === '学习流') for (const k of ${JSON.stringify(KINDS)}) if (!document.querySelector('#stream .v-' + k)) out.push({ where, kind: '图没画出来', detail: k });
    for (const fig of document.querySelectorAll('#stream .view-fig')) {
      if (fig.scrollWidth > fig.clientWidth + 2) out.push({ where: '学习流', kind: '图比回答区宽', detail: name(fig) + '「' + text(fig) + '」' });
      for (const el of fig.querySelectorAll('*')) {
        const cs = getComputedStyle(el);
        // SVG 里的文字没有 CSS 的框，浏览器报的 scrollWidth 不可靠（同样的图，页面别处一改它就变）；这里只查 HTML 的字
        if (el instanceof SVGElement || cs.display === 'none' || cs.overflowX !== 'visible' || el.closest('pre') || el.closest('.katex')) continue;
        if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && /\\S/.test(el.textContent || '')) out.push({ where: '学习流', kind: '文字撑出了框', detail: name(el) + '「' + text(el) + '」' });
      }
    }
    const graph = document.querySelector('#stream .wv-graph');
    if (graph && getComputedStyle(graph).display !== 'none') {
      const r = graph.getBoundingClientRect();
      for (const n of graph.querySelectorAll('.wn')) {
        const b = n.getBoundingClientRect();
        if (b.left < r.left - 2 || b.right > r.right + 2) out.push({ where: '学习流', kind: '关系图的节点出了边界', detail: text(n) });
      }
    }
    for (const sq of document.querySelectorAll('#stream .sq')) {
      const r = sq.getBoundingClientRect();
      for (const el of sq.querySelectorAll('.sq-arr, .sq-num')) {
        const b = el.getBoundingClientRect();
        if (b.left < r.left - 12 || b.right > r.right + 12) out.push({ where: '学习流', kind: '时序图的箭头出了边界', detail: text(el) });
      }
      if (!sq.querySelector('.sq-arr')) out.push({ where: '学习流', kind: '时序图没画出箭头', detail: '' });
    }
    for (const svg of document.querySelectorAll('#stream .dw svg')) {
      if (svg.querySelector('script, image, foreignObject, [onclick]')) out.push({ where, kind: '画的图里脚本或外部资源没去掉', detail: '' });
      for (const m of svg.querySelectorAll('[marker-end]')) { const id = (m.getAttribute('marker-end').match(/#([^)]+)/) || [])[1]; if (!id || !svg.querySelector('[id="' + id + '"]')) out.push({ where, kind: '画的图里箭头找不到', detail: id || '' }); }
      if (svg.getBoundingClientRect().width > svg.closest('.view-fig').getBoundingClientRect().width + 2) out.push({ where, kind: '画的图比回答区宽', detail: '' });
      // 图里的字不许压在一起、也不许被挪出图：模型把字摆重了，页面会自己把压住的那段挪开（relaxDrawings）
      const sr = svg.getBoundingClientRect();
      const tb = [...svg.querySelectorAll('text')].filter((t) => { const cs = getComputedStyle(t); return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0'; }).map((t) => ({ t, r: t.getBoundingClientRect() })).filter((x) => x.r.width > 1 && x.r.height > 1);
      for (let i = 0; i < tb.length; i++) for (let j = i + 1; j < tb.length; j++) {
        const a = tb[i].r, b = tb[j].r;
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2) out.push({ where, kind: '图上的字压在一起', detail: text(tb[i].t) + ' / ' + text(tb[j].t) });
      }
      for (const x of tb) if (x.r.left < sr.left - 2 || x.r.right > sr.right + 2 || x.r.top < sr.top - 2 || x.r.bottom > sr.bottom + 2) out.push({ where, kind: '图上的字出了图', detail: text(x.t) });
    }
    if (window.__BAD) out.push({ where, kind: '画的图里的脚本跑起来了', detail: '' });
    pageScroll(where);
  }
  const sample = () => document.querySelector('#main .qa[data-qa="zz-check"] .a');
  const wide = () => getComputedStyle(document.querySelector('#rail .card') || document.body).position === 'absolute';
  const select = (from, fromOff, to, toOff) => {
    const r = document.createRange();
    r.setStart(from, fromOff);
    r.setEnd(to, toOff);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  };
  // 按文字里的位置选中 root 里的一段
  const selectText = (root, a, b) => {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let pos = 0, s = null, e = null;
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const len = n.data.length;
      if (!s && a < pos + len) s = [n, a - pos];
      if (!e && b <= pos + len) { e = [n, b - pos]; break; }
      pos += len;
    }
    if (s && e) select(s[0], s[1], e[0], e[1]);
  };
  const question = () => document.querySelector('#main .qa[data-qa="zz-check"] .q');
  const cardsOverlap = () => {
    const cs = [...document.querySelectorAll('#rail .card')].map((c) => c.getBoundingClientRect()).sort((a, b) => a.top - b.top);
    return cs.some((c, i) => i && c.top < cs[i - 1].bottom - 1);
  };
  // 课程项目：开头那一页是这一集的笔记。三段、时间能点开视频、一步步的图能翻、折叠块和翻到的那一步重画后还在
  const course = () => document.querySelector('#main .lesson-head');
  const lessonStep = () => document.querySelector('#main .qa.lesson .st[data-key]');
  // 一张图分几页亮出来：标着 2、2-2、3 的三样东西各亮没亮
  const layer = () => sample().querySelector('.st.layer');
  const layerShown = (st) => ['2', '2-2', '3'].map((v) => { const el = st.querySelector('.st-pic [data-step="' + v + '"]'); return el && getComputedStyle(el).visibility !== 'hidden' ? '亮' : '暗'; }).join('');
  // 边讲边画的图（正文里的、侧栏卡片里的）翻到第几页
  const cardSays = () => document.querySelector('#rail .card[data-t="zz-t1"] .st.says');
  const pageOf = (st) => (st ? [...st.querySelectorAll('.st-frame')].findIndex((f) => f.classList.contains('on')) : -1);
  const saysKept = (when) => {
    const a = sample().querySelector('.st.says');
    if (pageOf(a) !== 1) out.push({ where: '边讲边画', kind: when + '，正文里话在图里的一步步的图跳回了第 ' + (pageOf(a) + 1) + ' 页', detail: '' });
    if (pageOf(cardSays()) !== 1) out.push({ where: '边讲边画', kind: when + '，侧栏卡片里的一步步的图跳回了第 ' + (pageOf(cardSays()) + 1) + ' 页', detail: '' });
  };
  const steps = [
    () => checkStream(),
    () => {
      // 压在一起的字：页面把压住的那段挪开了，没压着的那行没动
      const fig = [...sample().querySelectorAll('.view-fig')].find((f) => f.textContent.includes('右边的短标题'));
      if (!fig) { out.push({ where: '压字', kind: '压字的样例图没画出来', detail: '' }); return; }
      const txt = (s) => [...fig.querySelectorAll('text')].find((t) => t.textContent.includes(s));
      const keep = txt('底下这行本来就不压着什么');
      if (!keep || keep.getAttribute('x') !== '20' || keep.getAttribute('y') !== '200') out.push({ where: '压字', kind: '没压着的字被挪了', detail: keep ? keep.getAttribute('x') + ',' + keep.getAttribute('y') : '' });
      const moved = txt('右边的短标题');
      if (moved && moved.getAttribute('x') === '120' && moved.getAttribute('y') === '44') out.push({ where: '压字', kind: '压在一起的两段字没让开', detail: '' });
      const label = txt('会被格子盖住的标签');
      const rect = fig.querySelector('rect');
      if (label && rect) {
        const a = label.getBoundingClientRect(), b = rect.getBoundingClientRect();
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2) out.push({ where: '压字', kind: '被格子盖住的标签没挪出来', detail: '' });
      }
      const edge = txt('出到图右边的文字');
      const sr = fig.querySelector('svg').getBoundingClientRect();
      const er = edge && edge.getBoundingClientRect();
      if (edge && (er.right > sr.right + 2 || er.left < sr.left - 2)) out.push({ where: '压字', kind: '出到图外的字没拉回来', detail: '' });
    },
    () => {
      // 分页图里被新格子完整盖住的旧字：不该被 relax 挪出来（不然翻到第二页后，旧数字会“复活”到图里别处）
      const fig = [...sample().querySelectorAll('.view-fig')].find((f) => f.textContent.includes('旧值让位给新值'));
      if (!fig) { out.push({ where: '分页盖旧字', kind: '分页旧值的样例没画出来', detail: '' }); return; }
      const txt = [...fig.querySelectorAll('text')].find((t) => t.textContent.trim() === '6');
      if (!txt) { out.push({ where: '分页盖旧字', kind: '旧数字 6 不见了', detail: '' }); return; }
      if (txt.getAttribute('x') !== '90' || txt.getAttribute('y') !== '62') out.push({ where: '分页盖旧字', kind: '被新格子盖住的旧字被挪走了（会凭空多出一个旧值）', detail: txt.getAttribute('x') + ',' + txt.getAttribute('y') });
      const st = fig.querySelector('.st');
      const dots = st ? [...st.querySelectorAll('.st-dot')] : [];
      if (dots.length !== 2) { out.push({ where: '分页盖旧字', kind: '样例没有两页', detail: String(dots.length) }); return; }
      dots[1].click();
      if (txt.getAttribute('x') !== '90' || txt.getAttribute('y') !== '62') out.push({ where: '分页盖旧字', kind: '翻到第二页，旧字被挪出来了', detail: txt.getAttribute('x') + ',' + txt.getAttribute('y') });
      const cell = fig.querySelector('.st-pic g[data-step="2"] rect');
      if (cell) {
        const a = txt.getBoundingClientRect(), b = cell.getBoundingClientRect();
        if (!(b.left <= a.left + 1 && b.right >= a.right - 1 && b.top <= a.top + 1 && b.bottom >= a.bottom - 1)) out.push({ where: '分页盖旧字', kind: '第二页的格子没有完整盖住旧字', detail: '' });
      }
      dots[0].click();
    },
    () => {
      // 答案卡片缩放：− / + / 滑杆 / 点百分比复位；卡片宽的高的按同一比例变、不会重排，侧栏备注卡片仍对得准
      const a = sample();
      const zr = document.getElementById('zoom-range'), zval = document.getElementById('zoom-reset');
      const zi = document.getElementById('zoom-in'), zo = document.getElementById('zoom-out');
      if (!zr || !zval || !zi || !zo) { out.push({ where: '缩放', kind: '顶栏没有缩放控件', detail: '' }); return; }
      const mid = () => { const r = a.getBoundingClientRect(); return { w: r.width, h: r.height }; };
      const base = mid();
      if (zval.textContent !== '100%' || zr.value !== '100') out.push({ where: '缩放', kind: '一开始不是 100%', detail: zval.textContent + ' / ' + zr.value });
      zr.value = '80'; zr.dispatchEvent(new Event('input', { bubbles: true }));
      const at80 = mid();
      if (zval.textContent !== '80%') out.push({ where: '缩放', kind: '滑杆拖到 80%，百分比没跟着变', detail: zval.textContent });
      if (!(Math.abs(at80.w / base.w - 0.8) < 0.06 && Math.abs(at80.h / base.h - 0.8) < 0.08)) out.push({ where: '缩放', kind: '缩到 80%，卡片没有按同一比例变小（或重排了）', detail: '宽 ' + (at80.w / base.w).toFixed(2) + ' / 高 ' + (at80.h / base.h).toFixed(2) });
      const cm = document.querySelector('#main .cm[data-t="zz-t1"]');
      const card = document.querySelector('#rail .card[data-t="zz-t1"]');
      if (wide() && cm && card && Math.abs(card.getBoundingClientRect().top - cm.getBoundingClientRect().top) > 40) out.push({ where: '缩放', kind: '缩到 80%，侧栏备注卡片对不准引用的那段', detail: Math.round(card.getBoundingClientRect().top - cm.getBoundingClientRect().top) + 'px' });
      zo.click();
      if (zval.textContent !== '75%' || localStorage.getItem('dvl-zoom') !== '75') out.push({ where: '缩放', kind: '点「−」没减 5%，或没记在本机', detail: zval.textContent + ' / ' + localStorage.getItem('dvl-zoom') });
      zi.click(); zi.click();
      if (zval.textContent !== '85%') out.push({ where: '缩放', kind: '点「+」没加 5%', detail: zval.textContent });
      zr.value = '50'; zr.dispatchEvent(new Event('input', { bubbles: true }));
      if (!zo.disabled) out.push({ where: '缩放', kind: '到最小 50% 了「−」还能点', detail: '' });
      zr.value = '200'; zr.dispatchEvent(new Event('input', { bubbles: true }));
      if (!zi.disabled) out.push({ where: '缩放', kind: '到最大 200% 了「+」还能点', detail: '' });
      zval.click();
      if (zval.textContent !== '100%' || localStorage.getItem('dvl-zoom') !== '100') out.push({ where: '缩放', kind: '点百分比没回到 100%', detail: zval.textContent });
      if (Math.abs(mid().w - base.w) > 1 || Math.abs(mid().h - base.h) > 1) out.push({ where: '缩放', kind: '回到 100% 后卡片大小没复原', detail: '' });
      checkStream('缩放以后');
    },
    () => {
      // 数据图：Vega-Lite 画的 SVG 出来了，轴名、系列名、note 都在；宽度不出回答区
      const fig = sample().querySelector('.v-chart');
      if (!fig) { out.push({ where: '数据图', kind: '数据图没画出来', detail: '' }); return; }
      const svg = fig.querySelector('.cht svg');
      if (!svg) { out.push({ where: '数据图', kind: '数据图没有 SVG（图表库没画出来？）', detail: fig.textContent.trim().slice(0, 60) }); return; }
      const t = svg.textContent || '';
      for (const want of ['时间 / 秒', '距离 / 米', '甲', '乙']) if (!t.includes(want)) out.push({ where: '数据图', kind: '数据图里少了文字', detail: want });
      if (!fig.textContent.includes('甲一直涨')) out.push({ where: '数据图', kind: '数据图下面的 note 没显示', detail: '' });
      if (svg.getBoundingClientRect().width > fig.getBoundingClientRect().width + 2) out.push({ where: '数据图', kind: '数据图比回答区宽', detail: '' });
      if (svg.querySelectorAll('path, line, rect').length < 4) out.push({ where: '数据图', kind: '数据图里没有画出来的东西', detail: '' });
    },
    () => {
      // 对话框里的回答模型 / 思考强度：输入框里的小标签 + 上方浮层菜单（不另占一行）
      const chip = document.getElementById('model-chip');
      const nameEl = document.getElementById('model-chip-name');
      const pop = document.getElementById('model-pop');
      if (!chip || chip.hidden) { out.push({ where: '模型选择', kind: '输入框里没有回答模型的标签', detail: '' }); return; }
      if (nameEl.textContent !== 'Model One') out.push({ where: '模型选择', kind: '默认时标签没显示当前模型名', detail: nameEl.textContent });
      if (!pop.hidden) out.push({ where: '模型选择', kind: '没点开就露出菜单', detail: '' });
      // 标签在输入框这一行里，不把输入框撑高
      const row = chip.closest('.ask-row');
      const rowRect = row.getBoundingClientRect();
      const taRect = document.getElementById('ask-input').getBoundingClientRect();
      const rowStyle = getComputedStyle(row);
      const rowExtra = (parseFloat(rowStyle.paddingTop) + parseFloat(rowStyle.paddingBottom) + parseFloat(rowStyle.borderTopWidth) + parseFloat(rowStyle.borderBottomWidth)) * (row.currentCSSZoom || 1);
      if (rowRect.height > taRect.height + rowExtra + 2) out.push({ where: '模型选择', kind: '模型标签把输入框撑高了', detail: Math.round(rowRect.height) + ' / textarea ' + Math.round(taRect.height) + ' + ' + Math.round(rowExtra) });
      const items = () => [...pop.querySelectorAll('.mpop-i')];
      const item = (needle) => items().find((b) => (b.textContent || '').includes(needle));
      const modelItem = (needle) => items().find((b) => b.dataset.mp === 'model' && (b.textContent || '').includes(needle));
      const readStored = () => { try { return JSON.parse(localStorage.getItem('dvl-model') || 'null'); } catch { return null; } };
      // 点标签 → 菜单在输入框上方，按 provider 分组
      chip.click();
      if (pop.hidden) { out.push({ where: '模型选择', kind: '点标签没弹出模型菜单', detail: '' }); return; }
      if (pop.getBoundingClientRect().bottom > rowRect.top + 2) out.push({ where: '模型选择', kind: '模型菜单没有浮在输入框上方', detail: '' });
      const popRect = pop.getBoundingClientRect();
      if (popRect.top < 4 || popRect.left < 4 || popRect.right > innerWidth - 4) out.push({ where: '模型选择', kind: '模型菜单超出了窗口', detail: '' });
      const groups = [...pop.querySelectorAll('.mpop-grp')].map((el) => el.textContent);
      if (groups.join(',') !== 'Provider One,Provider Two') out.push({ where: '模型选择', kind: '没有按 DSH 的 provider 分组', detail: groups.join(',') });
      if (!item('跟随 DSH 默认') || !item('跟随 DSH 默认').classList.contains('on')) out.push({ where: '模型选择', kind: '默认项不对', detail: '' });
      if (items().length !== 3) out.push({ where: '模型选择', kind: '菜单里的条目数量不对', detail: items().map((b) => b.textContent).join(' | ') });
      const one = modelItem('Model One');
      if (!one || !one.querySelector('.mpop-more')) out.push({ where: '模型选择', kind: '带思考强度的模型没有「可进一层」的标记', detail: '' });
      // 点带思考强度的模型 → 进思考强度这一层
      one.click();
      if (pop.hidden) out.push({ where: '模型选择', kind: '点带思考强度的模型，菜单不该直接关掉', detail: '' });
      if ((pop.querySelector('.mpop-head b') || {}).textContent !== 'Model One') out.push({ where: '模型选择', kind: '思考强度这一层没有模型名', detail: '' });
      const effortIds = items().map((b) => (b.dataset.mp === 'effort' ? b.dataset.e : '?'));
      if (effortIds.join(',') !== ',off,high,max') out.push({ where: '模型选择', kind: '思考强度选项不对', detail: effortIds.join(',') });
      if (!item('默认（High）') || !item('默认（High）').classList.contains('on')) out.push({ where: '模型选择', kind: '默认思考强度没有标出模型默认', detail: '' });
      let stored = readStored();
      if (!stored || stored.provider !== 'p1' || stored.model !== 'm1' || stored.reasoningEffort) out.push({ where: '模型选择', kind: '选模型后 localStorage 不对', detail: JSON.stringify(stored) });
      // 选思考强度 max → 关菜单、标签改成「Model One · Max」
      item('Max').click();
      if (!pop.hidden) out.push({ where: '模型选择', kind: '选完思考强度菜单没关', detail: '' });
      if (nameEl.textContent !== 'Model One · Max') out.push({ where: '模型选择', kind: '标签没显示模型与思考强度', detail: nameEl.textContent });
      stored = readStored();
      if (!stored || stored.reasoningEffort !== 'max') out.push({ where: '模型选择', kind: '思考强度没记下来', detail: JSON.stringify(stored) });
      // 再打开 → 选没思考强度的 Model Two → 直接选完关菜单，effort 清掉
      chip.click();
      if (!modelItem('Model One') || !modelItem('Model One').classList.contains('on')) out.push({ where: '模型选择', kind: '再打开的菜单没标出当前模型', detail: '' });
      modelItem('Model Two').click();
      if (!pop.hidden) out.push({ where: '模型选择', kind: '选没有思考强度的模型后菜单没关', detail: '' });
      if (nameEl.textContent !== 'Model Two') out.push({ where: '模型选择', kind: '换成 Model Two 后标签不对', detail: nameEl.textContent });
      stored = readStored();
      if (!stored || stored.provider !== 'p2' || stored.model !== 'm2' || stored.reasoningEffort) out.push({ where: '模型选择', kind: '换成不支持的模型后记录不对', detail: JSON.stringify(stored) });
      // 打开 → 点 Model One 进第二层 → ‹ 返回 → Esc 关掉
      chip.click();
      modelItem('Model One').click();
      pop.querySelector('.mpop-back').click();
      if (!pop.querySelector('.mpop-grp')) out.push({ where: '模型选择', kind: '思考强度这层的「‹」没回到模型列表', detail: '' });
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      if (!pop.hidden) out.push({ where: '模型选择', kind: 'Esc 没关掉模型菜单', detail: '' });
      // 打开 → 点「跟随 DSH 默认」→ 清掉记录、标签回到默认模型
      chip.click();
      item('跟随 DSH 默认').click();
      if (localStorage.getItem('dvl-model') != null) out.push({ where: '模型选择', kind: '选回默认没清掉记录', detail: String(localStorage.getItem('dvl-model')) });
      if (nameEl.textContent !== 'Model One') out.push({ where: '模型选择', kind: '选回默认后标签没回到默认模型', detail: nameEl.textContent });
      if (!pop.hidden) out.push({ where: '模型选择', kind: '选回默认后菜单没关', detail: '' });
    },
    () => {
      // 一张图分几页亮出来：只有一张图；第一页只有底子，翻一页多一样，只在第 2 页的那圈到第 3 页藏起来；最后停在第 2 页，看重画后还在不在
      const st = layer();
      if (!st) { out.push({ where: '一张图分几页亮', kind: '没画出来', detail: '' }); return; }
      if (st.querySelectorAll('svg').length !== 1) out.push({ where: '一张图分几页亮', kind: '应该只有一张图', detail: String(st.querySelectorAll('svg').length) });
      const want = ['暗暗暗', '亮亮暗', '亮暗亮'];
      for (let k = 0; k < 3; k++) {
        if (k) st.querySelector('[data-stmove="1"]').click();
        const got = layerShown(st);
        if (got !== want[k]) out.push({ where: '一张图分几页亮', kind: '第 ' + (k + 1) + ' 页亮出来的东西不对', detail: '应该' + want[k] + '，实际' + got });
        const cap = [...st.querySelectorAll('.st-frame')].findIndex((f) => f.classList.contains('on'));
        if (cap !== k) out.push({ where: '一张图分几页亮', kind: '第 ' + (k + 1) + ' 页的说明没换', detail: String(cap) });
      }
      st.querySelector('[data-stgo="1"]').click();
    },
    () => {
      // 边讲边画：图上面没有说明；这一页的话亮着，前面几页的变淡，后面的还没出来
      const st = sample().querySelector('.st.says');
      if (!st) { out.push({ where: '边讲边画', kind: '没画出来（或图上面还放着说明）', detail: '' }); return; }
      if ([...st.querySelectorAll('.st-cap')].some((el) => el.offsetParent)) out.push({ where: '边讲边画', kind: '图上面不该再有说明', detail: '' });
      const said = () => ['1', '2', '3'].map((n) => { const el = st.querySelector('.st-pic [data-say="' + n + '"]'); return !el || getComputedStyle(el).visibility === 'hidden' ? '无' : el.classList.contains('st-said') ? '淡' : '新'; }).join('');
      const want = ['新无无', '淡新无', '淡淡新'];
      for (let k = 0; k < 3; k++) {
        if (k) st.querySelector('[data-stmove="1"]').click();
        if (said() !== want[k]) out.push({ where: '边讲边画', kind: '第 ' + (k + 1) + ' 页的话不对', detail: '应该' + want[k] + '，实际' + said() });
      }
      // 停在第 2 页，侧栏卡片里的那张也翻到第 2 页：看重画（标记、点「问 Claude」）后还在不在
      st.querySelector('[data-stgo="1"]').click();
      const cst = cardSays();
      if (!cst) out.push({ where: '边讲边画', kind: '侧栏卡片里的一步步的图没画出来', detail: '' });
      else cst.querySelector('[data-stgo="1"]').click();
    },
    () => {
      // 一步步的图：「下一步」翻到第二张，「上一步」在第一张时藏着
      const st = sample().querySelector('.st');
      if (!st) { out.push({ where: '一步步的图', kind: '没画出来', detail: '' }); return; }
      if (!st.querySelector('[data-stmove="-1"]').disabled) out.push({ where: '一步步的图', kind: '在第一步时「上一步」还能点', detail: '' });
      st.querySelector('[data-stmove="1"]').click();
      const on = [...st.querySelectorAll('.st-frame')].findIndex((f) => f.classList.contains('on'));
      if (on !== 1) out.push({ where: '一步步的图', kind: '点「下一步」没翻到第二张', detail: String(on) });
      if (!course()) { if (window.__VL_COURSE) out.push({ where: '课程', kind: '这是课程项目，开头那一页却没画成这一集的笔记', detail: '' }); return; }
      // 笔记里有几段（预习、复习，以前做的还有学），页面上就分几段；顶栏只列这几段
      const want = [...new Set((window.__VL_PARTS || []))];
      const got = [...document.querySelectorAll('#main .part')].map((h) => h.id.slice(5));
      if (got.join() !== want.join()) out.push({ where: '课程', kind: '分段和笔记对不上', detail: '笔记里 ' + want.join('、') + '，页面上 ' + got.join('、') });
      if (document.getElementById('parts-nav').hidden) out.push({ where: '课程', kind: '顶栏没有分段', detail: '' });
      const shown = [...document.querySelectorAll('#parts-nav [data-part]')].filter((x) => !x.hidden).map((x) => x.dataset.part);
      if (shown.join() !== want.join()) out.push({ where: '课程', kind: '顶栏的分段和笔记对不上', detail: '笔记里 ' + want.join('、') + '，顶栏 ' + shown.join('、') });
      if (document.querySelector('#main .lesson-head .ts')) out.push({ where: '课程', kind: '标题里的视频长度也变成了链接', detail: '' });
      const ts = document.querySelector('#main .qa.lesson .a .ts');
      if (!ts) { out.push({ where: '课程', kind: '笔记里的时间没变成链接', detail: '' }); return; }
      ts.click();
      const vid = document.getElementById('vid');
      if (vid.hidden) out.push({ where: '课程', kind: '点时间没打开视频', detail: '' });
      else if (vid.dataset.at !== ts.dataset.ts) out.push({ where: '课程', kind: '点时间，视频没跳到那里', detail: vid.dataset.at + ' ≠ ' + ts.dataset.ts });
      document.getElementById('vid-close').click();
      if (!vid.hidden) out.push({ where: '课程', kind: '视频关不掉', detail: '' });
      // 笔记里的一步步的图翻到第二张，折叠块打开，再标记一处（页面会整个重画）
      const lst = lessonStep();
      if (lst) lst.querySelector('[data-stmove="1"]').click();
      const fold = document.querySelector('#main .qa.lesson details.fold');
      if (fold) fold.open = true;
    },
    () => {
      if (!course()) return;
      const t = document.querySelector('#main .qa.lesson .a-text');
      if (t) selectText(t, 0, 4);
    },
    () => {
      if (!course()) return;
      const b = !document.getElementById('selbar').hidden && document.querySelector('#selbar [data-sb="mark"]');
      if (b) b.click(); else { out.push({ where: '课程', kind: '笔记里选中文字没出工具条', detail: '' }); getSelection().removeAllRanges(); }
    },
    () => {
      if (!course()) return;
      if (!document.querySelector('#main .qa.lesson mark.hl')) out.push({ where: '课程', kind: '笔记里标记不上', detail: '' });
      const lst = lessonStep();
      if (lst && !lst.querySelectorAll('.st-frame')[1].classList.contains('on')) out.push({ where: '课程', kind: '页面重画后，一步步的图回到了第一步', detail: '' });
      const fold = document.querySelector('#main .qa.lesson details.fold');
      if (fold && !fold.open) out.push({ where: '课程', kind: '页面重画后，打开的折叠块又合上了', detail: '' });
      checkStream('课程');
    },
    () => {
      if (!sample().querySelector('mark.hl')) out.push({ where: '开头那页', kind: '存下的标记没显示', detail: '' });
      const cm = sample().querySelector('.cm[data-t="zz-t1"]');
      const card = document.querySelector('#rail .card[data-t="zz-t1"]');
      if (!cm || !card) { out.push({ where: '开头那页', kind: '备注没显示', detail: (cm ? '' : '原文没划线 ') + (card ? '' : '侧栏没卡片') }); return; }
      if (wide() && Math.abs(card.getBoundingClientRect().top - cm.getBoundingClientRect().top) > 60) out.push({ where: '开头那页', kind: '备注卡片没对齐引用的那段', detail: '' });
      if (cardsOverlap()) out.push({ where: '开头那页', kind: '备注卡片叠在一起', detail: '' });
      cm.click();
    },
    () => {
      const card = document.querySelector('#rail .card[data-t="zz-t1"]');
      if (!card.classList.contains('on')) out.push({ where: '开头那页', kind: '点划线的文字，卡片没点开', detail: '' });
      if (getComputedStyle(card.querySelector('.card-input')).display === 'none') out.push({ where: '开头那页', kind: '点开的卡片没有追问框', detail: '' });
      // 选中样例回答里一段跨了粗体的文字，标记
      const t = sample().querySelector('.a-text');
      select(t.querySelector('strong').firstChild, 0, t.querySelector('code').firstChild, 2);
    },
    () => {
      const bar = document.getElementById('selbar');
      if (bar.hidden) { out.push({ where: '选中', kind: '选中文字后没出工具条', detail: '' }); return; }
      const n = sample().querySelectorAll('mark.hl').length;
      bar.querySelector('[data-sb="mark"]').click();
      if (sample().querySelectorAll('mark.hl').length <= n) out.push({ where: '选中', kind: '点「标记」没标上', detail: '' });
      // 在图里选中一段，问 Claude：侧栏出一张新卡片，带输入框
      const el = sample().querySelector('.v-cause .ca-n');
      select(el.firstChild, 0, el.firstChild, el.firstChild.data.length);
    },
    () => {
      // 标记过一次，页面整个重画了：一张图分几页亮的那块还停在第 2 页
      const st = layer();
      if (st && layerShown(st) !== '亮亮暗') out.push({ where: '一张图分几页亮', kind: '页面重画后没停在翻到的那一页', detail: layerShown(st) });
      if (!document.querySelector('#stream .v-chart .cht svg')) out.push({ where: '数据图', kind: '页面重画后数据图没回来', detail: '' });
      saysKept('标记以后');
      const bar = document.getElementById('selbar');
      if (bar.hidden) { out.push({ where: '选中', kind: '在图里选中文字后没出工具条', detail: '' }); return; }
      bar.querySelector('[data-sb="note"]').click();
      saysKept('点「问 Claude」以后');
      const card = document.querySelector('#rail .card.on');
      if (!card || !card.querySelector('.card-input') || document.activeElement !== card.querySelector('.card-input')) out.push({ where: '选中', kind: '点「问 Claude」后侧栏没出新备注、或输入框没聚焦', detail: '' });
      if (cardsOverlap()) out.push({ where: '选中', kind: '新备注和别的卡片叠在一起', detail: '' });
      // 单击侧栏的卡片：展开成整页
      const c1 = document.querySelector('#rail .card[data-t="zz-t1"]');
      if (!c1.querySelector('[data-cpick]')) out.push({ where: '备注', kind: '卡片上没有标颜色的小圆圈', detail: '' });
      c1.querySelector('.card-quote').click();
    },
    () => {
      // 备注展开成整页
      if (!document.querySelector('#main .thread-head')) out.push({ where: '备注页', kind: '单击卡片没展开成整页（没显示引用的那段）', detail: '' });
      if (!document.querySelector('#main .qa[data-qa="zz-n1"]') || !document.querySelector('#main .qa[data-qa="zz-n2"]')) out.push({ where: '备注页', kind: '备注里的问答没显示', detail: '' });
      // 左边够宽时放全部的目录；不够宽时问答最上面放「这一页是怎么来的」。只显示其中一个
      const vis = (el) => !!el && el.offsetParent !== null;
      const toc = document.querySelector('#stream .toc'), inl = document.querySelector('#stream .trail.inline');
      if (vis(toc) === vis(inl)) out.push({ where: '备注页', kind: '左边的目录和问答上面的路径应该正好显示一个', detail: (vis(toc) ? '目录 ' : '') + (vis(inl) ? '路径' : '') });
      if (vis(toc)) {
        // 只列页：同一页里的追问不列；全部的页都在，这一页标出来
        if (toc.querySelector('[data-qa]')) out.push({ where: '目录', kind: '同一页里的追问也列进了目录', detail: '' });
        if (!toc.querySelector('.toc-i.now[data-go="zz-t1"]')) out.push({ where: '目录', kind: '没标出这一页', detail: '' });
        const i1 = toc.querySelector('.toc-i[data-go="zz-t1"]'), i2 = toc.querySelector('.toc-i[data-go="zz-t2"]');
        if (!i2 || !toc.querySelector('.toc-i[data-go=""]')) out.push({ where: '目录', kind: '没列出全部的页', detail: '' });
        // 从 zz-t1 里另开的 zz-t2 挂在它下面、往右缩一格；一页一行
        else {
          if (!i1.closest('li').contains(i2) || i2.getBoundingClientRect().left < i1.getBoundingClientRect().left + 8) out.push({ where: '目录', kind: '备注页没挂在它出自的那一页下面、往右缩进', detail: '' });
          // 大窗口里目录跟着放大了，按没放大的高度量
          if (i1.offsetHeight > 34) out.push({ where: '目录', kind: '一页占了不止一行', detail: '' });
        }
        // 贴着左边，离正文有空隙；不出滚动条
        if (toc.getBoundingClientRect().right > document.getElementById('main').getBoundingClientRect().left - 16) out.push({ where: '目录', kind: '目录贴着正文，太挤', detail: '' });
        if (toc.offsetWidth - toc.clientWidth > 0) out.push({ where: '目录', kind: '目录出了滚动条', detail: '' });
      }
      if (vis(inl)) {
        const li = inl.querySelectorAll('li');
        if (li.length !== 2 || !li[1].classList.contains('now') || !li[0].querySelector('button[data-go=""]')) out.push({ where: '备注页', kind: '「这一页是怎么来的」不对', detail: inl.textContent });
      }
      if (document.querySelectorAll('#crumbs .crumb').length !== 1) out.push({ where: '备注页', kind: '顶栏里还挤着整条路径', detail: document.getElementById('crumbs').textContent });
      // 在页顶给这一页标红：页顶、路径里这一页都变红
      const hp = document.querySelector('#main .thread-head [data-cpick]');
      if (!hp) out.push({ where: '颜色', kind: '备注页顶上没有标颜色的小圆圈', detail: '' });
      else {
        hp.click();
        const red = document.querySelector('#cpop:not([hidden]) [data-color="red"]');
        const n = document.querySelectorAll('#cpop .sw').length;
        if (n < 16) out.push({ where: '颜色', kind: '颜色太少，至少要 16 种', detail: '现在 ' + n + ' 种' });
        if (!red) out.push({ where: '颜色', kind: '点小圆圈没出色块', detail: '' });
        else {
          red.click();
          if (!document.getElementById('cpop').hidden) out.push({ where: '颜色', kind: '选了颜色，色块没收起', detail: '' });
          if (!document.querySelector('#main .thread-head[data-tag="red"]')) out.push({ where: '颜色', kind: '标了红，页顶没变红', detail: '' });
          if (!document.querySelector('#stream .trail li.now[data-tag="red"]') || !document.querySelector('#stream .toc-i[data-go="zz-t1"][data-tag="red"]')) out.push({ where: '颜色', kind: '标了红，路径或目录里这一页没变红', detail: '' });
          // 页顶引用那段放进一个淡红色块；页面背景不动，也不用渐变
          const RED = 'rgb(254, 235, 236)';
          const hd = getComputedStyle(document.querySelector('#main .thread-head'));
          if (hd.backgroundColor !== RED) out.push({ where: '颜色', kind: '标了红，页顶引用那段没放进淡红色块', detail: hd.backgroundColor });
          const sc = getComputedStyle(document.getElementById('stream-scroll'));
          if (sc.backgroundColor !== 'rgba(0, 0, 0, 0)' || sc.backgroundImage !== 'none') out.push({ where: '颜色', kind: '标了色的页，整个页面背景也变了色', detail: sc.backgroundColor + ' ' + sc.backgroundImage.slice(0, 40) });
        }
      }
      if (!document.querySelector('#rail .card[data-t="zz-t2"]')) out.push({ where: '备注页', kind: '备注的备注没显示在侧栏', detail: '' });
      if (document.querySelector('#rail .card.on')) out.push({ where: '备注页', kind: '换页后上一页的新备注还在', detail: '' });
      checkStream('备注页');
      document.getElementById('btn-map').click();
    },
    () => {
      const mv = document.getElementById('mapview');
      if (mv.hidden) { out.push({ where: '地图', kind: '没打开', detail: '' }); return; }
      // 一页一块：zz-t1 这一页只有一块，块里按先后是 zz-n1、zz-n2；跳到这一页的东西都在这块里，不会有第二个节点
      const blk = mv.querySelectorAll('.mblock[data-t="zz-t1"]');
      if (blk.length !== 1 || !mv.querySelector('.mblock[data-t="zz-t2"]')) out.push({ where: '地图', kind: '一页应该正好一块', detail: 'zz-t1 有 ' + blk.length + ' 块' });
      else {
        const rows = [...blk[0].querySelectorAll('.mb-q')].map((r) => r.dataset.qa);
        if (rows.join() !== 'zz-n1,zz-n2') out.push({ where: '地图', kind: '块里的问题不对或不是按先后排', detail: rows.join() });
        if ([...mv.querySelectorAll('[data-go="zz-t1"]')].some((el) => !blk[0].contains(el))) out.push({ where: '地图', kind: '块外面还有跳到同一页的节点', detail: '' });
        if (!blk[0].classList.contains('cur')) out.push({ where: '地图', kind: '没标出现在在哪一页', detail: '' });
      }
      if (!mv.querySelector('.mblock[data-t="zz-t2"] .mb-q[data-qa="zz-n3"]')) out.push({ where: '地图', kind: '备注的备注不在地图里', detail: '' });
      // 从 zz-n1 那一行往右分出 zz-t2 这一块
      if (!mv.querySelector('path[data-from="zz-n1"][data-to="t:zz-t2"]')) out.push({ where: '地图', kind: '备注不是从它出自的那一行分出去的', detail: '' });
      const box = (el) => ({ l: parseFloat(el.style.left), t: parseFloat(el.style.top), w: el.offsetWidth, h: el.offsetHeight });
      const all = [...mv.querySelectorAll('.mblock, .mn')].map(box);
      const hit = all.some((p, i) => all.some((q, j) => j > i && p.l < q.l + q.w && q.l < p.l + p.w && p.t < q.t + q.h && q.t < p.t + p.h));
      if (hit) out.push({ where: '地图', kind: '地图里有块叠在一起', detail: '' });
      // 颜色：页顶标的红，地图里那一页整块是淡红；在地图里给另一页标绿，地图不关、就地变绿
      const rb = mv.querySelector('.mblock[data-t="zz-t1"][data-tag="red"]');
      if (!rb) out.push({ where: '颜色', kind: '页顶标的红，地图里没显示', detail: '' });
      else if (getComputedStyle(rb).backgroundColor !== 'rgb(254, 235, 236)') out.push({ where: '颜色', kind: '地图里标了红的那一页，没有整块上色', detail: '' });
      const mp = mv.querySelector('.mcpick[data-cpick="zz-t2"]');
      if (!mp) out.push({ where: '颜色', kind: '地图里的块没有标颜色的小圆圈', detail: '' });
      else {
        mp.click();
        const g = document.querySelector('#cpop:not([hidden]) [data-color="green"]');
        if (!g) out.push({ where: '颜色', kind: '地图里点小圆圈没出色块', detail: '' });
        else {
          g.click();
          if (mv.hidden) out.push({ where: '颜色', kind: '在地图里标颜色，地图关掉了', detail: '' });
          if (!mv.querySelector('.mblock[data-t="zz-t2"][data-tag="green"]')) out.push({ where: '颜色', kind: '在地图里标了绿，那一块没变绿', detail: '' });
        }
      }
      mv.querySelector('.mb-q[data-qa="zz-check"]').click();
    },
    () => {
      if (!document.getElementById('mapview').hidden) out.push({ where: '地图', kind: '点了一行没关', detail: '' });
      if (document.querySelector('#main .thread-head') || !document.querySelector('#main .qa[data-qa="zz-check"]')) out.push({ where: '地图', kind: '点问题没跳回它那一页', detail: '' });
      if (!document.querySelector('#rail .card[data-t="zz-t1"][data-tag="red"]') || !document.querySelector('#main .cm[data-t="zz-t1"][data-tag="red"]')) out.push({ where: '颜色', kind: '标了红的备注，卡片或原文里划线的那段没变红', detail: '' });
      else if (getComputedStyle(document.querySelector('#rail .card[data-t="zz-t1"]')).backgroundColor !== 'rgb(254, 235, 236)') out.push({ where: '颜色', kind: '标了红的卡片，没有整块上色', detail: '' });
      if (document.getElementById('stream-scroll').dataset.tag) out.push({ where: '颜色', kind: '回到没标色的开头那一页，背景还带着颜色', detail: '' });
      pageScroll('来回跳之后');
      // 点一处已有的标记：要出「取消标记」，松开鼠标后的那次检查不能把工具条收回去
      if (!question().querySelector('mark.hl')) out.push({ where: '标记', kind: '存下的问题标记没显示', detail: '' });
      const mk = sample().querySelector('mark.hl');
      if (!mk) { out.push({ where: '标记', kind: '找不到回答里已有的标记', detail: '' }); return; }
      getSelection().removeAllRanges();
      mk.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      mk.click();
      // 工具条出来后页面滚了一下（比如刚跳过来、回答正在往下写）：工具条要还在
      document.getElementById('stream-scroll').dispatchEvent(new Event('scroll'));
    },
    () => {
      const bar = document.getElementById('selbar');
      const un = !bar.hidden && bar.querySelector('[data-sb="unmark"]');
      if (!un) { out.push({ where: '标记', kind: '点标记后没出「取消标记」（或一出来就被收回去了）', detail: '' }); return; }
      const n = sample().querySelectorAll('mark.hl').length;
      un.click();
      if (sample().querySelectorAll('mark.hl').length >= n) out.push({ where: '标记', kind: '点「取消标记」没取消', detail: '' });
      selectText(question(), 6, 9);
    },
    () => {
      const bar = document.getElementById('selbar');
      if (bar.hidden) { out.push({ where: '标记', kind: '在问题里选中文字后没出工具条', detail: '' }); return; }
      if (bar.querySelector('[data-sb="note"]')) out.push({ where: '标记', kind: '问题里的工具条不该有「问 Claude」', detail: '' });
      const n = question().querySelectorAll('mark.hl').length;
      bar.querySelector('[data-sb="mark"]').click();
      if (question().querySelectorAll('mark.hl').length <= n) out.push({ where: '标记', kind: '在问题里点「标记」没标上', detail: '' });
      document.getElementById('btn-map').click();
    },
    () => {
      const mv = document.getElementById('mapview');
      if (!mv.querySelector('.mn.mmark[data-qa="zz-check"][data-in="q"]')) out.push({ where: '地图', kind: '问题里的标记不在地图里', detail: '' });
      // 按住右键拖动：导图跟着鼠标挪，不出右键菜单。先把可见区域缩小，保证图比它大、挪得动
      const sc = document.getElementById('map-scroll');
      sc.style.cssText = 'flex:none;width:240px;height:160px';
      sc.scrollLeft = 100; sc.scrollTop = 20;
      const l0 = sc.scrollLeft, t0 = sc.scrollTop;
      const pe = (type, x, y, buttons) => sc.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: type === 'pointermove' ? -1 : 2, buttons, clientX: x, clientY: y }));
      pe('pointerdown', 200, 200, 2);
      pe('pointermove', 150, 170, 2);
      pe('pointerup', 150, 170, 0);
      if (sc.scrollLeft !== l0 + 50 || sc.scrollTop !== t0 + 30) out.push({ where: '地图', kind: '按住右键拖动，地图没跟着挪', detail: '横 ' + l0 + '→' + sc.scrollLeft + '，竖 ' + t0 + '→' + sc.scrollTop });
      if (sc.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }))) out.push({ where: '地图', kind: '在地图里点右键还会出右键菜单', detail: '' });
      sc.style.cssText = '';
      const a = mv.querySelector('.mn.mmark[data-qa="zz-check"][data-in="a"]');
      if (!a) { out.push({ where: '地图', kind: '回答里的标记不在地图里', detail: '' }); return; }
      a.click();
    },
    () => {
      if (!document.getElementById('mapview').hidden) out.push({ where: '地图', kind: '点了标记节点没关', detail: '' });
      const f = document.querySelector('#main .flash');
      if (!f || !(f.matches('.hl') || f.querySelector('.hl'))) out.push({ where: '地图', kind: '点了标记节点，没跳到那处标记', detail: '' });
      // 返回：一步步退回去。这一步是在同一页里跳到标记，退一步还在开头那一页
      const b = document.getElementById('btn-back');
      if (!b || b.disabled) { out.push({ where: '返回', kind: '跳过几次了，「返回」还是灰的', detail: '' }); return; }
      b.click();
    },
    () => {
      if (document.querySelector('#main .thread-head')) out.push({ where: '返回', kind: '在同一页里跳过去，退一步却换了页', detail: '' });
      document.getElementById('btn-back').click();
    },
    () => {
      if (!document.querySelector('#main .thread-head') || !document.querySelector('#stream .trail li.now')) out.push({ where: '返回', kind: '没退回之前看的备注页', detail: '' });
      document.getElementById('btn-map').click();
    },
    () => {
      const b = document.getElementById('btn-back');
      if (b.disabled) { out.push({ where: '返回', kind: '开着地图时「返回」是灰的', detail: '' }); return; }
      b.click();
      if (!document.getElementById('mapview').hidden) out.push({ where: '返回', kind: '开着地图时点「返回」没关上地图', detail: '' });
      if (!document.querySelector('#main .thread-head')) out.push({ where: '返回', kind: '关地图时换了页', detail: '' });
      b.click();
    },
    () => {
      if (document.querySelector('#main .thread-head')) out.push({ where: '返回', kind: '没退回开头那一页', detail: '' });
      // 退到进项目的第一步：「返回」还能点，带人出项目（回首页或这门课的页），不是灰的
      const bb = document.getElementById('btn-back');
      if (bb.disabled || !/^回到(首页|这门课的每一集)$/.test(bb.title)) out.push({ where: '返回', kind: '退到最开始了，「返回」是灰的或不带人出项目', detail: bb.title });
      // 左边的目录：回到开头那页，下面几级还在；点更深一层的页，跳过去
      const toc = document.querySelector('#stream .toc');
      if (!toc || !toc.querySelector('.toc-i[data-go="zz-t2"]')) { out.push({ where: '目录', kind: '回到开头那页后，下面几级不见了', detail: '' }); return; }
      if (!toc.querySelector('.toc-i.now[data-go=""]')) out.push({ where: '目录', kind: '在开头那页，没标出这一页', detail: '' });
      toc.querySelector('.toc-i[data-go="zz-t2"]').click();
    },
    () => {
      if (!document.querySelector('#main .thread-head') || !document.querySelector('#main .qa[data-qa="zz-n3"]')) out.push({ where: '目录', kind: '点目录里的一页，没跳过去', detail: '' });
      if (!document.querySelector('#stream .toc .toc-i.now[data-go="zz-t2"]') || !document.querySelector('#stream .toc .toc-i[data-go="zz-t1"]')) out.push({ where: '目录', kind: '跳过去以后目录不全，或没标出这一页', detail: '' });
      document.querySelector('#crumbs .crumb').click();
    },
    () => {
      // 往上走（点标题回开头那一页）不记新的一步，退回之前在开头那一页的那一步；不然「返回」会把人带回刚离开的备注页
      if (document.querySelector('#main .thread-head')) out.push({ where: '返回', kind: '点标题没回到开头那一页', detail: '' });
      if (!history.state || history.state.i !== 0) out.push({ where: '返回', kind: '点标题回开头那一页，多记了一步，「返回」会绕回刚离开的备注页', detail: 'i=' + (history.state && history.state.i) });
      // 新标签页直接打开一页备注的备注（没有上一步可退）：「返回」一层层往上走
      history.replaceState({ i: 0, t: 'zz-t2', pages: [] }, '', '#t=zz-t2');
      dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
    },
    () => {
      const b = document.getElementById('btn-back');
      if (!document.querySelector('#main .qa[data-qa="zz-n3"]')) { out.push({ where: '返回', kind: '没打开备注的备注那一页', detail: '' }); return; }
      if (b.disabled) out.push({ where: '返回', kind: '直接打开的备注页，「返回」是灰的', detail: '' });
      b.click();
    },
    () => {
      if (!document.querySelector('#main .thread-head') || !document.querySelector('#main .qa[data-qa="zz-n1"]')) out.push({ where: '返回', kind: '直接打开的备注页点「返回」，没回到它出自的那一页', detail: '' });
      document.getElementById('btn-back').click();
    },
    () => {
      if (document.querySelector('#main .thread-head') || !document.querySelector('#main .qa[data-qa="zz-check"]')) out.push({ where: '返回', kind: '再点「返回」，没回到开头那一页', detail: '' });
      if (!history.state || history.state.i !== 0) out.push({ where: '返回', kind: '一层层往上走时多记了步', detail: 'i=' + (history.state && history.state.i) });
    },
    () => {
      // 复述：复述过的白框，右上角的图标一直显示；没复述过的，鼠标不在上面时不显示。图标里没有字，提示是「复述」
      const ic = sample().querySelector('.rt[data-retell="zz-check"]');
      if (!ic) { out.push({ where: '复述', kind: '白框右上角没有复述图标', detail: '' }); return; }
      if (/\S/.test(ic.textContent)) out.push({ where: '复述', kind: '复述图标里有字，会混进回答的文字', detail: ic.textContent });
      if (ic.dataset.tip !== '复述') out.push({ where: '复述', kind: '复述图标的提示不是「复述」', detail: ic.dataset.tip || '' });
      if (!ic.classList.contains('on') || getComputedStyle(ic).opacity !== '1') out.push({ where: '复述', kind: '复述过的白框，图标没有一直显示', detail: '' });
      const other = document.querySelector('#main .rt:not(.on)');
      if (other && matchMedia('(hover: hover)').matches && getComputedStyle(other).opacity !== '0') out.push({ where: '复述', kind: '没复述过的白框，鼠标不在上面时图标也显示着', detail: '' });
      const a = sample().getBoundingClientRect(), b = ic.getBoundingClientRect();
      if (Math.abs(b.right - a.right) > 20 || Math.abs(b.top - a.top) > 20) out.push({ where: '复述', kind: '复述图标不在白框右上角', detail: '' });
      if (document.getElementById('btn-retells').hidden) out.push({ where: '复述', kind: '有过复述，顶栏没有「复述」', detail: '' });
      ic.click();
    },
    () => {
      // 复述页：看不到原来的回答；里面的问答都在；每张自己画的图都能收进思维模型，收过的标出来
      if (!document.querySelector('#main .rt-head')) { out.push({ where: '复述页', kind: '点复述图标，没打开那页复述', detail: '' }); return; }
      if (!document.querySelector('#main .qa[data-qa="zz-r1"]') || !document.querySelector('#main .qa[data-qa="zz-r2"]')) out.push({ where: '复述页', kind: '复述页里的问答没显示', detail: '' });
      if (document.querySelector('#main .qa[data-qa="zz-check"]')) out.push({ where: '复述页', kind: '复述页里还看得到原来的回答', detail: '' });
      if (document.querySelector('#main .rt')) out.push({ where: '复述页', kind: '复述页里的回答也有复述图标', detail: '' });
      const keeps = document.querySelectorAll('#main .qa[data-qa="zz-r1"] .keep');
      if (keeps.length !== 2) out.push({ where: '复述页', kind: '复述页里每张自己画的图都要能收进思维模型', detail: '有 ' + keeps.length + ' 个' });
      if (!document.querySelector('#main .keep.on[data-i="2"]') || document.querySelector('#main .keep.on[data-i="1"]')) out.push({ where: '复述页', kind: '收进思维模型的图没标对', detail: '' });
      if ([...keeps].some((k) => /\S/.test(k.textContent))) out.push({ where: '复述页', kind: '收进思维模型的按钮里有字，会混进回答的文字', detail: '' });
      const vis = (el) => !!el && el.offsetParent !== null;
      const toc = document.querySelector('#stream .toc'), inl = document.querySelector('#stream .trail.inline');
      if (vis(toc)) {
        const gos = [...toc.querySelectorAll('.toc-i')].map((x) => x.dataset.go);
        if (!toc.querySelector('.toc-i.now[data-go="zz-rt"]') || gos.indexOf('~r') < 0 || gos.indexOf('~r') > gos.indexOf('zz-rt')) out.push({ where: '目录', kind: '复述页没挂在「复述」下面，或没标出这一页', detail: gos.join() });
      }
      if (vis(inl)) {
        const li = inl.querySelectorAll('li');
        if (li.length !== 3 || !li[2].classList.contains('now') || !li[1].querySelector('[data-go="~r"]')) out.push({ where: '复述页', kind: '「这一页是怎么来的」不是 开头 → 复述 → 这一页', detail: inl.textContent });
      }
      checkStream('复述页');
      document.querySelector('#main .keep[data-i="1"]').click();
    },
    () => {
      const k = document.querySelector('#main .keep[data-i="1"]');
      if (!k || !k.classList.contains('on')) { out.push({ where: '复述页', kind: '点「收进思维模型」没收进', detail: '' }); return; }
      if (k.dataset.tip !== '已收进思维模型') out.push({ where: '复述页', kind: '收进以后提示没变', detail: k.dataset.tip || '' });
      k.click();
      if (document.querySelector('#main .keep.on[data-i="1"]')) out.push({ where: '复述页', kind: '再点一下没取消', detail: '' });
      document.querySelector('#main [data-goqa="zz-check"]').click();
    },
    () => {
      if (document.querySelector('#main .rt-head') || !document.querySelector('#main .qa[data-qa="zz-check"]')) { out.push({ where: '复述页', kind: '点「看原回答」没回到原来的白框', detail: '' }); return; }
      const f = document.querySelector('#main .flash');
      if (!f || !f.closest('.qa[data-qa="zz-check"]')) out.push({ where: '复述页', kind: '回到原来的白框，没闪一下', detail: '' });
      document.getElementById('btn-retells').click();
    },
    () => {
      // 复述合集：这个项目所有的复述，一次一张卡片；这一页上没有输入框
      if (!document.querySelector('#main .rt-list .rt-card[data-go="zz-rt"]')) out.push({ where: '复述合集', kind: '合集里没有这次复述', detail: '' });
      if (!document.getElementById('ask-form').hidden) out.push({ where: '复述合集', kind: '合集页上还有输入框', detail: '' });
      if (!document.getElementById('btn-retells').classList.contains('on')) out.push({ where: '复述合集', kind: '在合集页上，顶栏的「复述」没标出来', detail: '' });
      checkStream('复述合集');
      const c = document.querySelector('.rt-card[data-go="zz-rt"]');
      if (c) c.click();
    },
    () => {
      if (!document.querySelector('#main .rt-head')) out.push({ where: '复述合集', kind: '点一张卡片没打开那页复述', detail: '' });
      if (document.getElementById('ask-form').hidden) out.push({ where: '复述页', kind: '复述页没有输入框', detail: '' });
      document.querySelector('#stream .toc .toc-i[data-go="zz-t1"]').click();
    },
    () => {
      // 没复述过的回答：点图标，开一页新的复述，还没有问答，输入框请他用自己的话讲
      const ic = document.querySelector('#main .qa[data-qa="zz-n1"] .rt');
      if (!ic) { out.push({ where: '复述', kind: '备注页里的回答没有复述图标', detail: '' }); return; }
      if (ic.classList.contains('on')) out.push({ where: '复述', kind: '没复述过的回答，图标显示成复述过了', detail: '' });
      ic.click();
    },
    () => {
      const head = document.querySelector('#main .rt-head');
      if (!head) { out.push({ where: '新复述', kind: '点没复述过的回答上的图标，没开一页新的复述', detail: '' }); return; }
      if (document.querySelector('#main .qa')) out.push({ where: '新复述', kind: '新开的复述页里不该有问答', detail: '' });
      if (!head.querySelector('[data-goqa="zz-n1"]')) out.push({ where: '新复述', kind: '新开的复述页没连回原来的回答', detail: '' });
      if (document.getElementById('ask-form').hidden || document.getElementById('ask-input').placeholder !== '用自己的话讲讲') out.push({ where: '新复述', kind: '新开的复述页，输入框不对', detail: document.getElementById('ask-input').placeholder });
      document.getElementById('main').click();
    },
    () => {
      if (!document.querySelector('#main .rt-head')) { out.push({ where: '新复述', kind: '在新开的复述页里点一下空白，这一页就没了', detail: '' }); return; }
      document.getElementById('btn-back').click();
    },
    () => {
      if (document.querySelector('#main .rt-head') || !document.querySelector('#main .qa[data-qa="zz-n1"]')) out.push({ where: '新复述', kind: '从新开的复述页「返回」，没回到原来那页', detail: '' });
      const ic = document.querySelector('#main .qa[data-qa="zz-n1"] .rt');
      if (ic && ic.classList.contains('on')) out.push({ where: '新复述', kind: '一句没说就走了，图标却显示成复述过了', detail: '' });
      history.forward();
    },
    () => {
      if (!document.querySelector('#main .rt-head [data-goqa="zz-n1"]')) out.push({ where: '新复述', kind: '「返回」后再前进，那页新开的复述没回来', detail: '' });
      document.querySelector('#crumbs .crumb').click();
    },
    () => {
      // 删除备注：侧栏卡片上平时不露「删除」；点一下只变成「确定删除」，下面还挂着备注就说一共几条；点别处恢复
      const card = document.querySelector('#rail .card[data-t="zz-t1"]');
      const d = card && card.querySelector('[data-del="zz-t1"]');
      if (!d) { out.push({ where: '删除备注', kind: '侧栏卡片上没有「删除」', detail: '' }); return; }
      if (!card.classList.contains('on') && getComputedStyle(d).visibility !== 'hidden') out.push({ where: '删除备注', kind: '没点开的卡片上「删除」一直露着', detail: '' });
      d.click();
      const a = document.querySelector('#rail [data-del="zz-t1"]');
      if (!document.querySelector('#rail .card[data-t="zz-t1"]')) out.push({ where: '删除备注', kind: '点一下「删除」就删了，没让确定', detail: '' });
      if (!a || !a.classList.contains('arm') || a.textContent !== '连下面 1 条备注一起删' || getComputedStyle(a).visibility === 'hidden') out.push({ where: '删除备注', kind: '点一下「删除」，没变成「确定删除」，或没说下面还挂着几条备注', detail: a ? a.textContent : '' });
      document.getElementById('main').click();
      const b = document.querySelector('#rail [data-del="zz-t1"]');
      if (!b || b.classList.contains('arm') || b.textContent !== '删除') out.push({ where: '删除备注', kind: '点到别处，「确定删除」没恢复', detail: b ? b.textContent : '' });
      document.querySelector('#stream .toc .toc-i[data-go="zz-t2"]').click();
    },
    () => {
      // 备注页顶上也能删：点两下，删完回到它出自的那一页
      const d = document.querySelector('#main .thread-head [data-del="zz-t2"]');
      if (!d) { out.push({ where: '删除备注', kind: '备注页顶上没有「删除」', detail: '' }); return; }
      d.click();
      const a = document.querySelector('#main .thread-head [data-del="zz-t2"]');
      if (!a || a.textContent !== '确定删除') out.push({ where: '删除备注', kind: '备注页顶上点一下「删除」，没变成「确定删除」', detail: a ? a.textContent : '' });
      if (a) a.click();
    },
    () => {
      if (document.querySelector('#main .qa[data-qa="zz-n3"]') || !document.querySelector('#main .qa[data-qa="zz-n1"]')) out.push({ where: '删除备注', kind: '在备注页上删掉它，没回到它出自的那一页', detail: '' });
      if (document.querySelector('#rail .card[data-t="zz-t2"], #stream .toc .toc-i[data-go="zz-t2"], #main .cm[data-t="zz-t2"]')) out.push({ where: '删除备注', kind: '删掉的备注还在侧栏、目录或原文的划线里', detail: '' });
      document.querySelector('#crumbs .crumb').click();
    },
    () => {
      const d = document.querySelector('#rail [data-del="zz-t1"]');
      if (!d) { out.push({ where: '删除备注', kind: '开头那一页的卡片上没有「删除」', detail: '' }); return; }
      d.click();
      document.querySelector('#rail [data-del="zz-t1"]').click();
      if (document.querySelector('#rail .card[data-t="zz-t1"], #stream .toc .toc-i[data-go="zz-t1"], #main .cm[data-t="zz-t1"]')) out.push({ where: '删除备注', kind: '点两下「删除」，卡片、目录里的那一页或原文的划线还在', detail: '' });
      if (!document.querySelector('#main .qa[data-qa="zz-check"]')) out.push({ where: '删除备注', kind: '删了备注，原来的回答也不见了', detail: '' });
      checkStream('删除备注以后');
    },
    async () => {
      // 交互动画：沙箱 iframe 里有本地 GSAP，模型脚本能跑、按内容报高度；它读不到父页面、用不了 localStorage。
      await new Promise((resolve) => setTimeout(resolve, 300));
      let slot = sample().querySelector('.anim-slot');
      if (!slot) { out.push({ where: '交互动画', kind: '样例没有交互动画的槽位', detail: '' }); return; }
      await new Promise((resolve) => setTimeout(resolve, 600));
      slot = sample().querySelector('.anim-slot');
      let frame = null;
      frame = slot && slot.querySelector('iframe.anim-frame');
      if (!slot) { out.push({ where: '交互动画', kind: '滚动后槽位不见了', detail: '' }); return; }
      if (!frame) { out.push({ where: '交互动画', kind: '没有挂上 iframe', detail: (slot.textContent || '').slice(0, 60) }); return; }
      if (frame.getAttribute('sandbox') !== 'allow-scripts') out.push({ where: '交互动画', kind: 'iframe 的 sandbox 应该是 allow-scripts', detail: String(frame.getAttribute('sandbox')) });
      const sd = frame.getAttribute('srcdoc') || '';
      for (const want of ["default-src 'none'", "script-src 'unsafe-inline'", 'gsap', 'anim-box']) if (!sd.includes(want)) out.push({ where: '交互动画', kind: 'srcdoc 里少了 ' + want, detail: '' });
      const msgs = window.__VL_ANIM_TEST.msgs.map((m) => (m.__vlAnimTest === 'tick' ? 'tick:' + m.p : m.__vlAnimTest));
      for (const want of ['done', 'blocked', 'ls-blocked']) if (!msgs.includes(want)) out.push({ where: '交互动画', kind: 'iframe 里没有收到 ' + want, detail: msgs.slice(-10).join(',') });
      if (msgs.includes('leak') || msgs.includes('ls')) out.push({ where: '交互动画', kind: '沙箱里还能读到父页面或 localStorage', detail: msgs.join(',') });
      if (document.body.getAttribute('data-anim-leak')) out.push({ where: '交互动画', kind: 'iframe 改到了父页面的 DOM', detail: '' });
    },
  ];
  let i = 0;
  function next() {
    if (i === steps.length) {
      for (const e of window.__VL_ERRORS) out.push({ where: '-', kind: '脚本报错', detail: e });
      const pre = document.createElement('pre');
      pre.id = 'vl-check';
      pre.textContent = JSON.stringify(out);
      document.body.appendChild(pre);
      return;
    }
    let r = null;
    try { r = steps[i++](); } catch (e) { out.push({ where: '-', kind: '检查脚本出错', detail: String(e) }); }
    if (r && typeof r.then === 'function') {
      r.then(() => setTimeout(next, 0), (e) => { out.push({ where: '-', kind: '检查脚本出错', detail: String(e) }); setTimeout(next, 0); });
    } else setTimeout(next, 400);
  }
  setTimeout(next, 2500);
})();
</script>`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-check-'));
const file = path.join(tmp, 'index.html');
fs.writeFileSync(file, pageHtml.replace('<div class="app"', probe + '\n<div class="app"').replace(/<\/html>\s*$/, runner + '\n</html>\n'));

let total = 0;
for (const [label, size] of [['宽屏', '1500,900'], ['中等窗口', '1143,1000'], ['大屏', '2048,1100'], ['手机', '390,844']]) {
  let dom = '';
  try {
    dom = execFileSync(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--window-size=${size}`, '--virtual-time-budget=60000', '--dump-dom', 'file://' + file],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], timeout: 120000 });
  } catch (e) {
    console.error(`${label}：Chrome 没跑完（${e.message.split('\n')[0]}）`);
    total++;
    continue;
  }
  const m = dom.match(/<pre id="vl-check">([\s\S]*?)<\/pre>/);
  if (!m) { console.error(`${label}：没拿到检查结果，页面可能没加载完。`); total++; continue; }
  const issues = JSON.parse(m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'));
  const seen = new Set();
  const uniq = issues.filter((x) => { const k = x.where + x.kind + x.detail; if (seen.has(k)) return false; seen.add(k); return true; });
  if (!uniq.length) { console.log(`${label}（${size.replace(',', '×')}）：没问题。自己画的图和现成格式都画出来了，边讲边画的图话在图里、翻过去变淡；备注对齐、能点开、单击能展开成整页、能标颜色；左边的目录只列页、一页一行、备注页缩进、不贴正文；没有备注的页在窗口正中，大窗口里跟着放大；能标记、能取消标记、问题里也能标记、能加新备注；地图一页一块、能跳，标记在地图里、点了能跳到那处标记，按住右键能拖动地图；「返回」能一步步退回去，往上走不多记步，直接打开的备注页一层层往上，退到头带人出项目；复述图标、复述页、收进思维模型、复述合集、新开复述都对；备注能删，点两下才删，连同下面挂着的一起删；图上压在一起的字会自己让开、出到图外的字会拉回来，没压着的不动；答案卡片能调大小（−/+ 每次 5%、滑杆 50–200%、点百分比回 100%、Ctrl+滚轮），缩小时备注卡片还对得准；数据图（chart）用 Vega-Lite 画出来、轴名和图例都在，页面重画后还在；对话框里的回答模型按 DSH 目录分组，选了模型出思考强度（默认项标模型默认），改选写 localStorage，选回默认清掉；交互动画在沙箱 iframe 里用本地 GSAP 跑起来（同步时间线），读不到父页面和 localStorage。`); continue; }
  total += uniq.length;
  console.log(`${label}（${size.replace(',', '×')}）：${uniq.length} 处问题`);
  for (const x of uniq) console.log(`- [${x.where}] ${x.kind}${x.detail ? '：' + x.detail : ''}`);
}

// ---- bundle 追加的检查：面板主题与页面挂载点 -----------------------------------
// 页面在 DSH 面板里由 iframe 承载：Host 把 ?theme=dark|light 写进 <html data-theme>，
// 面板切换深浅色时再用 postMessage 原地换（不刷新，回答写一半也不会丢）。
// 这里用 file:// + ?theme=dark 真跑一遍，确认调色板真的换了。
const themeRunner = `<script>
(() => {
  const out = [];
  const html = document.documentElement;
  if (html.dataset.theme !== 'dark') out.push({ where: '主题', kind: '?theme=dark 没有写进 data-theme', detail: String(html.dataset.theme) });
  const style = getComputedStyle(html);
  const paper = style.getPropertyValue('--paper').trim().toLowerCase();
  // 深色用 DSH 的灰黑（壳的底色 #191919），不再是上游那套蓝黑。
  if (paper !== '#191919') out.push({ where: '主题', kind: 'dark 主题的 --paper 不对', detail: paper });
  if (!/dark/.test(style.colorScheme)) out.push({ where: '主题', kind: 'color-scheme 没跟着切', detail: style.colorScheme });
  if (html.dataset.base !== '/dsh-vibe-learning') out.push({ where: '挂载点', kind: 'data-base 不是 /dsh-vibe-learning', detail: String(html.dataset.base) });
  // 页面挂在前缀下：任何 href/src 都不许指到前缀外面去（file:// 与相对路径除外）。
  const absolute = [];
  for (const el of document.querySelectorAll('a[href], link[href], script[src]')) {
    const url = el.getAttribute('href') || el.getAttribute('src') || '';
    const rooted = url.charAt(0) === '/';
    const inside = url.indexOf('/dsh-vibe-learning/') === 0;
    const protocolRelative = url.indexOf('//') === 0;
    if ((rooted && !inside) || protocolRelative) absolute.push(el.tagName.toLowerCase() + '=' + url);
  }
  if (absolute.length > 0) out.push({ where: '挂载点', kind: '页面里有前缀外的绝对地址', detail: absolute.join(', ') });
  const home = document.querySelector('a.btn.home');
  if (home === null || home.getAttribute('href') !== '../') {
    out.push({ where: '挂载点', kind: '小房子没有指回学习首页', detail: String(home && home.getAttribute('href')) });
  }
  // 面板用 postMessage 把壳的调色板送进来。这里模拟一次，确认页面真的把变量写到 <html> 上。
  window.postMessage({ type: 'dsh-vibe-learning:palette', theme: 'dark', vars: { '--paper': '#123456', '--ink': '#abcdef' } }, '*');
  setTimeout(() => {
    const root = document.documentElement;
    const paper = getComputedStyle(root).getPropertyValue('--paper').trim().toLowerCase();
    if (paper !== '#123456') out.push({ where: '主题', kind: 'panel palette 没有写进 --paper', detail: paper });
    const ink = getComputedStyle(root).getPropertyValue('--ink').trim().toLowerCase();
    if (ink !== '#abcdef') out.push({ where: '主题', kind: 'panel palette 没有写进 --ink', detail: ink });
    const pre = document.createElement('pre');
    pre.id = 'vl-theme';
    pre.textContent = JSON.stringify(out);
    document.body.appendChild(pre);
  }, 250);
})();
</script>`;

const themeFile = path.join(tmp, 'theme.html');
fs.writeFileSync(themeFile, pageHtml.replace(/<\/html>\s*$/, themeRunner + '\n</html>\n'));
{
  let dom = '';
  try {
    dom = execFileSync(
      chrome,
      ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--window-size=1500,900', '--virtual-time-budget=8000', '--dump-dom', 'file://' + themeFile + '?theme=dark'],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], timeout: 120000 },
    );
  } catch (e) {
    console.error(`主题：Chrome 没跑完（${e.message.split('\n')[0]}）`);
    total++;
  }
  if (dom !== '') {
    const found = dom.match(/<pre id="vl-theme">([\s\S]*?)<\/pre>/);
    if (!found) {
      console.error('主题：没拿到检查结果，页面可能没加载完。');
      total++;
    } else {
      const issues = JSON.parse(found[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'));
      if (issues.length === 0) {
        console.log('主题与挂载点（1500×900，?theme=dark）：没问题。data-theme 生效、--paper 换成深色、color-scheme 跟着切；页面以 /dsh-vibe-learning 为根，没有前缀外的绝对地址。');
      } else {
        total += issues.length;
        console.log(`主题与挂载点（1500×900，?theme=dark）：${issues.length} 处问题`);
        for (const issue of issues) console.log(`- [${issue.where}] ${issue.kind}${issue.detail ? '：' + issue.detail : ''}`);
      }
    }
  }
}

// ---- 首页：面板工作台的排版与交互 ---------------------------------------------
// 首页只依赖注入的 JSON（不起服务），所以可以像学习页一样用 file:// 跑。
const HOME_TOPICS = [
  { slug: 'hq1', title: '复利是怎么让钱越滚越多的？', scope: '弄懂利滚利', count: 3, last: '为什么时间比本金更关键？', at: new Date(Date.now() - 2 * 3600e3).toISOString(), preparing: false, course: null },
  { slug: 'hq2', title: '飞机为什么能飞起来', scope: '弄懂升力从哪来', count: 0, last: '', at: new Date(Date.now() - 5 * 60e3).toISOString(), preparing: true, course: null },
  { slug: 'hq3', title: 'TCP 和 UDP 到底差在哪', scope: '', count: 2, last: '为什么视频通话不怕丢包？', at: new Date(Date.now() - 3 * 86400e3).toISOString(), preparing: false, course: null },
  { slug: 'hq4', title: '大模型是怎么一个字一个字写出回答的', scope: '', count: 7, last: '注意力机制在做加权求和吗？', at: new Date(Date.now() - 20 * 86400e3).toISOString(), preparing: false, course: null },
];
const HOME_SVG = '<svg viewBox="0 0 720 200"><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8"><path d="M0 0L10 5L0 10z" style="fill:var(--accent)"/></marker></defs><rect x="20" y="40" width="200" height="80" rx="10" style="fill:var(--accent-soft);stroke:var(--accent)"/><text x="120" y="86" text-anchor="middle" font-size="16" style="fill:var(--ink)">本金</text><line x1="220" y1="80" x2="400" y2="80" style="stroke:var(--accent)" marker-end="url(#arrow)"/></svg>';
const HOME_MODELS = [
  { slug: 'hq1', project: '复利是怎么让钱越滚越多的？', qa: 'q1', thread: '~r', i: 1, title: '复利在滚什么', alt: '本金滚起来', svg: HOME_SVG, at: new Date(Date.now() - 3600e3).toISOString() },
  { slug: 'hq4', project: '大模型是怎么写字的', qa: 'q2', thread: '~r', i: 1, title: '逐个词生成', alt: '一个一个词', svg: HOME_SVG, at: new Date(Date.now() - 4 * 86400e3).toISOString() },
];

const homeRunner = `<script>
(() => {
  const out = [];
  const $ = (id) => document.getElementById(id);
  const rows = document.querySelectorAll('#list .row');
  const models = document.querySelectorAll('#mlist .model');
  const columns = $('columns');
  const hasTopics = rows.length > 0;
  if (hasTopics) {
    if (rows.length !== 4) out.push({ where: '首页', kind: '项目行数不对', detail: String(rows.length) });
    if (models.length !== 2) out.push({ where: '首页', kind: '思维模型卡数不对', detail: String(models.length) });
    if (!$('empty').hidden) out.push({ where: '首页', kind: '有项目时空状态还在' });
    if (columns.hidden) out.push({ where: '首页', kind: '有项目时列表没显示' });
    if (!$('starters').hidden) out.push({ where: '首页', kind: '有项目时试用卡还显示' });
    if (!$('filter').hidden) out.push({ where: '首页', kind: '4 个项目就出现了筛选框' });
    const hrefs = [...models].map((a) => a.getAttribute('href') || '');
    if (!hrefs.every((href) => href.indexOf('./') === 0 && href.indexOf('#t=') > 0)) out.push({ where: '首页', kind: '思维模型的深链不对', detail: hrefs.join(' ') });
    if (![...models].every((a) => a.querySelector('.dw svg'))) out.push({ where: '首页', kind: '思维模型没有画出来' });
    if (![...rows].some((row) => row.querySelector('.dot'))) out.push({ where: '首页', kind: '正在准备的项目没有状态点' });
    const del = document.querySelector('#list .row-del');
    if (!del) out.push({ where: '首页', kind: '项目行没有删除按钮' });
    else {
      del.click();
      if (!del.classList.contains('arm') || del.textContent !== '确定删除') out.push({ where: '首页', kind: '删除没有变成确定删除', detail: del.textContent });
      document.body.click();
      if (del.classList.contains('arm') || del.textContent !== '删除') out.push({ where: '首页', kind: '点别处没有把删除恢复', detail: del.textContent });
    }
    const tracks = getComputedStyle(columns).gridTemplateColumns.split(' ').filter(Boolean).length;
    if (innerWidth >= 1080 && tracks !== 2) out.push({ where: '首页', kind: '宽屏不是两栏', detail: String(tracks) });
    if (innerWidth < 1080 && tracks !== 1) out.push({ where: '首页', kind: '窄屏不是单栏', detail: String(tracks) });
  } else {
    if ($('starters').children.length !== 3) out.push({ where: '首页', kind: '空状态试用卡不是 3 个', detail: String($('starters').children.length) });
    if (!columns.hidden) out.push({ where: '首页', kind: '空状态还显示列表' });
    if ($('empty').hidden) out.push({ where: '首页', kind: '空状态没显示' });
  }
  const se = document.scrollingElement;
  if (se.scrollHeight > innerHeight + 1) out.push({ where: '首页', kind: '整页会滚动', detail: se.scrollHeight + ' > ' + innerHeight });
  if (se.scrollWidth > innerWidth + 1) out.push({ where: '首页', kind: '横向溢出', detail: se.scrollWidth + ' > ' + innerWidth });
  // 首页输入框里的回答模型标签：复用 DSH 的模型目录（注入的 window.__VL_MODELS），和问答页一样不另占一行
  const chip = $('model-chip');
  if (!chip || chip.hidden) out.push({ where: '首页', kind: '首页输入框里没有回答模型标签' });
  else {
    if ($('model-chip-name').textContent !== 'Model One') out.push({ where: '首页', kind: '首页模型标签默认文案不对', detail: $('model-chip-name').textContent });
    const comp = chip.closest('.composer').getBoundingClientRect();
    const cr = chip.getBoundingClientRect();
    if (cr.top < comp.top - 1 || cr.bottom > comp.bottom + 1) out.push({ where: '首页', kind: '模型标签跑到输入框外面了', detail: '' });
    chip.click();
    const pop = $('model-pop');
    if (!pop || pop.hidden) out.push({ where: '首页', kind: '首页点模型标签没弹出菜单' });
    else {
      const pr = pop.getBoundingClientRect();
      if (pr.top < 4 || pr.bottom > innerHeight - 4 || pr.left < 4 || pr.right > innerWidth - 4) out.push({ where: '首页', kind: '首页模型菜单超出了窗口', detail: JSON.stringify({ top: Math.round(pr.top), bottom: Math.round(pr.bottom), left: Math.round(pr.left), right: Math.round(pr.right), w: innerWidth, h: innerHeight }) });
      if (!(pr.bottom <= comp.top + 2 || pr.top >= comp.bottom - 2)) out.push({ where: '首页', kind: '首页模型菜单压在输入框上了', detail: '' });
      const items = [...pop.querySelectorAll('.mpop-i')];
      const names = [...pop.querySelectorAll('.mpop-grp')].map((x) => x.textContent).join(',');
      if (names !== 'Provider One,Provider Two') out.push({ where: '首页', kind: '首页模型菜单没按 provider 分组', detail: names });
      if (items.length !== 3) out.push({ where: '首页', kind: '首页模型菜单条目数不对', detail: String(items.length) });
      const m1 = items.find((b) => b.dataset.mp === 'model' && b.textContent.includes('Model One'));
      if (m1) m1.click();
      if (pop.hidden) out.push({ where: '首页', kind: '首页选带思考强度的模型后菜单不该直接关' });
      const maxBtn = [...pop.querySelectorAll('.mpop-i')].find((b) => b.textContent.includes('Max'));
      if (maxBtn) maxBtn.click();
      if ($('model-chip-name').textContent !== 'Model One · Max') out.push({ where: '首页', kind: '首页选完模型/思考强度标签没更新', detail: $('model-chip-name').textContent });
      let stored = null; try { stored = JSON.parse(localStorage.getItem('dvl-model') || 'null'); } catch { /* 无效 JSON */ }
      if (!stored || stored.provider !== 'p1' || stored.model !== 'm1' || stored.reasoningEffort !== 'max') out.push({ where: '首页', kind: '首页选择没写进 dvl-model', detail: JSON.stringify(stored) });
      chip.click();
      const defBtn = [...pop.querySelectorAll('.mpop-i')].find((b) => b.dataset.mp === 'default');
      if (defBtn) defBtn.click();
      if (localStorage.getItem('dvl-model') != null) out.push({ where: '首页', kind: '首页选回默认没清掉 dvl-model' });
    }
  }
  if (new URLSearchParams(location.search).get('theme') === 'dark' && document.documentElement.dataset.theme !== 'dark') {
    out.push({ where: '首页', kind: '?theme=dark 没生效', detail: String(document.documentElement.dataset.theme) });
  }
  const pre = document.createElement('pre');
  pre.id = 'vl-home';
  pre.textContent = JSON.stringify(out);
  document.body.appendChild(pre);
})();
</script>`;

function writeHomeFile(name, data, query) {
  const file = path.join(tmp, name);
  const html = homeHtml(ASSETS, { ...data, page: 1, embed: 'iframe' })
    .replaceAll('"_vendor/', '"' + VENDOR + '/')
    .replace('</main>', '</main>\n<script>window.__VL_MODELS = ' + JSON.stringify(MODELS).replace(/</g, '\\u003c') + ';</script>')
    .replace(/<\/html>\s*$/, homeRunner + '\n</html>\n');
  fs.writeFileSync(file, html);
  return 'file://' + file + (query || '');
}

const homePasses = [
  ['宽屏', writeHomeFile('home-data-1440.html', { topics: HOME_TOPICS, models: HOME_MODELS }), '1440,900'],
  ['中等窗口', writeHomeFile('home-data-1000.html', { topics: HOME_TOPICS, models: HOME_MODELS }), '1000,760'],
  ['空状态', writeHomeFile('home-empty.html', { topics: [], models: [] }, '?theme=dark'), '1440,900'],
];

for (const [label, url, size] of homePasses) {
  let dom = '';
  try {
    dom = execFileSync(
      chrome,
      ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--window-size=${size}`, '--virtual-time-budget=12000', '--dump-dom', url],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], timeout: 120000 },
    );
  } catch (e) {
    console.error(`首页 ${label}：Chrome 没跑完（${e.message.split('\n')[0]}）`);
    total++;
    continue;
  }
  const found = dom.match(/<pre id="vl-home">([\s\S]*?)<\/pre>/);
  if (!found) {
    console.error(`首页 ${label}：没拿到检查结果，页面可能没加载完。`);
    total++;
    continue;
  }
  const issues = JSON.parse(found[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'));
  if (issues.length === 0) {
    console.log(`首页 ${label}（${size.replace(',', '×')}）：没问题。项目行带记号、正在准备有状态点、删除两下确认；思维模型的图清理后画进卡片、深链带项目；输入框里的回答模型标签能按 DSH 目录选模型和思考强度，写 dvl-model；宽屏两栏、窄屏单栏；页面不整页滚动、不横向溢出。`);
  } else {
    total += issues.length;
    console.log(`首页 ${label}（${size.replace(',', '×')}）：${issues.length} 处问题`);
    for (const issue of issues) console.log(`- [${issue.where}] ${issue.kind}${issue.detail ? '：' + issue.detail : ''}`);
  }
}

fs.rmSync(tmp, { recursive: true, force: true });
process.exit(total ? 1 : 0);
