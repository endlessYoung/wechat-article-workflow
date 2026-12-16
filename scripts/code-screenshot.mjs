#!/usr/bin/env node
/**
 * 把 Markdown 里的围栏代码块渲染成主题风格卡片截图。
 * 卡片样式与语法色从 Theme 读取，与 wechat-format --theme 必须一致。
 * 公众号排版必须用 --all --replace：全部截图、写回 Markdown、不得删减代码。
 *
 * 用法:
 *   node --import tsx scripts/code-screenshot.mjs --md article.md --all --replace --theme anthropic
 *   node --import tsx scripts/code-screenshot.mjs --md article.md [--out-dir images] [--replace] [--all] [--theme anthropic]
 *
 * 默认只截过长块（任一行显示宽度 > 36，或行数 ≥ 7）。
 * 排版公众号 HTML 前必须加 --all，短 SQL / XML / 一行代码也不能留在文里。
 * 截图保留完整代码，不删减；卡片固定宽度、长行折行，避免出图被裁切。
 * 完整源码另存 images/src/。
 * 正文已是代码图、且 images/src 仍在时，会先还原围栏再按当前主题重截。
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import { getTheme, listThemeIds } from '../src/themes/registry.ts';
import { styleToString } from '../src/utils/css.ts';
import { escapeHtml } from '../src/utils/escape.ts';
import { highlightCode, HIGHLIGHT_LANGS } from '../src/utils/highlight.ts';

const FENCE_RE = /^(`{3,})([^\n]*)\n([\s\S]*?)^`{3,}\s*$/gm;
const CODE_IMG_RE = /!\[([^\]]+?) 代码\]\(images\/(code-\d+)\.png\)\n?/g;
const MAX_DISPLAY_COLS = 36;
const MIN_LINES = 7;

const argv = process.argv.slice(2);
let mdPath = '';
let outDir = '';
let replace = false;
let all = false;
let themeId = 'anthropic';
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--md') mdPath = argv[++i];
  else if (argv[i] === '--out-dir') outDir = argv[++i];
  else if (argv[i] === '--replace') replace = true;
  else if (argv[i] === '--all') all = true;
  else if (argv[i] === '--theme') themeId = argv[++i];
}

let theme;
try {
  theme = getTheme(themeId);
} catch {
  console.error(`未知截图主题 "${themeId}"。可用: ${listThemeIds().join(', ')}`);
  process.exit(1);
}

if (!mdPath) {
  console.error(
    '用法: node --import tsx scripts/code-screenshot.mjs --md article.md [--out-dir images] [--replace] [--all] [--theme anthropic]',
  );
  process.exit(1);
}

const executablePath = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => existsSync(p));
if (!executablePath) {
  console.error('未找到 Chrome/Edge。');
  process.exit(1);
}

function displayWidth(s) {
  let w = 0;
  for (const ch of s) w += ch.codePointAt(0) > 127 ? 2 : 1;
  return w;
}

function needsScreenshot(code) {
  const lines = code.replace(/\n$/, '').split('\n');
  const max = Math.max(0, ...lines.map(displayWidth));
  return max > MAX_DISPLAY_COLS || lines.length >= MIN_LINES;
}

function srcExt(lang) {
  const l = (lang || '').toLowerCase();
  if (l === 'kotlin' || l === 'kt' || l === 'kts') return '.kt';
  if (l === 'xml') return '.xml';
  if (l === 'java') return '.java';
  return '.txt';
}

function collectFences(source) {
  const fences = [];
  source.replace(FENCE_RE, (full, _ticks, info, body) => {
    const lang = (info || '').trim().split(/\s+/)[0] || 'code';
    fences.push({ full, lang, code: body });
    return full;
  });
  return fences;
}

function findSrcFile(srcDir, stem, lang) {
  const preferred = join(srcDir, stem + srcExt(lang));
  if (existsSync(preferred)) return preferred;
  const hit = readdirSync(srcDir).find((n) => n.startsWith(`${stem}.`));
  return hit ? join(srcDir, hit) : '';
}

function restoreFencesFromImages(source, srcDir) {
  if (!existsSync(srcDir)) return { md: source, count: 0 };
  let count = 0;
  const md = source.replace(CODE_IMG_RE, (full, altLang, stem) => {
    const lang = (altLang || 'code').trim();
    const srcPath = findSrcFile(srcDir, stem, lang);
    if (!srcPath) {
      console.warn(`无法还原 ${stem}（images/src 缺失）`);
      return full;
    }
    count += 1;
    const code = readFileSync(srcPath, 'utf8').replace(/\n$/, '');
    return '```' + lang + '\n' + code + '\n```\n\n';
  });
  return { md, count };
}

const KEY_MARK = /[ \t]*\/\*@@\*\/[ \t]*$/;

function paint(code, lang) {
  return highlightCode(code, lang, theme.syntax).replace(
    /style="color:([^;"]+)/g,
    'style="color:$1 !important',
  );
}

/** 行尾 `/*@@*​/` 标记关键行：截图时去掉标记，并把连续标记行圈在一起。 */
function renderCode(code, lang) {
  const lines = code.replace(/\n$/, '').split('\n');
  if (!lines.some((line) => KEY_MARK.test(line))) return paint(code.replace(/\n$/, ''), lang);

  const cleaned = lines.map((line) => ({
    marked: KEY_MARK.test(line),
    text: line.replace(KEY_MARK, ''),
  }));
  let html = '';
  for (let i = 0; i < cleaned.length; i++) {
    if (!cleaned[i].marked) {
      html += paint(cleaned[i].text, lang) + '\n';
      continue;
    }
    let j = i;
    while (j < cleaned.length && cleaned[j].marked) j++;
    const group = cleaned.slice(i, j).map((line) => line.text);
    const base = group[0].match(/^\s*/)[0];
    const body = group
      .map((line) => (line.startsWith(base) ? line.slice(base.length) : line))
      .join('\n');
    html += `${escapeHtml(base)}<span class="keybox">${paint(body, lang)}</span>\n`;
    i = j - 1;
  }
  return html.replace(/\n$/, '');
}

function cardHtml(code, lang) {
  const rawLang = (lang || '').trim();
  const highlighted = renderCode(code, rawLang);
  const resolved = ({ kt: 'kotlin', kts: 'kotlin', html: 'xml', aidl: 'java', proto: 'protobuf', pbtxt: 'protobuf', sh: 'bash', shell: 'bash' })[rawLang.toLowerCase()] ?? rawLang.toLowerCase();
  if (HIGHLIGHT_LANGS.has(resolved) && !highlighted.includes('<span style="color:')) {
    throw new Error(`高亮渲染失败：${rawLang || resolved} 没有关键字着色，拒绝出图`);
  }
  const label = rawLang || 'code';
  const pageBg = String(theme.article.backgroundColor ?? '#ffffff');
  const colorScheme = String(theme.article.colorScheme ?? 'only light');
  const forced = String(theme.article.forcedColorAdjust ?? 'none');
  const cardBg = String(theme.codeBlock.wrapper.backgroundColor ?? theme.colors.surface ?? pageBg);
  const wrapper = {
    ...theme.codeBlock.wrapper,
    margin: '0',
    width: 'max-content',
    maxWidth: '640px',
    boxSizing: 'border-box',
    overflow: 'hidden',
  };
  // 公众号 HTML 用 break-all；PNG 可在词边界折行，避免截图把单词从中间切开。
  const pre = {
    ...theme.codeBlock.pre,
    wordBreak: 'break-word',
    overflowWrap: 'anywhere',
    maxWidth: '608px',
  };
  return `<!doctype html>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: fit-content; background: ${cardBg}; color-scheme: ${colorScheme}; forced-color-adjust: ${forced}; }
  #card { display: inline-block; width: max-content; max-width: 640px; box-sizing: border-box; vertical-align: top; }
  .keybox {
    display: inline-block;
    border: 2px solid #d97757;
    border-radius: 6px;
    padding: 0 6px;
    margin: 1px 0;
    background: transparent;
    white-space: pre;
    vertical-align: top;
    line-height: inherit;
  }
</style>
<section id="card" style="${styleToString(wrapper)}">
  <p style="${styleToString(theme.codeBlock.lang)}">${escapeHtml(label)}</p>
  <pre style="${styleToString(pre)}"><code style="${styleToString(theme.codeBlock.code)}">${highlighted}</code></pre>
</section>`;
}

const absMd = resolve(mdPath);
let md = readFileSync(absMd, 'utf8');
const base = dirname(absMd);
const imgDir = resolve(base, outDir || 'images');
const srcDir = join(imgDir, 'src');
mkdirSync(srcDir, { recursive: true });

// 预检查文首 top-banner 头图
const firstNonEmptyLine = md.split(/\r?\n/).find((l) => l.trim() !== '')?.trim() ?? '';
const bannerMatch = /^!\[[^\]]*\]\(([^)]*top-banner\.(?:jpe?g|png|webp))\)\s*$/i.exec(firstNonEmptyLine);
if (!bannerMatch) {
  console.warn('⚠ 头图检查提醒：正文第 1 行未检测到 top-banner（![星标关注引导图](images/top-banner.jpg)），后续 publish.mjs 将拦截。');
} else if (!existsSync(resolve(base, bannerMatch[1])) && !existsSync(join(imgDir, 'top-banner.jpg'))) {
  console.warn(`⚠ 头图检查提醒：正文已引用 ${bannerMatch[1]}，但未找到头图文件，请先复制 assets/top-banner.jpg。`);
}

let fences = collectFences(md);
if (fences.length === 0) {
  const restored = restoreFencesFromImages(md, srcDir);
  if (restored.count > 0) {
    console.log(`从 images/src 还原 ${restored.count} 个代码块，按主题 ${theme.id} 重截`);
    md = restored.md;
    fences = collectFences(md);
  }
}

const targets = fences
  .map((f, i) => ({ ...f, index: i }))
  .filter((f) => all || needsScreenshot(f.code));

if (targets.length === 0) {
  console.log('没有需要截图的代码块。');
  process.exit(0);
}

console.log(`代码图主题: ${theme.id}（与 wechat-format --theme 必须相同）`);

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-color-profile=srgb'],
  defaultViewport: { width: 640, height: 2400, deviceScaleFactor: 2 },
});

try {
  const page = await browser.newPage();
  let shotIndex = 0;
  for (const f of targets) {
    shotIndex += 1;
    const name = `code-${String(shotIndex).padStart(2, '0')}.png`;
    const pngPath = join(imgDir, name);
    const srcPath = join(srcDir, name.replace(/\.png$/, srcExt(f.lang)));
    writeFileSync(srcPath, f.code.replace(/\n$/, '') + '\n', 'utf8');

    await page.setContent(cardHtml(f.code, f.lang), { waitUntil: 'load' });
    const painted = await page.$eval('#card code', (el) => el.querySelectorAll('span[style*="color"]').length);
    const resolvedLang = ({ kt: 'kotlin', kts: 'kotlin', html: 'xml', aidl: 'java', proto: 'protobuf', pbtxt: 'protobuf', sh: 'bash', shell: 'bash' })[(f.lang || '').toLowerCase()] ?? (f.lang || '').toLowerCase();
    if (HIGHLIGHT_LANGS.has(resolvedLang) && painted === 0) {
      throw new Error(`${name}: 页面渲染后仍无着色 span（${f.lang}）`);
    }
    await page.evaluate(() => {
      const card = document.getElementById('card');
      const pre = card.querySelector('pre');
      const code = pre.querySelector('code') || pre;
      pre.style.whiteSpace = 'pre';
      pre.style.maxWidth = 'none';
      card.style.width = 'max-content';
      card.style.maxWidth = 'none';
      const range = document.createRange();
      range.selectNodeContents(code);
      const textW = range.getBoundingClientRect().width;
      const cs = getComputedStyle(card);
      const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      const borderX = parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
      const width = Math.min(640, Math.max(280, Math.ceil(textW + padX + borderX + 4)));
      pre.style.whiteSpace = 'pre-wrap';
      pre.style.overflowWrap = 'anywhere';
      pre.style.wordBreak = 'break-word';
      pre.style.maxWidth = `${width - padX - borderX}px`;
      card.style.width = `${width}px`;
      card.style.maxWidth = `${width}px`;
    });
    const el = await page.$('#card');
    const box = await el.boundingBox();
    if (!box) throw new Error(`${name}: 无法读取卡片尺寸`);
    if (box.width > 650) {
      throw new Error(`${name}: 截图宽度 ${Math.round(box.width)}px，右侧会留下空白，已拒绝出图`);
    }
    await el.screenshot({ path: pngPath, type: 'png' });
    console.log(`✓ ${name}  (${f.code.replace(/\n$/, '').split('\n').length} 行)`);

    if (replace) {
      const imgMd = `![${f.lang} 代码](images/${name})\n`;
      const at = md.indexOf(f.full);
      if (at === -1) {
        console.warn(`未在 Markdown 中定位代码块: ${name}`);
        continue;
      }
      md = md.slice(0, at) + imgMd + md.slice(at + f.full.length);
    }
  }
} finally {
  await browser.close();
}

if (replace) {
  writeFileSync(absMd, md, 'utf8');
  console.log(`已写回 ${absMd}`);
}
console.log(`共 ${targets.length} 张截图 → ${imgDir}`);
