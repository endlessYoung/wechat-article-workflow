---
name: wechat-article-workflow
description: 公众号文章工作流：将 Markdown/大纲排版为可粘贴公众号后台的多主题内联样式 HTML 与一键复制页，同步产出文首引流图、代码卡片图、配图与 2.35:1 封面。不改写原文事实。
version: 0.2.0
trigger: 用户要求"排版公众号文章 / 生成公众号 HTML / 公众号视图排版 / 输出可粘贴公众号后台的富文本 / 公众号多主题排版 / 代码块转图片 / 生成公众号封面 / 2.35:1 封面 / 手机录屏转 GIF / 设备演示动图 / 时序图 / 流程图"
---

# 公众号文章工作流 Skill

## 1. 定位与交付物

- **输入：** Markdown 原文或结构化文章大纲（标题 + 要点）。
- **输出：**
  - 可直接粘贴公众号编辑器的内联样式 HTML（`article.html`）与全图片 base64 内联的一键复制页（`article-copy.html`）；
  - **生成文章时同步产出配套贴图内容：** 文首固定引流头图 `images/top-banner.jpg`、正文关键机制插图与全部代码块卡片图 `images/code-0N.png`，以及文章目录的 `cover.jpg`（`2350×1000`）。
- **边界：** 纯排版不改写正文事实与文风（仅补齐缺失的 H2/H3 序号与中文双引号）；用户要求写作、改稿或“不要修改文本内容”时严格按要求执行。

## 2. 一键发布流水线（首选）与分步命令

### 推荐：一条命令完成全流程（不破坏 `article.md` 源码）

```bash
npm run article -- <文章目录> [--theme anthropic] [--upload]
```

`scripts/build-article.mjs` 自动闭环完成 5 步：
1. **头图检查与补齐：** 确认 `images/top-banner.jpg` 存在（缺则从 `assets/top-banner.jpg` 自动拷贝）并校验 `article.md` 首行引用；
2. **无损代码块转图：** 基于临时副本将全部围栏代码渲染为 `images/code-0N.png`（完整源码存 `images/src/`，**保持原 `article.md` 源码纯净可编辑**）；
3. **内联 HTML 排版：** 以同一主题（公众号成稿默认 `anthropic`）输出 `article.html` 并汇总 `warnings`；
4. **一键复制页生成：** 调用 `publish.mjs` 强校验头图并输出 `article-copy.html`（加 `--upload` 时额外上传图床生成 `article-publish.html`）；
5. **自动验收：** 调用通用 `verify-copy.mjs` 在无头浏览器校验首图 `top-banner`、全部图片加载、无残留 `<pre>`/LaTeX 及一键复制剪贴板。

### 分步 / 编程调用

- **模块模式：** `import { format } from 'wechat-article-workflow'` → `format(source, { theme: 'anthropic' })`，返回 `{ html, theme, stats, warnings }`。
- **CLI 模式：** `wechat-format input.md -o out.html --theme anthropic [--json]`（`--list-themes` 查看主题：`anthropic` 暖白研究 / `minimal` 极简白，仅提供浅色主题）。
- **单独代码块转图：** `npm run code-shot -- --md <article.md> --all --replace --theme anthropic`（若需直接写回 Markdown）。
- **单独发布页：** `node scripts/publish.mjs <article.html> --local`（不传 `--local` 则上传 GitHub 图床）。

## 3. 核心硬约束（零例外）

1. **标题只在文件夹名：** 正文第 1 行**不写 `#` 主标题**，标题仅写在目录名 `index/序号-标题/`。
2. **文首固定头图 + 预留文末底图槽位 + 精简两行导读：**
   - 第 1 行固定放置 `![星标关注引导图](images/top-banner.jpg)`（源文件为 `assets/top-banner.jpg`）；
   - 文末预留可选引流底图槽位 `assets/bottom-banner.(jpg|png|webp)`（**当前为空槽位，默认静默跳过**；后续放入该文件后，`build-article.mjs` 会自动拷贝至文章 `images/` 并在构建时附加至文末，单篇可传 `--no-bottom-banner` 跳过）；
   - 紧接普通引用块 `>` 写两行导读（不用 `:::` 卡片）：`**全文字数：**约 X 字 ｜ **预计阅读：**约 Y 分钟` 与 `**适合读者：**一句话受众说明`（仅用户明确“不要修改文本内容”时可保持原正文不动）；
   - **脚本自动拦截：** `format.ts` 缺头图写入告警；`code-screenshot.mjs` 预检提醒；`publish.mjs` 强制校验首图位于首个 `<h2>` 前且文件存在，缺失则退出码 `1` 中止。
3. **H2 / H3 连续编号 & 无收束节：**
   - `## 1. 标题` 从 1 连续递增；`### N.M 标题` 中 `N` 为章号、`M` 从 1 递增；
   - 讲完最后一节即止，**不加**「小结」「总结」「写在最后」（参考文献不算收束节）。
4. **代码块全转图：** 公众号 HTML 中**严禁残留围栏代码块**；无论长短一律按与排版相同的 `--theme` 渲染着色卡片图，不得删减省略代码；行内 `` `x` `` 保持文字样式。
5. **严禁 Markdown 矩阵表格：** 手机端易挤压错行，改用单列结构化卡片清单或 640px 视觉对比图。
6. **外链与图片规则：** 仅 `mp.weixin.qq.com` 保留 `<a href>`，其余域名与引用 `[N]` 均不输出跳转链接（文末 `::: references` 以纯文本保留 URL）；`-copy.html` 中严禁残留本地相对路径图片。
7. **基础文字规范：** 中文引号统一用 **“”**（禁 `「」` / 英文直引号包裹中文）；代码执行用 **运行/执行** 不用 **跑**；加粗小标题冒号内置写成 `**标题：**正文`。

## 4. 组件语法速查

支持标题（H1–H3，H4+ 降级 H3 并告警）、段落、加粗/斜体/删除线、行内代码、图片、引用块、有序/无序嵌套列表、分割线、`$`/`$$` 数学公式（支持常用 Unicode 符号、`\text{}` 直立与 `\frac{a}{b}` 友好转换）、提示卡与参考文献：

```markdown
::: warning 注意
提示卡支持 `tip` / `note` / `warning` / `important`（Lucide 内联 SVG 图标）。
:::

该结论已有支撑[1]。

::: references
[1]: 标题 | 来源 | 日期 | https://example.com
:::
```

## 5. 按需参考手册（Progressive Disclosure）

仅在涉及对应任务时再用 `read_file` 读取以下细则，避免无关场景占用上下文：

- **写作 / 改稿文风与禁词表 / 卡片替代表格：** [references/writing-style.md](references/writing-style.md)
- **公众号 `2.35:1` 封面（双安全区与 4 套范式）：** [references/cover-guide.md](references/cover-guide.md)
- **手绘配图规范与 Android 真机录屏 GIF：** [references/visual-assets.md](references/visual-assets.md)
- **Harness / Plugin 契约与扩展开发：** `interface/tool-contract.md`、`interface/options.schema.json`、`interface/plugin-manifest.example.json`、`docs/architecture.md`、`docs/theme-guide.md`

## 6. 输出自检清单

- [ ] 文首 `images/top-banner.jpg` 已拷贝并在第 1 行引用；生成文章时已同步配齐正文贴图、代码卡片图与封面图；`publish.mjs` 头图校验通过
- [ ] 正文无 `#` 主标题；`## 1.` / `### N.M` 连续编号；无「小结/总结」；无 Markdown 矩阵表格
- [ ] 全文中文双引号“”、无“跑在某线程”等口语、加粗冒号内置 `**标题：**`、无夸张/AI 套话与冗余“被”字句
- [ ] 围栏代码块已全部转为同主题着色卡片图，HTML 无 `<pre>` / ` ``` ` 残留，完整源码保存在 `images/src/`
- [ ] 无残留 LaTeX 原文；无非 `mp.weixin.qq.com` 的 `<a href>`；参考文献 URL 以纯文本保留
- [ ] `-copy.html` 内全部图片均为 `data:image/...`（GIF `< 5MB` 保持动图），已通过 `verify-copy.mjs` 验收，引擎 `warnings` 已转达用户
