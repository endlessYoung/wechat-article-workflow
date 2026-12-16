import type { Block, InlineToken, ListItem, Reference } from './types.js';
import type { Theme, CalloutStyle, Style } from '../themes/types.js';
import { styleToString } from '../utils/css.js';
import { escapeHtml } from '../utils/escape.js';
import { renderMath } from '../utils/math.js';
import { highlightCode } from '../utils/highlight.js';
import { parseInline } from './inline.js';
import { displayUrl, isWechatAllowedHref } from '../utils/wechat-href.js';
import { renderCalloutIcon } from '../utils/callout-icon.js';

/** 引用索引：编号 → 参考文献（用于文内标记跳转与孤儿引用判断）。 */
type RefIndex = Map<string, Reference>;

/**
 * 渲染器：Block[] → 公众号可粘贴的内联样式 HTML 片段。
 *
 * 兼容要点：
 * - 不使用 <style>/外链 CSS（公众号会剥离），全部内联 style；
 * - 卡片/代码块用 <section> 包裹（公众号编辑器保留最完整）；
 * - 代码块 white-space:pre-wrap + word-break 防移动端横向溢出；
 * - H4+ 统一降级为 H3 视觉（正文不建议超过三层标题）。
 */
export function renderBlocks(blocks: Block[], theme: Theme, refs: RefIndex = new Map()): string {
  return blocks.map((b) => wrapCanvasBlock(renderBlock(b, theme, refs), theme)).join('\n');
}

/** 主题整篇底色；空表示不铺底。 */
function canvasColor(theme: Theme): string | undefined {
  const raw = String(theme.article.backgroundColor ?? '').trim();
  return raw || undefined;
}

/** 块级样式没有自己的底时，铺上整篇底色。 */
function withCanvas(style: Style, theme: Theme): Style {
  const bg = canvasColor(theme);
  if (!bg || style.backgroundColor !== undefined) return style;
  return { ...style, backgroundColor: bg };
}

/**
 * 每个顶层块再包一层带底色的 section。公众号插图时会从图片处切断容器，
 * 切断后每一段仍自带底，避免露出微信白底。
 */
function wrapCanvasBlock(html: string, theme: Theme): string {
  const bg = canvasColor(theme);
  if (!bg || !html) return html;
  return `<section style="${styleToString({
    backgroundColor: bg,
    margin: '0',
    padding: '1px 0',
    width: '100%',
  })}">${html}</section>`;
}

function isImageOnlyParagraph(text: string): boolean {
  const tokens = parseInline(text).filter((t) => t.type !== 'text' || t.value.trim() !== '');
  return tokens.length > 0 && tokens.every((t) => t.type === 'image');
}

function renderStandaloneImages(text: string, theme: Theme): string {
  const images = parseInline(text).filter((t): t is Extract<InlineToken, { type: 'image' }> => t.type === 'image');
  const bg = canvasColor(theme);
  const wrap = styleToString({
    backgroundColor: bg,
    margin: '0',
    padding: '1.4em 0',
    textAlign: 'center',
    fontSize: '0',
    lineHeight: '0',
    width: '100%',
  });
  const imgStyle = styleToString({ ...theme.image, margin: '0 auto' });
  const imgs = images
    .map((t) => `<img src="${escapeHtml(t.src)}" alt="${escapeHtml(t.alt)}" style="${imgStyle}" />`)
    .join('');
  return `<section style="${wrap}">${imgs}</section>`;
}

function renderInline(tokens: InlineToken[], theme: Theme, refs: RefIndex): string {
  return tokens
    .map((t) => {
      switch (t.type) {
        case 'text':
          return escapeHtml(t.value);
        case 'strong':
          return `<strong style="${styleToString(theme.strong)}">${renderInline(parseInline(t.value), theme, refs)}</strong>`;
        case 'em':
          return `<em style="${styleToString(theme.em)}">${renderInline(parseInline(t.value), theme, refs)}</em>`;
        case 'code':
          return `<code style="${styleToString(theme.inlineCode)}">${escapeHtml(t.value)}</code>`;
        case 'del':
          return `<del style="${styleToString({ color: theme.colors.muted })}">${escapeHtml(t.value)}</del>`;
        case 'link':
          if (isWechatAllowedHref(t.href)) {
            return `<a href="${escapeHtml(t.href)}" style="${styleToString(theme.link)}">${escapeHtml(t.text)}</a>`;
          }
          return renderExternalLinkText(t.text, t.href, theme);
        case 'image':
          return `<img src="${escapeHtml(t.src)}" alt="${escapeHtml(t.alt)}" style="${styleToString(theme.image)}" />`;
        case 'cite': {
          const n = escapeHtml(t.id);
          return `<sup style="${styleToString(theme.cite)}">${n}</sup>`;
        }
        case 'math':
          return `<span style="${styleToString(theme.math.inline)}">${renderMath(t.value)}</span>`;
        default:
          return '';
      }
    })
    .join('')
    // 防止移动端/公众号编辑器在 </strong> 与中文冒号之间断行导致冒号落到行首
    .replace(/<\/strong>([：:])/g, '$1</strong>');
}

function renderBlock(b: Block, theme: Theme, refs: RefIndex): string {
  switch (b.type) {
    case 'heading': {
      const tag = `h${Math.min(b.level, 6)}`;
      return `<${tag} style="${styleToString(withCanvas(headingStyle(b.level, theme), theme))}">${renderInline(parseInline(b.text), theme, refs)}</${tag}>`;
    }
    case 'paragraph':
      if (isImageOnlyParagraph(b.text)) return renderStandaloneImages(b.text, theme);
      return `<p style="${styleToString(withCanvas(theme.paragraph, theme))}">${renderInline(parseInline(b.text), theme, refs)}</p>`;
    case 'blockquote': {
      const inner = b.text
        .split(/\n+/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => renderInline(parseInline(line), theme, refs))
        .join('<br />');
      return `<blockquote style="${styleToString(theme.blockquote)}">${inner}</blockquote>`;
    }
    case 'code': {
      const cb = theme.codeBlock;
      const lang = b.lang ? `<p style="${styleToString(cb.lang)}">${escapeHtml(b.lang)}</p>` : '';
      return `<section style="${styleToString(cb.wrapper)}">${lang}<pre style="${styleToString(cb.pre)}"><code style="${styleToString(cb.code)}">${highlightCode(b.code, b.lang, theme.syntax)}</code></pre></section>`;
    }
    case 'divider':
      return `<section style="${styleToString(theme.divider.wrapper)}"><span style="${styleToString(theme.divider.line)}"></span></section>`;
    case 'table':
      return renderTable(b, theme, refs);
    case 'math':
      return `<p style="${styleToString(withCanvas(theme.math.block, theme))}">${renderMath(b.value)}</p>`;
    case 'list':
      return renderList(b, theme, refs);
    case 'callout':
      return renderCallout(b, theme, refs);
    case 'references':
      return renderReferences(b.entries, theme);
    default:
      return '';
  }
}

function headingStyle(level: number, theme: Theme): Style {
  if (level === 1) return theme.h1;
  if (level === 2) return theme.h2;
  return theme.h3; // H3 及更深层级统一使用 H3 视觉
}

function renderList(b: Extract<Block, { type: 'list' }>, theme: Theme, refs: RefIndex): string {
  const tag = b.ordered ? 'ol' : 'ul';
  const listStyle = withCanvas(b.ordered ? theme.list.ol : theme.list.ul, theme);
  const items = b.items.map((item) => renderListItem(item, theme, refs)).join('\n');
  return `<${tag} style="${styleToString(listStyle)}">\n${items}\n</${tag}>`;
}

function renderListItem(item: ListItem, theme: Theme, refs: RefIndex): string {
  const inner = renderInline(parseInline(item.text), theme, refs);
  const children = item.children?.length
    ? '\n' + item.children.map((c) => renderBlock(c, theme, refs)).join('\n')
    : '';
  return `<li style="${styleToString(theme.list.li)}">${inner}${children}</li>`;
}

function renderTable(b: Extract<Block, { type: 'table' }>, theme: Theme, refs: RefIndex): string {
  const ts = theme.table;
  const alignText = (a?: string) => (a === 'center' || a === 'right' ? a : 'left');
  const thead = `<thead><tr>${b.headers
    .map(
      (h, idx) =>
        `<th style="${styleToString({ ...ts.th, textAlign: alignText(b.align[idx]) })}">${renderInline(
          parseInline(h),
          theme,
          refs,
        )}</th>`,
    )
    .join('')}</tr></thead>`;
  const tbody = `<tbody>${b.rows
    .map(
      (row, rIdx) => {
        const stripe = rIdx % 2 === 1 ? ts.stripe : {};
        return `<tr>${row
          .map(
            (cell, cIdx) =>
              `<td style="${styleToString({
                ...ts.td,
                ...stripe,
                textAlign: alignText(b.align[cIdx]),
              })}">${renderInline(parseInline(cell), theme, refs)}</td>`,
          )
          .join('')}</tr>`;
      },
    )
    .join('')}</tbody>`;
  return `<section style="${styleToString(ts.wrapper)}"><table style="${styleToString(ts.table)}">${thead}${tbody}</table></section>`;
}

function renderCallout(b: Extract<Block, { type: 'callout' }>, theme: Theme, refs: RefIndex): string {
  const cs: CalloutStyle = theme.callout[b.kind];
  const label = b.title ?? cs.label;
  const title = `<p style="${styleToString(cs.title)}">${renderCalloutIcon(cs.icon, cs)}${renderInline(parseInline(label), theme, refs)}</p>`;
  const content = `<p style="${styleToString(cs.content)}">${renderInline(parseInline(b.content), theme, refs)}</p>`;
  return `<section style="${styleToString(cs.wrapper)}">${title}${content}</section>`;
}

/** 渲染文末参考来源列表。 */
function renderReferences(entries: Reference[], theme: Theme): string {
  const rs = theme.references;
  const head = `<p style="${styleToString(rs.title)}">${escapeHtml(rs.label)}</p>`;
  const items = entries
    .map((e) => {
      const parts: string[] = [];
      parts.push(`<span style="${styleToString(rs.refTitle)}">${escapeHtml(e.title)}</span>`);

      const meta: string[] = [];
      if (e.source) meta.push(escapeHtml(e.source));
      if (e.date) meta.push(escapeHtml(e.date));
      if (meta.length) parts.push(`<span style="${styleToString(rs.meta)}"> — ${meta.join(', ')}</span>`);

      if (e.url) {
        if (isWechatAllowedHref(e.url)) {
          parts.push(`<a href="${escapeHtml(e.url)}" style="${styleToString(rs.link)}">${escapeHtml(displayUrl(e.url))}</a>`);
        } else {
          parts.push(`<span style="${styleToString(rs.link)}">${escapeHtml(displayUrl(e.url))}</span>`);
        }
      }

      return `<li id="ref-${escapeHtml(e.id)}" style="${styleToString(rs.item)}"><sup style="${styleToString(rs.index)}">${escapeHtml(e.id)}</sup> ${parts.join(' ')}</li>`;
    })
    .join('\n');

  return `<section style="${styleToString(rs.wrapper)}">${head}<ol style="${styleToString(rs.list)}">\n${items}\n</ol></section>`;
}

function renderExternalLinkText(text: string, href: string, theme: Theme): string {
  const label = `<span style="${styleToString(theme.link)}">${escapeHtml(text)}</span>`;
  const shown = displayUrl(href);
  if (!text || text === href || text === shown) return label;
  return `${label}<span style="color:${theme.colors.muted}"> ${escapeHtml(shown)}</span>`;
}
