---
name: cosmographia-ui-system
description: Cosmographia 项目的深空毛玻璃 UI、天文仪器 HUD、阅读面板、星图检索、双模式管理员后台、移动端 /archive 分流降级及 c c 快捷键交互规范。用于 Phase 2 与 Phase 4B 的全部 2D 界面 Worker。
---

# Cosmographia UI System Skill 

## 1. 适用场景
当任务涉及以下 2D 交互或 SSR 归档模块时激活本 Skill：
- `src/components/hud/**`（主界面 HUD、快选轴、语录、视图切换、致谢弹窗、深空天文仪状态栏）
- `src/components/drawer/**`（右侧毛玻璃阅读面板及 5 种 `DrawerMode`）
- `src/components/starmap/**`（星图大弹窗、Fuse.js 检索、2D 矢量星图）
- `src/components/admin/**`（管理员登录弹窗、指挥官工作台、外链抓取、双模式编辑器）
- `src/proxy.ts`、`src/app/archive/**`（移动端 2D 只读降级与桌面可分享 SSR 文章页）
- `src/hooks/useGlobalShortcuts.ts`

## 2. 视觉设计 Token 与字体性能约束
严禁使用亮紫荧光渐变、厚重实体色块与过度圆角。统一遵循**古典天文台 + 深空精密仪器美学**：

- **深空毛玻璃**：`bg-[rgba(10,14,24,0.75)] backdrop-blur-md border border-white/10 rounded-sm`（全屏工作台遮罩 `rgba(6,9,16,0.92)`，高亮描边 `border-amber-200/35` 或 `border-sky-300/40`）。
- **字体栈优化（面向中国大陆访客）**：
  - **中文正文与副标**：优先使用系统无衬线字体栈（`-apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", sans-serif`），严禁引入大体积 Web 中文字体阻塞首屏。
  - **等宽字体（`font-mono`）**：用于品牌主标题、坐标（RA/DEC/FOV）、物理参数、状态胶囊与英文天体名（全大写 + `tracking-[0.2em]`）。
- **固定品牌文案常量**：
  - 主标题：`C O S M O G R A P H I A` / 副标：`宇 宙 纪 实 录`
  - 升空提示：`PRESS ENTER TO ASCEND`
  - 鉴权输入提示：`ENTER COMMANDER KEY`
  - 后台标题：`COSMOGRAPHIA // COMMANDER CONSOLE`

## 3. 核心交互与业务规范

### 3.1 主界面 HUD（`MainHud`）与致谢（`CreditsModal`）
- 仅在 `hasLaunched === true` 后淡入；外层容器必须 `pointer-events-none`，仅可交互子元素启用 `pointer-events-auto`。
- 左上角展示极简品牌与随机天文语录；左侧 `PlanetRail` 展示彩色圆点快选轴；顶部居中三段式 `ViewSwitcher`；右下角提供极简 `Credits` 入口展示 Solar System Scope、NASA、ESA/JWST、HYG 致谢信息。

### 3.2 右侧阅读面板（`InspectDrawer`）
- 默认宽 `45%`，支持一键切换 `75%` 宽屏、`临时隐藏赏星`、`Esc` 关闭。
- 若同一天体下绑定多种内容类型，顶部自动渲染类型 Tab；使用联合类型 `DrawerMode = ContentType | 'uncharted'` 区分 5 种渲染形态：
  1. `article`（知识库）：目录列表进入 Markdown 正文（`react-markdown` + `remark-gfm`，**严禁启用 `rehype-raw`** 防 XSS；支持 TOC、代码一键复制、图片灯箱、一键复制 `/archive/[slug]` 分享链）。
  2. `external`（精选外链）：顶部固定显示来源站点、原链接与 `fetched_at` 抓取日期；所有外部图片强制添加 `referrerPolicy="no-referrer"` 防裂图。
     - **可见性逻辑（`visibility`）**：`public_summary` 模式下匿名访客仅见摘要、个人笔记与原文直达按钮；`public_full` 且为英文含译文时显示 `[ 原文 | 中文 | 双语对照 ]` 三态切换器（无译文自动隐藏切换器）。
  3. `repo`（仓库 / Prompts / Skills）：按 `subtype`（`github` / `prompt` / `skill`）渲染对应卡片，Prompt/Skill 支持展开全文与一键复制。
  4. `tool`（常用工具）：3 列紧凑网格启动台（`favicon_url` + 名称 + 一句话用途 + 标签过滤 + 新标签页打开）。
  5. `uncharted`（空白天体）：天文科普卡片；仅当 `isAdminAuthenticated === true` 时底部显示 `+ 在此天体创建第一条记录`。

### 3.3 移动端分流与 `/archive` SSR 归档（`src/proxy.ts` + `src/app/archive/**`）
- **服务端单一分流**：`src/proxy.ts` 复用 `src/lib/deviceDetect.ts` 的 `isMobileUserAgent` 拦截 `/` 的移动请求，直接 `307` 重定向至 `/archive`（带 `post=<slug>` 时直达 `/archive/<slug>`；带 `force3d=1` 时放行）。
- **零 3D 依赖**：`/archive/**` 下严禁 import 任何 Three.js、R3F 或 `src/components/canvas/**` 模块。
- **只读隐藏后台**：`/archive` 面向移动端及降级用户，绝不渲染管理员登录入口或快捷键提示。
- **深链互通**：`/archive/[slug]` 服务端输出完整 OpenGraph Meta，并在桌面视口下提供 `在 3D 宇宙中定位` 按钮跳转 `/?body=<celestial_id>&post=<slug>`。

### 3.4 星图弹窗（`StarMapModal`）与双模式管理员后台（`CommanderConsole`）
- **星图检索范围**：Fuse.js 对前端轻量索引的**标题、摘要、标签、天体中英文名**做模糊匹配，悬停联动右侧 2D SVG 星图脉冲高亮，点击触发跨视图跃迁；弹窗右下角保留极简管理员备用微标（作为 `c c` 的可点击备用入口，也便于 Playwright MCP 稳定测试）。
- **管理员后台**：
  - 元数据含 `slug`、`type`、`subtype`、`celestial_id`（展示各天体记录数）、`visibility`（公开全文 / 仅公开摘要 / 仅自己可见）、`status`（草稿 / 已发布）、`pinned` 及**手动语种切换**。
  - 外链模式提供 URL 输入与“一键抓取”按钮调用 `/api/scrape`。
  - **自研 React 19 兼容双模式编辑器（`DualLangEditor`）**：
    * **纯中文模式**（知识库文章、中文外链、Prompt/Skill）：**左栏受控 Markdown 源码输入 + 右栏 `react-markdown` 实时预览**，按滚动比例同步 `scrollTop`。
    * **英文外链模式**（`type === 'external' && language === 'en'`）：自动切换为**左栏英文原文编辑 + 右栏中文译文编写（右栏顶部支持 `编辑 / 预览` 切换）**，双栏同步滚动。
  - 支持粘贴/拖拽图片调用 `/api/upload` 直传 R2（若服务端返回 `501` 未配置，自动静默隐藏上传按钮）。
  - 保存后调用 `refreshIndex()` 同步刷新 3D 点亮态。

## 4. 全局快捷键与 `c c` 隐秘暗号规范
- 管理员入口采用 **任意非输入态 $600\text{ ms}$ 内连按两次 `c`（`c c`）**，彻底替代易冲突的 `Ctrl+Shift+A`。
- `Enter`、`Space`、`M`、`Cmd/Ctrl+K`、`c c` 均必须忽略来自 `INPUT`、`TEXTAREA`、`SELECT` 及 `contentEditable` 元素内的按键事件；仅 `Esc` 允许在弹窗内执行关闭。

## 5. 交付自检清单
- [ ] 全站未使用 `rehype-raw`，外部 `<img>` 均带 `referrerPolicy="no-referrer"`。
- [ ] `/archive/**` 构建产物完全不包含 Three.js/R3F 代码，且不暴露管理员入口。
- [ ] 纯中文模式具备左编右实时预览，英文外链具备左右同步滚动对照编辑。
- [ ] 在编辑器内连打 `cc` 或 `m` 绝不误触管理员台或星图。
- [ ] 外链 `public_summary` 与 `admin_only` 在匿名态下不泄露原文与草稿。