# dsh-vibe-learning

[Vibe Learning](https://github.com/Tasihi89/vibe-learning) 在 DSH 里的应用形态：
左边栏「学习」，主面板里就是那个学习页。问一句想学什么，导师（`ctx.llm`）一边讲一边画一张图；
哪段没懂可以选中追问，想检查自己懂没懂就用自己的话复述一遍。

上游是一个跑在 Mac 上的独立网页应用（Node 小服务 + 浏览器页 + `claude -p`）。这个 bundle 把它搬进 DSH：

| 上游 | 这里 |
|---|---|
| `serve.mjs`（127.0.0.1:4178 独立服务） | Host 半，挂在 DSH 自己的 `webServer` 上：`/dsh-vibe-learning/…` |
| `claude -p`（Opus / effort high） | `ctx.llm`（`prepareCall` + `stream`），默认用当前会话的模型选择 |
| `~/.vibe-learning/<项目>/` | `$DSH_HOME/vibe-learning/<项目>/` |
| 浏览器标签页里的学习页 | 主面板里的 iframe（页面代码基本原样保留） |
| 安装脚本、`Vibe Learning.app` | bundle 的 `cordis.patch.yml` 一行 |

## 装上以后

- 侧栏「学习」→ 首页：写一句话开新项目，或点开之前学过的。
- 项目页：中间问答、右边备注、左边目录、顶上地图；选中一段 → 「问 Claude」；回答右上角 → 复述。
- agent 工具：`vibe_learning_list` / `vibe_learning_create` / `vibe_learning_link`，
  让会话里的 agent 帮你开项目、把本机文件作为资料传进去。

数据（`topic.json`、`data/qa/<id>.json`、`files/`、`_deleted/`）的格式与上游 `schema.md` 一致。

## 回答模型 / 思考强度（对话框里选）

- **和 DSH 的输入框一样，模型选择不另占一行**：输入框里面左边是一个小标签（当前模型名，例如 `deepseek-flash ▾`；
  选了思考强度就是 `deepseek-flash · Max ▾`）。点它在输入框**上方**弹菜单（`position: fixed`，按窗口高度限高、可滚）：
  先按 provider 分组列模型（第一项「跟随 DSH 默认」，带思考强度的模型右边有 `›`），点有 efforts 的模型再进一层
  列该模型的 `reasoning.efforts`（首项「默认（<defaultEffort 名>）」，下面每项用 DSH 的 `name`，description 作为小字）；
  没有 efforts 的模型选完直接关。`‹` 返回模型列表，Esc / 点外面 / 窗口 resize 关掉。
  模型列表与思考强度来自 DSH 自己的 `modelController.catalog()`（host 的 `GET …/api/models`，首页级和
  `/dsh-vibe-learning/<slug>/api/models` 都有——页面在 `/<slug>/` 下，相对 `api/models` 落在项目路由），不另配一份。
- 选择记在本机 `localStorage` 的 `dvl-model`（所有项目共用）：`{ provider, model, reasoningEffort? }`；
  选回「跟随 DSH 默认」就清掉记录。**只影响之后的问题**：
  `POST …/api/ask` 的可选 `route: { provider, model, reasoningEffort? }` 会成为这一次 `ctx.llm.prepareCall`
  的 config 里的 provider/model/reasoningEffort（不改 `cordis.patch.yml`）；`route` 形状不合法就当没传，
  仍走 `resolveRoute`（行配置 provider/model，否则 `agentDefaultModel.currentSelection()`）。
  换模型时思考强度先回到「默认」；新模型没有该 effort 时会把它从记录里清掉。
- `GET /api/models`（及 `<slug>/api/models`）→ `{ ok: true, catalog, baseline }`：`catalog` 是 DSH `modelController.catalog()` 原样；
  `baseline` 是本插件不带 route 时会用的 `{ provider, model, reasoningEffort? }`，给「跟随 DSH 默认」标模型名。
  没有 `modelController` 时返回 `{ ok: false, error: 'unavailable' }`，页面把模型标签藏起来（输入框不受影响）。
- **首页（开新项目）的输入框里也有同一颗模型标签**（`assets/home.html` 的 `.mchip` + `.mpop`）：点是 `GET /dsh-vibe-learning/api/models`
  （首页级路由），菜单样式/分组/思考强度/`dvl-model` 存储和问答页一致；选好后进入新项目，第一问由学习页读取同一个
  `localStorage` 的 `dvl-model` 带 `route` 发出。首页没有 `.ask-row`，菜单锚点用 `chip.closest('.ask-row') || chip.closest('.composer')`。
  首页的 `loadModels()` 在脚本末尾调用；`verify-dom` 的首页用例注入 `window.__VL_MODELS`（file:// 没法 fetch）并检查标签、分组、选 Max、写回默认。
- **菜单不超框**：`openModelPop` 会比较输入框上方/下方的剩余空间——首页输入框靠上，下面空间大，菜单贴着输入框下沿往下弹；
  问答页输入框在底部，仍往上弹。`maxHeight` 也被限制在所选方向的空间内（80–420px，超出滚动）。

## 交互动画（anim）：沙箱 iframe + GSAP

回答里多了一种 view kind `anim`：模型给 `html` / `css` / `js`（加上 `title` `alt` `height`），学习页把它放进
`sandbox="allow-scripts"`（**没有** `allow-same-origin`）的 iframe，用本地 GSAP 3.15.1 跑。
不是往主页面里写脚本：iframe 是 opaque origin，读不到父页面 DOM、`localStorage`、cookie，也调不了 `api/*`；
srcdoc 带 CSP `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:`——
不能联网、不能加载外链资源。

- `assets/vendor/gsap/`：`gsap.min.js` + `DrawSVGPlugin` `MotionPathPlugin` `MorphSVGPlugin` `Flip` `Draggable`
  `InertiaPlugin` `Physics2DPlugin` `SplitText` `TextPlugin` `CustomEase`（npm `gsap@3.15.1` 的 `dist/*.min.js` 原样；
  许可见 `NOTICE.txt`，GSAP 现在免费）。页面在挂第一块 anim 时 `fetch('../_vendor/gsap/…')` 读一次并缓存，
  再把它内联进 iframe 的 srcdoc（每个 iframe 约 230KB；离线、file:// 检查都能跑）。
- `RENDER.anim` 只放一个 `.anim-slot[data-anim]` 占位（payload 是转义后的 JSON），整块内容进了页面以后
  `renderAnims(root)` 才挂 iframe；`renderStream` / `renderPending` 都会调用。`#rail` / `.card` 里不挂 iframe：
  `RENDER.anim(v, true)` 只显示一行「展开看整页」。
- iframe 内联运行时：跑模型 `js`（之前先放 `gsap` + 注册插件 + 运行时，所以模型 script 的语法错误也会经 `error`
  事件报回父页面），报 `ready` / `height`（body 实际高度；load + `ResizeObserver` + 80/400ms 定时补测）；
  收到父页面 `theme` 消息后把新的 CSS 变量写到自己的 `:root`。父页面按 `event.source === iframe.contentWindow`
  认出是哪个 anim，设 iframe 高度（80–1200px）；收到 `error` 会在槽下面加一行「这段交互动画没跑起来：…」。
- 传给 iframe 的变量：`--paper --sheet --ink* --rule --accent* --marker* --ok* --r-* --f-body --f-mono`；
  默认 `html,body{background:var(--sheet);color:var(--ink)}`（不用透明，否则 iframe 是白的）。深浅色切换时
  `__VL_THEME_SYNC` 里的 `syncAnimTheme()` 往所有 anim iframe postMessage 新变量。
- 限额：`html`+`css`+`js` ≤ 24,000 字符（spec 说 ≤20KB，超过显示提示而不是执行）；`height` 初值 120–900。
- 回答规格 `answer-spec.md` 新增「交互动画（anim）」一节：什么时候用（连续运动 / 滑块 / 按钮 / 重播）、三个字段怎么写、
  GSAP 与插件怎么用、沙箱硬限制（不能 parent / localStorage / fetch / 外链 / alert）、别重复 `let/const` 等。
- 已知：每次 `renderStream` 重画都会重建 iframe → 动画从头播（以后可缓存节点）；无头 Chrome 的
  `--virtual-time-budget` 不推进沙箱 iframe 的 rAF/定时器，所以 verify-dom 的 anim 样例用 `tl.progress(1)` 同步走完再收回调；
  真实时间行为（点开始后状态推进、高度、主题 postMessage、沙箱隔离）用 CDP 探针验证过。

## 开发

```powershell
npm install
npm run build      # lib/client.js + lib/index.js + lib/pages.js + lib/test/*
npm run typecheck
npm run verify     # build + 双 tsconfig + verify-client + 单测 + verify-dom（无头 Chrome，4 个视口）
```

- `verify-dom` 用的浏览器按 `CHROME` 环境变量找，缺省试 Windows / macOS 的常见路径。
- `assets/` 是上游的运行时代码（页面、`answer-spec.md`、`topic-spec.md`、`vendor/`），
  改动只有下面「上游同步」里列的那几处；其余保持原样，方便对比。

## 上游同步

从上游 `Tasihi89/vibe-learning@a3c73c5` 复制：`template.html`、`home.html`、`answer-spec.md`、
`topic-spec.md`、`vendor/**`、图标（`mac/icon.svg`）。上游 MIT，见 `assets/LICENSE.upstream`。

为了让页面活在本 bundle 的前缀下，`assets/` 里改了这些地方（其余不动）：

1. `template.html`：4 处 `/_vendor/…` → `../_vendor/…`（页面地址是 `/dsh-vibe-learning/<slug>/`）。
2. `template.html`：小房子的 `href="/"` → `href="../"`；「回到首页」用的 `'/'` 改成 `BASE`
   （渲染时注入的 `/dsh-vibe-learning`），课程分支删掉。
3. **`home.html` 已整体替换**为「面板工作台」（见下节「首页」）。只保留契约：`#q` / `#go` / `#status` /
   `#starters` / `#list` / `#mlist`、`POST api/new`、`DELETE api/project`、思维模型的 DOMPurify 清理 + id 前缀、
   `_vendor/…` 相对路径。这个文件不再跟随上游。
4. 两个页面：支持 `?theme=dark|light`（`:root[data-theme]`），并监听面板发来的 `postMessage`，
   切换深浅色时原地换调色板（不刷新，回答写一半也不会丢）。
5. `template.html`：`connectLocal()` 从「只认 http(s)」改成「只排除 `file:`」。
   DSH 桌面版用自定义 scheme（`dsh-app://`）把页面发下来，原来那句判断会让学习页以为没有本机服务。

## 首页（面板工作台）

首页不是落地页，是工作台：上面一句话开新项目，下面左栏是学过的项目、右栏是收进来的思维模型。

- **左栏「我的学习」**：一行一个项目（记号 + 标题 + 最近一问 + 元信息），悬停出「删除」（两下确认，5 秒或点别处恢复）；
  `preparing` 的项目显示呼吸点和「正在准备底稿」；项目超过 8 个时插入 今天 / 本周 / 更早 分组；
  超过 6 个出现「筛选…」（按标题/最近一问/scope 过滤，`/` 聚焦，`Esc` 清空）。
- **右栏「思维模型」**：复述页里收藏的图，图先过 DOMPurify 再给 id 加前缀；点一张回到它所在的那一页。
  窗口窄于 1080px 时这一栏变成横向滑条；没有模型时左栏占满整行。
- **没有项目时**：输入框和三个「试一个」问题整块居中，不再顶在左上角。
- **滚动**：页面本身不滚（`overflow: hidden`），滚的是内容列；顶部输入框和身份行固定。
- **轮询**：每 4 秒取一次 `/api/home`，数据签名没变就不重画（不会打断悬停、焦点和删除的二次确认）。
- **主题**：沿用面板桥接的调色板；右上角 ◐ 与学习页同一个开关。
## 主题

学习页不自己带一套皮肤：

- **跟随界面**（默认）：面板读出壳的设计令牌（`--dsw-alias-bg-base` / `-bg-layer-1` / `-label-primary` …），
  用 `postMessage` 送进 iframe，页面把它们写到 `<html>` 的 `--paper` / `--sheet` / `--ink*` / `--rule` 上。
  只桥接底面、文字和线；`--accent`、`--marker` 和关系色是回答自己的语言，保持上游设定。
- **手动固定**：学习页右上角的 ◐ 按钮在「跟随界面 → 浅色 → 深色」之间循环，选择记在本机
  （`localStorage` 的 `dvl-theme`，所有项目共用）；固定后不再用壳的调色板。

**深色是照着 DSH 调的**（不再用上游那套蓝黑 `#0F141A`）：底面 `#191919`、卡片 `#1F1F22`、
细线 `#2C2C2E`、正文 `#F2F2F2`/`#B6B6B6`/`#8A8A8A`、主色 `#4D9BFF`，就是壳自己那套灰黑 + 蓝。
所以「跟随界面」和「固定深色」看起来一致，切到浅色也不会串色。
浅色仍是上游原本的配色（白纸 + 蓝主色），读长文更轻。

## 版面

- **答案卡片整体缩放**：顶栏那排 `−  100%  +` 调的是 `#main` 里每张答案卡片（文字、图、一步步的图、里面的按钮）
  一起缩放——不是只改字号：宽、高、换行位置按同一比例变，像缩印一份；问答标题不跟着缩。
  滑杆 50%–200%（每次 5%），点百分比回到 100%，在问答区里 `Ctrl` / `⌘` + 滚轮也能调；
  选择记在本机的 `localStorage`（`dvl-zoom`，所有项目共用）。
  实现上 `#main .a { zoom: var(--az); width: calc(100% * var(--az)); }`：Chrome 的 `zoom` 会把百分比宽度也放大，
  乘回一份让卡片在缩放前的坐标系里还是原来那么宽（`--az` 与窗口宽度自动给的 `--z` 相乘）。
- **图上压在一起的字会让开**：模型画的 SVG 偶尔把两段字摆在同一处、先写字再画实心格子把它盖住、或字伸到
  viewBox 外面。每次重画后 `relaxDrawings` 量一遍 `text` 的框：被后画的实心图形盖住的先挪，出界的拉回来，
  两段字压在一起挪占地小的那段；挪到图里最近的空位（四边不碰别的字、实心图形、viewBox 边界），只动真有冲突的字。
  某段挪不动（比如多行 tspan 写死了坐标）就跳过它，接着修别的；找不到空位就原样不动。同一个图每次挪到同一个地方。
  `answer-spec.md` 里也补了「排字先算账」的框与间距规则，从源头少出这种图。
- **数据图（chart）**：模型只给 `chart`（`bar` / `line` / `area` / `scatter`）、轴名 `x`/`y`、`series`
  （1–4 条，每条 `name` + `points: [[x, y], …]`）和一句 `note`，页面用 vendored 的 Vega-Lite（6.5.0）+
  Vega（6.4.3）编译成 SVG：坐标轴、刻度、图例、配色由库排，不用模型摆坐标（`assets/vendor/vega/`，约 780 KB）。
  模型给的不是任意 Vega-Lite 配置，字段都被收窄、只当数字/名字用；数据不对就出一句「这张数据图没画出来」。
  主题色从页面 CSS 变量读（深浅色、面板调色板），换主题时 `__VL_THEME_SYNC` 重画；SVG 跟着 `.a` 的缩放走。
  回答格式里新增了「数据图（chart）」一节：有数字要比、要看趋势才用，概念/流程还是 draw / steps。
- **高度**：页面不整页滚动（`.app` 占满一屏、`.scroll` 自己滚）；答案卡片和 SVG 都没有 max-height，
  `--z` 只跟窗口宽度走（`clamp(1, 100vw/1440px, 1.3)`），不按内容高度缩。内容比可视区高时就是 `.scroll` 里滚动；
  用户可以把答案卡片缩到 50%–200% 自己调。详见 `docs/DETAIL.md`「高度」。

## 存储位置（DSH 设置）

- **DSH 设置 → 学习**（`settings.section` 里 id 为 `dsh-vibe-learning/settings` 的一页）可以看、改学习记录的存储目录：
  写完整路径或点「选择文件夹…」（先 `ctx.uiWorkspace.pickDirectory()`，桌面版也可用 `__DSH_DIRECTORY_PICKER__`），
  「使用默认位置」，保存。页面显示「当前生效 / 默认位置」与默认/自定义标签，保存后显示「已保存，新的存储位置已生效」。
- 数据目录仍是插件行的 `config.dataDir`：空 = `$DSH_HOME/vibe-learning`，非空 = 该路径。设置页保存时走宿主的
  `configEditor.edit(entry, current => ({ ...current, dataDir }))`：把覆盖写进当前 profile 的 `cordis.patch.yml`
  （`id: vibe-learning`），Loader 随即重启本插件，新目录立即生效；值等于默认目录（或空串）时清掉覆盖，不钉一条同路径的配置。
  **旧目录里的文件不会自动搬**，页面有提示。没有 `configEditor` 的组合下这页只读（`writable: false`，禁用保存并说明原因）。
- **迁移**：设置页的「把旧目录里的学习记录迁移到新目录」默认勾上，按钮随之变成「迁移并保存」；取消勾选则是只切位置、
  旧数据留在原处。迁移顺序是「先复制、后切换、最后清理」：新目录必须为空且不能选在当前目录里面；
  先把旧目录整棵树复制过去（`listTree`/`copyTree`），逐个文件核对大小（`verify-failed` 就不往下走），
  再写 config 重启插件；重启成功后删掉旧目录里的记录、只留下 `server.log*`（删不干净只带一条 `warning`，不回滚切换）。
  任一步失败（`target-not-empty` / `nested` / `verify-failed` / 写配置失败）旧目录和配置都不动。迁移前要等正在回答的问题结束。
- 接口：`GET /dsh-vibe-learning/api/storage-settings` → `{ dataDir, defaultDataDir, custom, writable }`；
  `POST /dsh-vibe-learning/api/storage-settings` `{ dataDir, migrate?: boolean }` → `{ ok: true, dataDir, migrated?: { from, to, files, bytes, warning? } }` 或
  `{ ok: false, error }`（`not-absolute` / `not-a-directory` / `too-long` / `target-not-empty` / `nested` / `verify-failed` / `unavailable` / 底层错误文本）。
  路径必须是完整路径；目录不存在会建出来；要可写。
- 页面在 `src/client/SettingsPage.tsx`（样式 `.dvl-set-*`，用 `--dsw-alias-*` 令牌）；宿主逻辑在
  `src/host/storage-settings.ts`（`storage-settings.test.ts` 覆盖读写/校验/只读/迁移复制与清理）。`scripts/verify-settings.mjs` 在无头
  Chrome 里对假 API 走完：读当前/默认路径 → 迁移并保存（`migrate:true`、显示迁移文件数）→ 取消迁移普通保存 → 目标非空报因
  → 相对路径被拦 → 选文件夹回填 → 恢复默认 → 只读禁用。
## 诊断

- 日志：`$DSH_HOME/vibe-learning/server.log`（改了存储位置就在新的数据目录里；请求与状态、模型调用摘要、开题结果；`api/rev` 轮询不记）。
- `research: 'web'` 时开题会先检索一次网页并把材料拼进 prompt；查不到就照常写（底稿留空）。
- 默认模型是**当前会话的模型选择**，但**不继承会话的 reasoning effort**：
  effort 很高时推理会把输出预算烧光，answer 一个 token 都出不来（实测 deepseek-flash + Max）。
  要固定就写 `provider` / `model` / `reasoningEffort`，并把 `maxTokens` 留够。

## 没搬的东西

课程 / 视频 / 截图（`_course`、`media/`、`video`）、Mac 的 `.app` 安装链路、
模型自主调用工具（Read / Grep / WebSearch 循环）。开题时 Host 会自己检索一次网页资料；
本机文件由 DSH agent 通过 `vibe_learning_create` 的 `sources` / `brief` 传进来。
