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
## 诊断

- 日志：`$DSH_HOME/vibe-learning/server.log`（请求与状态、模型调用摘要、开题结果；`api/rev` 轮询不记）。
- `research: 'web'` 时开题会先检索一次网页并把材料拼进 prompt；查不到就照常写（底稿留空）。
- 默认模型是**当前会话的模型选择**，但**不继承会话的 reasoning effort**：
  effort 很高时推理会把输出预算烧光，answer 一个 token 都出不来（实测 deepseek-flash + Max）。
  要固定就写 `provider` / `model` / `reasoningEffort`，并把 `maxTokens` 留够。

## 没搬的东西

课程 / 视频 / 截图（`_course`、`media/`、`video`）、Mac 的 `.app` 安装链路、
模型自主调用工具（Read / Grep / WebSearch 循环）。开题时 Host 会自己检索一次网页资料；
本机文件由 DSH agent 通过 `vibe_learning_create` 的 `sources` / `brief` 传进来。
