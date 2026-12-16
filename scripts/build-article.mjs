#!/usr/bin/env node
/**
 * 公众号文章一键发布流水线（不破坏原 article.md 中的源码块）：
 *   1. 检查并自动拷贝 assets/top-banner.jpg → <文章目录>/images/top-banner.jpg
 *   2. 在临时副本中执行代码块全转图（输出到 <文章目录>/images/code-0N.png，源码备份到 images/src/）
 *   3. 按指定主题（默认 anthropic）渲染内联样式 HTML → <文章目录>/article.html
 *   4. 生成全图片 base64 内联的一键复制页 → <文章目录>/article-copy.html（传 --upload 时同步上传图床）
 *   5. 自动调用通用 verify-copy.mjs 在无头浏览器中完成终验
 *
 * 用法:
 *   npm run article -- <文章目录或article.md> [--theme anthropic] [--upload] [--auto-banner] [--skip-verify]
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format } from '../src/index.ts';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);

let target = '';
let theme = 'anthropic';
let upload = false;
let autoBanner = false;
let noBottomBanner = false;
let skipBannerCheck = false;
let skipVerify = false;

for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--theme') theme = argv[++i];
  else if (a === '--upload') upload = true;
  else if (a === '--auto-banner') autoBanner = true;
  else if (a === '--no-bottom-banner') noBottomBanner = true;
  else if (a === '--skip-banner-check') skipBannerCheck = true;
  else if (a === '--skip-verify') skipVerify = true;
  else if (!a.startsWith('-')) target = a;
}

if (!target) {
  console.error('用法: npm run article -- <文章目录或article.md> [--theme anthropic] [--upload] [--auto-banner] [--no-bottom-banner] [--skip-verify]');
  process.exit(1);
}

const resolvedTarget = resolve(target);
if (!existsSync(resolvedTarget)) {
  console.error(`找不到目标路径: ${resolvedTarget}`);
  process.exit(1);
}

const isDir = statSync(resolvedTarget).isDirectory();
const articleDir = isDir ? resolvedTarget : dirname(resolvedTarget);
const mdPath = isDir ? join(articleDir, 'article.md') : resolvedTarget;
if (!existsSync(mdPath)) {
  console.error(`找不到 Markdown 文件: ${mdPath}`);
  process.exit(1);
}

const imgDir = join(articleDir, 'images');
mkdirSync(imgDir, { recursive: true });

// 1. 检查并自动拷贝固定头图 assets/top-banner.jpg
const defaultBannerSrc = join(REPO_ROOT, 'assets', 'top-banner.jpg');
const localBannerDst = join(imgDir, 'top-banner.jpg');
let md = readFileSync(mdPath, 'utf8');
const firstLine = md.split(/\r?\n/).find((l) => l.trim() !== '')?.trim() ?? '';
const hasBannerLine = /^!\[[^\]]*\]\([^)]*top-banner\.(?:jpe?g|png|webp)\)\s*$/i.test(firstLine);

if (!skipBannerCheck) {
  if (!existsSync(localBannerDst) && existsSync(defaultBannerSrc)) {
    copyFileSync(defaultBannerSrc, localBannerDst);
    console.log(`✓ 已自动复制头图: assets/top-banner.jpg → ${localBannerDst}`);
  }
  if (!hasBannerLine) {
    if (autoBanner) {
      md = `![星标关注引导图](images/top-banner.jpg)\n\n${md}`;
      console.log('✓ 已在临时构建副本第 1 行自动注入 top-banner.jpg（未修改原 article.md）');
    } else {
      console.error('❌ 流水线校验失败：article.md 第 1 行缺少 ![星标关注引导图](images/top-banner.jpg)。');
      console.error('   请在正文第 1 行插入该头图，或追加 --auto-banner 仅在本次 HTML 构建中自动注入。');
      process.exit(1);
    }
  }
}

// 1.5 预留可选文末引流底图槽位（assets/bottom-banner.jpg|png|webp，当前为空则静默跳过）
if (!noBottomBanner) {
  const bottomCandidates = ['bottom-banner.jpg', 'bottom-banner.jpeg', 'bottom-banner.png', 'bottom-banner.webp'];
  const bottomAssetName = bottomCandidates.find((name) => existsSync(join(REPO_ROOT, 'assets', name)));
  const hasBottomInMd = /!\[[^\]]*\]\([^)]*bottom-banner\.(?:jpe?g|png|webp)\)/i.test(md);
  if (bottomAssetName) {
    const srcBottom = join(REPO_ROOT, 'assets', bottomAssetName);
    const dstBottom = join(imgDir, bottomAssetName);
    if (!existsSync(dstBottom)) {
      copyFileSync(srcBottom, dstBottom);
      console.log(`✓ 已自动复制底图: assets/${bottomAssetName} → ${dstBottom}`);
    }
    if (!hasBottomInMd) {
      md = `${md.trimEnd()}\n\n![文末关注引导图](images/${bottomAssetName})\n`;
      console.log(`✓ 已在临时构建副本末尾自动追加 images/${bottomAssetName}（未修改原 article.md）`);
    }
  }
}

// 2. 在系统临时目录中执行无损代码块转图，保持原 article.md 源码纯净
const tmpMd = join(tmpdir(), `wechat-build-${Date.now()}-${process.pid}.md`);
const htmlPath = join(articleDir, 'article.html');
const copyPath = join(articleDir, 'article-copy.html');

try {
  // 适度收紧 SQL 行尾注释前过长对齐空白，避免 640px 代码卡片折行凌乱（仅作用于临时副本）
  const workingMd = md.replace(/(\S) {3,}(-- )/g, '$1  $2');
  writeFileSync(tmpMd, workingMd, 'utf8');

  console.log(`\n[1/4] 代码块转图（主题: ${theme}）...`);
  execFileSync(
    process.execPath,
    [
      '--import', 'tsx',
      join(REPO_ROOT, 'scripts', 'code-screenshot.mjs'),
      '--md', tmpMd,
      '--out-dir', imgDir,
      '--all', '--replace',
      '--theme', theme,
    ],
    { stdio: 'inherit', cwd: REPO_ROOT },
  );

  // 3. 渲染内联样式 HTML
  console.log(`\n[2/4] 渲染内联样式 HTML（主题: ${theme}）...`);
  const processedMd = readFileSync(tmpMd, 'utf8');
  const result = format(processedMd, { theme });
  writeFileSync(htmlPath, result.html, 'utf8');
  console.log(`✓ 已写入 ${htmlPath}（共 ${result.stats.totalBlocks} 块，${result.stats.images} 张图）`);
  for (const w of result.warnings) {
    console.warn(`⚠ ${w}`);
  }

  // 4. 生成一键复制页（与可选图床发布页）
  console.log(`\n[3/4] 生成一键复制页${upload ? '并上传图床' : '（本地内联模式）'}...`);
  const pubArgs = [join(REPO_ROOT, 'scripts', 'publish.mjs'), htmlPath];
  if (!upload) pubArgs.push('--local');
  if (skipBannerCheck) pubArgs.push('--skip-banner-check');
  execFileSync(process.execPath, pubArgs, { stdio: 'inherit', cwd: REPO_ROOT });

  // 5. 自动无头浏览器验收
  if (!skipVerify) {
    console.log('\n[4/4] 执行一键复制页自动验收...');
    const verifyArgs = [join(REPO_ROOT, 'scripts', 'verify-copy.mjs'), copyPath];
    if (skipBannerCheck) verifyArgs.push('--skip-banner-check');
    execFileSync(process.execPath, verifyArgs, { stdio: 'inherit', cwd: REPO_ROOT });
  }
} finally {
  if (existsSync(tmpMd)) {
    unlinkSync(tmpMd);
  }
}

console.log(`\n🎉 发布流水线完成：${copyPath}`);
