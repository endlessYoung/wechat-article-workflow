import type { Block, Reference } from './types.js';
import type { Theme } from '../themes/types.js';
import { getTheme } from '../themes/registry.js';
import { styleToString } from '../utils/css.js';
import { isWechatAllowedHref } from '../utils/wechat-href.js';
import { parseMarkdown } from './parser.js';
import { parseInline } from './inline.js';
import { renderBlocks } from './renderer.js';

/** format() 的选项。 */
export interface FormatOptions {
  /** 主题 id（如 'minimal'）或自定义 Theme 对象；省略时用默认主题。 */
  theme?: string | Theme;
}

/** 排版统计。 */
export interface FormatStats {
  headings: number;
  paragraphs: number;
  blockquotes: number;
  codeBlocks: number;
  lists: number;
  listItems: number;
  dividers: number;
  tables: number;
  callouts: number;
  images: number;
  /** 文内引用标记 [N] 数量 */
  citations: number;
  /** 参考文献条目数量 */
  references: number;
  totalBlocks: number;
}

/** format() 的返回结果。 */
export interface FormatResult {
  /** 可直接粘贴公众号后台的内联样式 HTML 片段 */
  html: string;
  /** 实际使用的主题 id */
  theme: string;
  /** 块级统计 */
  stats: FormatStats;
  /** 兼容性/使用提示（非致命） */
  warnings: string[];
}

const IMAGE_RE = /!\[[^\]]*\]\([^)]+\)/g;
const TOP_BANNER_RE = /^!\[[^\]]*\]\([^)]*top-banner\.(?:jpe?g|png|webp)\)\s*$/i;

/** 提取块的可搜索文本（用于统计/告警）。 */
function blockText(b: Block): string {
  switch (b.type) {
    case 'heading':
    case 'paragraph':
    case 'blockquote':
      return b.text;
    case 'callout':
      return b.content;
    default:
      return '';
  }
}

/** 统计块内的文内引用标记 [N] 数量。 */
function countCitations(b: Block): number {
  const text = blockText(b);
  if (!text) return 0;
  return parseInline(text).filter((t) => t.type === 'cite').length;
}

/**
 * 整篇底色：嵌套两层 section。不要用 table——公众号不允许表格里放图，
 * 一插入图片就会把 table 拆掉，底色跟着没了。
 */
function wrapArticle(html: string, theme: Theme): string {
  const style = styleToString(theme.article);
  if (!style) return html;

  const shell = styleToString({
    backgroundColor: theme.article.backgroundColor,
    color: theme.article.color,
    colorScheme: theme.article.colorScheme,
    forcedColorAdjust: theme.article.forcedColorAdjust,
    width: '100%',
    maxWidth: theme.article.maxWidth ?? '100%',
    margin: '0',
  });

  return `<section style="${shell}"><section style="${style}">\n${html}\n</section></section>`;
}

/** 汇总全部参考文献条目为「编号 → 条目」索引。 */
function collectReferences(blocks: Block[]): Map<string, Reference> {
  const map = new Map<string, Reference>();
  for (const b of blocks) {
    if (b.type === 'references') {
      for (const e of b.entries) map.set(e.id, e);
    }
  }
  return map;
}

/**
 * 核心入口：Markdown → 内联样式 HTML。
 *
 * @example
 * const { html } = format('# 标题\n\n正文……[1]\n\n::: references\n[1]: 标题 | 来源 | 2025 | https://…\n:::', { theme: 'minimal' });
 */
export function format(markdown: string, options: FormatOptions = {}): FormatResult {
  const theme = getTheme(options.theme);
  const blocks = parseMarkdown(markdown);
  const refs = collectReferences(blocks);
  const html = wrapArticle(renderBlocks(blocks, theme, refs), theme);
  return {
    html,
    theme: theme.id,
    stats: computeStats(blocks),
    warnings: collectWarnings(blocks, refs),
  };
}

function computeStats(blocks: Block[]): FormatStats {
  const stats: FormatStats = {
    headings: 0,
    paragraphs: 0,
    blockquotes: 0,
    codeBlocks: 0,
    lists: 0,
    listItems: 0,
    dividers: 0,
    tables: 0,
    callouts: 0,
    images: 0,
    citations: 0,
    references: 0,
    totalBlocks: blocks.length,
  };

  for (const b of blocks) {
    switch (b.type) {
      case 'heading':
        stats.headings++;
        break;
      case 'paragraph':
        stats.paragraphs++;
        break;
      case 'blockquote':
        stats.blockquotes++;
        break;
      case 'code':
        stats.codeBlocks++;
        break;
      case 'list':
        stats.lists++;
        stats.listItems += b.items.length;
        break;
      case 'divider':
        stats.dividers++;
        break;
      case 'table':
        stats.tables++;
        break;
      case 'callout':
        stats.callouts++;
        break;
      case 'references':
        stats.references += b.entries.length;
        break;
    }
    stats.images += (blockText(b).match(IMAGE_RE) ?? []).length;
    stats.citations += countCitations(b);
  }

  return stats;
}

function collectWarnings(blocks: Block[], refs: Map<string, Reference>): string[] {
  const warnings: string[] = [];

  if (blocks.length === 0) {
    warnings.push('输入内容为空。');
  } else {
    const first = blocks[0];
    const hasTopBanner = first.type === 'paragraph' && TOP_BANNER_RE.test(first.text.trim());
    if (!hasTopBanner) {
      warnings.push(
        '文首缺少固定引流头图（top-banner.jpg）：请将 assets/top-banner.jpg 复制到文章 images/ 目录，并在正文第 1 行插入 ![星标关注引导图](images/top-banner.jpg)。',
      );
    }
  }
  if (blocks.some((b) => b.type === 'heading' && b.level > 3)) {
    warnings.push('检测到 H4 及以上标题：公众号正文建议不超过 3 层标题，已按 H3 视觉渲染。');
  }
  const h2s = blocks.filter((b): b is Extract<Block, { type: 'heading' }> => b.type === 'heading' && b.level === 2);
  if (h2s.length > 0 && !h2s.every((b, i) => b.text.startsWith(`${i + 1}. `))) {
    warnings.push('二级标题必须写成“## 1. 标题”形式，阿拉伯数字从 1 连续编号。');
  }
  let h2n = 0;
  let h3m = 0;
  let h3Ok = true;
  let sawH3 = false;
  for (const b of blocks) {
    if (b.type !== 'heading') continue;
    if (b.level === 2) {
      h2n += 1;
      h3m = 0;
    } else if (b.level === 3) {
      sawH3 = true;
      if (h2n === 0) {
        h3Ok = false;
        break;
      }
      h3m += 1;
      if (!b.text.startsWith(`${h2n}.${h3m} `)) {
        h3Ok = false;
        break;
      }
    }
  }
  if (sawH3 && !h3Ok) {
    warnings.push('三级标题必须写成“### 1.1 标题”形式，N.M 中 N 为所属二级标题序号，M 在该节内从 1 连续编号。');
  }
  const quoteTexts = collectSearchTexts(blocks).join('\n');
  if (/[「」『』]/.test(quoteTexts)) {
    warnings.push('正文请使用中文双引号“”，不要使用「」或『』。');
  }
  if (blocks.some((b) => IMAGE_RE.test(blockText(b)))) {
    warnings.push('检测到图片：PNG/JPG 建议上传素材库；小于 5MB 的 GIF 可用一键复制页按动图内联粘贴。');
  }

  // 孤儿引用：文内 [N] 无对应参考文献条目
  const cited = new Set<string>();
  for (const b of blocks) {
    const text = blockText(b);
    if (!text) continue;
    for (const t of parseInline(text)) {
      if (t.type === 'cite') cited.add(t.id);
    }
  }
  const orphans = [...cited].filter((id) => !refs.has(id));
  if (orphans.length) {
    warnings.push(`引用标记 [${orphans.join('], [')}] 缺少对应参考文献条目。`);
  }

  if (hasExternalHref(blocks)) {
    warnings.push(
      '检测到非 mp.weixin.qq.com 的外链：已改为纯文本 URL（公众号会拦截其它域名的 <a href>）。',
    );
  }

  return warnings;
}

/** 收集块内可解析的行内文本（含列表/表格/参考文献）。 */
function collectSearchTexts(blocks: Block[]): string[] {
  const texts: string[] = [];
  const walk = (bs: Block[]) => {
    for (const b of bs) {
      switch (b.type) {
        case 'heading':
        case 'paragraph':
        case 'blockquote':
          texts.push(b.text);
          break;
        case 'callout':
          if (b.title) texts.push(b.title);
          texts.push(b.content);
          break;
        case 'list':
          for (const item of b.items) {
            texts.push(item.text);
            if (item.children) walk(item.children);
          }
          break;
        case 'table':
          texts.push(...b.headers, ...b.rows.flat());
          break;
      }
    }
  };
  walk(blocks);
  return texts;
}

function hasExternalHref(blocks: Block[]): boolean {
  for (const text of collectSearchTexts(blocks)) {
    for (const t of parseInline(text)) {
      if (t.type === 'link' && !isWechatAllowedHref(t.href)) return true;
    }
  }
  for (const b of blocks) {
    if (b.type !== 'references') continue;
    if (b.entries.some((e) => e.url && !isWechatAllowedHref(e.url))) return true;
  }
  return false;
}
