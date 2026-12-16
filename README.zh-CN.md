<div align="center">

# wechat-article-workflow

**公众号文章工作流：把 Markdown 排版成可粘贴到公众号后台的内联样式 HTML，图床托管 + 一键复制发布。**

可被 Agent（DeepSeek Harness 等）、CLI 或作为库调用的多主题排版 Skill。

[English](./README.md) · [Skill 手册](./SKILL.md) · [架构设计](./docs/architecture.md) · [主题指南](./docs/theme-guide.md)

![License: MIT](https://img.shields.io/badge/license-MIT-green)
![Node: >=18](https://img.shields.io/badge/node-%3E%3D18-blue)
![零运行时依赖](https://img.shields.io/badge/dependencies-0_runtime-orange)

</div>

---

## 解决什么问题

微信公众号编辑器会剥离 `<style>` 和外链 CSS，富文本必须带上**内联样式**才能正常显示。本项目把 Markdown 原文（或结构化大纲）转换成一份自带内联样式、可直接粘贴进公众号后台的 HTML 片段，开箱即得统一、专业的排版。

它解决的是「**视图层排版**」问题（字号、行高、间距、颜色、组件视觉），**不负责内容写作**——不会改写你的事实或代码。外链 URL 会保留为可见文本，但不会输出非 `mp.weixin.qq.com` 的可点击链接。

## 特性

- **8 类核心组件**——H1/H2/H3、正文段落、引用块、代码块、有序/无序列表（含嵌套）、分割线、表格、提示卡（`::: tip|note|warning|important`）。
- **主题引用模块**——文内上标 `[1]` 标记 + 文末参考文献列表（`::: references`）。
- **公众号兼容**——无 `<style>`/外链 CSS；卡片与代码块用 `<section>` 包裹；代码块 `white-space: pre-wrap` 防移动端横向溢出。
- **样式与逻辑分离**——所有视觉规则收敛进 `Theme` 契约，渲染器零硬编码；新增一套风格 = 写一个 `Theme` 对象 + `registerTheme()`。
- **内置两套主题**——`minimal`（极简白）、`anthropic`（暖白研究，致敬 Anthropic 研究页）。不提供深色主题。
- **Agent 原生**——库 API + CLI + SKILL.md 手册 + `wechat_format` 工具契约，可对接 DeepSeek Harness / 插件。
- **零运行时依赖**——自研 Markdown 解析器，Node >= 18。

## 快速开始

```bash
npm install        # 安装开发依赖
npm run build      # 编译 TS → dist/

node dist/cli.js examples/sample.md -o out.html                    # 排版（minimal 主题）
node dist/cli.js examples/sample.md -o out.html --theme anthropic  # 切换主题
node dist/cli.js --list-themes                                     # 列出主题
node dist/cli.js examples/sample.md --json                         # 输出 html + stats + warnings

npm test           # 运行测试
npm run demo       # 重新生成示例输出
```

### 作为库调用

```ts
import { format, registerTheme, listThemes } from 'wechat-article-workflow';

const { html, theme, stats, warnings } = format('# 标题\n\n正文……', { theme: 'anthropic' });
console.log(html); // 可直接粘贴的 HTML 片段
```

## 支持的 Markdown 语法

| 组件 | 语法 |
| --- | --- |
| 标题 | `#` `## N. 标题` `### N.M 标题` |
| 段落 / 加粗 / 斜体 / 删除线 | 空行 / `**x**` / `*x*` / `~~x~~` |
| 行内代码 / 链接 / 图片 | `` `x` `` / `[文字](url)`（仅 mp.weixin.qq.com 可点） / `![alt](url)` |
| 引用块 | `> 文字` |
| 代码块 | ```` ```lang ```` |
| 有序 / 无序列表 | `1.` / `-` `*` `+`（缩进嵌套） |
| 分割线 | `---` 或 `***` |
| 表格 | GFM 表格（表头行 + 分隔行，支持列对齐与斑马纹） |
| 提示卡 | `::: tip\|note\|warning\|important [标题]` … `:::` |
| 引用标记 | `[1]` `[2]`（上标，跳转 `#ref-N`） |
| 参考文献 | `::: references` … `:::`（`[N]: 标题 \| 来源 \| 日期 \| 链接`） |

完整示例见 `examples/sample.md` 与 `examples/sample-output.html`。

## 主题

| id | 名称 | 风格 |
| --- | --- | --- |
| `minimal` | 极简白 | 干净现代、单一青绿强调色、正文 15px/1.75 |
| `anthropic` | 暖白研究 | 暖白象牙底、陶土强调色、无衬线标题 + 衬线正文 |

几分钟就能新增一套主题——见 `docs/theme-guide.md`。

## 项目结构

```
wechat-article-workflow/
├── SKILL.md                 # 精简版 Agent 调用入口
├── references/              # 按需参考手册（writing-style / cover-guide / visual-assets）
├── assets/                  # 公共静态素材（top-banner.jpg）
├── README.md / README.zh-CN.md
├── src/
│   ├── index.ts             # 公共 API
│   ├── cli.ts               # CLI（wechat-format）
│   ├── core/                # parser / inline / renderer / format
│   ├── themes/              # types.ts / minimal.ts / anthropic.ts / registry.ts
│   └── utils/               # css / escape / math / highlight / callout-icon
├── scripts/                 # build-article / code-screenshot / publish / cover / device-gif / verify-copy
├── interface/               # 工具契约 / options schema / 插件清单
├── docs/                    # architecture.md / theme-guide.md
├── examples/                # sample.md + 生成的 HTML
└── test/                    # node:test
```

## Agent / 工具对接

- **库**——`import { format } from 'wechat-article-workflow'`
- **CLI**——`wechat-format input.md -o out.html --theme minimal --json`
- **Skill 手册**——Agent 读取 `SKILL.md` 按流程执行
- **工具**——`wechat_format` 契约见 `interface/tool-contract.md`

## 内容生产工作流

仓库自带工具脚本，把素材整理成一篇可直接发布的文章：

```bash
# 推荐：一键无损流水线（自动校验/拷贝头图 → 临时副本代码块转图 → 排版 HTML → 生成一键复制页 → 自动验收）
npm run article -- path/to/article-dir --theme anthropic
# 如需同步上传 GitHub 图床并生成 article-publish.html，追加 --upload

# 或按步骤单独调用：
npm run code-shot -- --md article.md --all --replace --theme anthropic
node dist/cli.js article.md -o article.html --theme anthropic
npm run publish -- article.html --local

# 公众号封面 2.35:1（完整流程见 references/cover-guide.md）
npm run cover -- path/to/cover.html
#    -> cover.png / cover.jpg（上传后台用 jpg）
```

然后双击打开 `article-copy.html`，点「📋 一键复制到公众号」，到公众号编辑器 Ctrl+V 粘贴。复制页里的图片是内联数据，不依赖本机路径。

> `npm run publish` 生成前会自动强校验文首 `top-banner.jpg`；不传 `--local` 时上传图片到 GitHub 仓库（`WECHAT_IMG_REPO`，默认 `endlessYoung/wechat-blog-images`），token 从 `GITHUB_TOKEN` 或 `gh auth token` 读取。
>
> 可选：`npm run embed -- article.html article-inline.html`（base64 自包含预览）、`npm run screenshot -- card.html card.png`（`#card` 或整页长截图）、`npm run verify-copy -- article-copy.html`（无头浏览器剪贴板与图片验收）。

## 开发

```bash
npm install
npm run build       # tsc
npm test            # node:test（tsx）
npm run typecheck   # tsc --noEmit
```

## Roadmap

- [x] 代码块语法高亮（Kotlin）
- [x] 表格渲染（公众号表格需特殊处理）
- [ ] 更多内置主题（暗色、品牌色等）
- [ ] 外部主题包 / 热加载
- [ ] markdown-it / remark 适配器

## License

[MIT](./LICENSE)
