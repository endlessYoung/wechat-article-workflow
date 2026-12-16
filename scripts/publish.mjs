#!/usr/bin/env node
/**
 * 把 HTML 中的本地图片上传到 GitHub 图床（经 jsDelivr 加速），
 * 生成「可发布版」与「一键复制版」HTML，直接粘贴到公众号。
 *
 * 用法:
 *   node scripts/publish.mjs <article.html> [--repo owner/repo] [--slug folder] [--local]
 *
 * 环境变量:
 *   GITHUB_TOKEN   可选；未设置时自动读取 `gh auth token`
 *   WECHAT_IMG_REPO   图床仓库，默认 endlessYoung/wechat-blog-images
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join, dirname, basename } from 'node:path';
import { execSync } from 'node:child_process';
import { findLocalImages, inlineLocalImages } from './lib/inline-images.mjs';

const argv = process.argv.slice(2);
const input = argv[0];
let repo = process.env.WECHAT_IMG_REPO || 'endlessYoung/wechat-blog-images';
let slug = '';
let token = process.env.GITHUB_TOKEN || '';
let localOnly = false;
let skipBannerCheck = false;
for (let i = 1; i < argv.length; i++) {
  if (argv[i] === '--repo') repo = argv[++i];
  else if (argv[i] === '--slug') slug = argv[++i];
  else if (argv[i] === '--token') token = argv[++i];
  else if (argv[i] === '--local') localOnly = true;
  else if (argv[i] === '--skip-banner-check') skipBannerCheck = true;
}
if (!input) {
  console.error('用法: node scripts/publish.mjs <article.html> [--repo owner/repo] [--slug folder] [--local] [--skip-banner-check]');
  process.exit(1);
}
if (!localOnly && !token) {
  try {
    token = execSync('gh auth token', { encoding: 'utf8' }).trim();
  } catch {
    /* ignore */
  }
}
if (!localOnly && !token) {
  console.error('未获取到 GitHub token：请先 `gh auth login` 或设置 GITHUB_TOKEN。本地预览可用 --local。');
  process.exit(1);
}

const [owner, repoName] = repo.split('/');
const htmlPath = resolve(input);
const base = dirname(htmlPath);
const stem = basename(htmlPath).replace(/\.html?$/, '');
if (!slug) {
  slug = stem.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'article';
}

const sourceHtml = readFileSync(htmlPath, 'utf8');

// 生成前强制检查文首固定引流头图（top-banner.jpg）
if (!skipBannerCheck) {
  const firstImgMatch = /<img[^>]+src="([^"]+)"/i.exec(sourceHtml);
  const firstSrc = firstImgMatch ? firstImgMatch[1] : '';
  const firstH2Idx = sourceHtml.search(/<h2\b/i);
  const isTopBannerSrc = /(?:^|\/)top-banner\.(?:jpe?g|png|webp)$/i.test(firstSrc);
  const isBeforeH2 = firstImgMatch !== null && (firstH2Idx === -1 || firstImgMatch.index < firstH2Idx);
  if (!isTopBannerSrc || !isBeforeH2) {
    console.error('❌ 生成前头图校验失败：HTML 文首未检测到固定引流头图（top-banner.jpg）。');
    console.error('   请先将工作流根目录 assets/top-banner.jpg 复制到当前文章目录 images/top-banner.jpg，');
    console.error('   并在 article.md 第 1 行插入 ![星标关注引导图](images/top-banner.jpg) 后重新生成 article.html。');
    console.error('   （如确需跳过校验，请显式传入 --skip-banner-check）');
    process.exit(1);
  }
  if (!/^(?:data:|https?:|\/\/)/i.test(firstSrc)) {
    const bannerFile = join(base, firstSrc);
    if (!existsSync(bannerFile)) {
      console.error(`❌ 生成前头图校验失败：未找到头图文件 ${bannerFile}`);
      console.error('   请先从工作流根目录复制 assets/top-banner.jpg 到该路径后重试。');
      process.exit(1);
    }
  }
  console.log(`✓ 头图校验通过: ${firstSrc}`);

  // 若正文引用了可选文末底图（bottom-banner.*），同步核验本地文件存在；未引用时静默跳过
  const bottomMatch = /<img[^>]+src="([^"]*(?:^|\/)bottom-banner\.(?:jpe?g|png|webp))"/i.exec(sourceHtml);
  if (bottomMatch && !/^(?:data:|https?:|\/\/)/i.test(bottomMatch[1])) {
    const bottomFile = join(base, bottomMatch[1]);
    if (!existsSync(bottomFile)) {
      console.error(`❌ 生成前底图校验失败：未找到底图文件 ${bottomFile}`);
      console.error('   请先从工作流根目录复制 assets/bottom-banner.* 到该路径后重试。');
      process.exit(1);
    }
    console.log(`✓ 底图校验通过: ${bottomMatch[1]}`);
  }
}

let html = sourceHtml;
const unique = findLocalImages(html);

const authHeaders = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' };

if (localOnly) {
  console.log('本地复制页：图片内联进剪贴板，不上传图床');
}

for (let i = 0; i < unique.length; i++) {
  if (localOnly) break;
  const local = unique[i];
  const p = join(base, local);
  if (!existsSync(p)) {
    console.warn(`skip（文件不存在）: ${local}`);
    continue;
  }
  const ext = (local.split('.').pop() || 'png').toLowerCase();
  const name = `${String(i + 1).padStart(2, '0')}-${basename(local)}`;
  const apiPath = `${slug}/${name}`;
  const content = readFileSync(p).toString('base64');

  // 已存在则更新，否则新建
  let sha = '';
  const getRes = await fetch(
    `https://api.github.com/repos/${owner}/${repoName}/contents/${apiPath}`,
    { headers: authHeaders },
  );
  if (getRes.ok) sha = (await getRes.json()).sha;

  const body = { message: `upload ${name}`, content };
  if (sha) body.sha = sha;
  const res = await fetch(
    `https://api.github.com/repos/${owner}/${repoName}/contents/${apiPath}`,
    {
      method: 'PUT',
      headers: { ...authHeaders, 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );

  if (res.ok) {
    const publicUrl = `https://cdn.jsdelivr.net/gh/${owner}/${repoName}@main/${apiPath}`;
    html = html.split(`src="${local}"`).join(`src="${publicUrl}"`);
    console.log(`✓ ${local} -> ${name}`);
  } else {
    const text = await res.text();
    console.error(`✗ 上传失败 ${local}: ${res.status} ${text.slice(0, 160)}`);
  }
}

const publishPath = join(base, `${stem}-publish.html`);
if (!localOnly) {
  writeFileSync(publishPath, html, 'utf8');
}

const copyHtml = await inlineLocalImages(sourceHtml, base, { rels: unique, replaceCdn: true });

const scheme = 'only light';
const pageBg = '#ffffff';
const barBg = '#ffffff';
const barBorder = '#e0e0e0';
const hintColor = '#576b95';
const contentShadow = 'none';

const copyPage = `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="${scheme}">
<title>一键复制到公众号</title>
<style>
  html,body{color-scheme:${scheme}}
  body{margin:0;background:${pageBg};font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif}
  #bar{position:sticky;top:0;z-index:10;padding:12px 16px;background:${barBg};border-bottom:1px solid ${barBorder};text-align:center;box-shadow:0 1px 4px rgba(0,0,0,.06)}
  #bar button{font-size:16px;padding:11px 28px;border:none;border-radius:6px;background:#07c160;color:#fff;cursor:pointer}
  #bar button:active{opacity:.8}
  #hint{display:inline-block;margin-left:12px;color:${hintColor};font-size:14px}
  #wrap{max-width:660px;margin:20px auto;padding:0 10px;background:#ffffff}
  #content{background:#ffffff}
</style>
<div id="bar"><button onclick="copyRich()">📋 一键复制到公众号</button><span id="hint"></span></div>
<div id="wrap"><div id="content">${copyHtml}</div></div>
<script>
async function copyRich(){
  var el=document.getElementById('content');
  var hint=document.getElementById('hint');
  var imgs=el.querySelectorAll('img');
  for(var i=0;i<imgs.length;i++){
    var src=imgs[i].getAttribute('src')||'';
    if(!/^data:image\\//.test(src) && !/^https?:\\/\\//.test(src)){
      hint.textContent='❌ 还有图片是本地路径，粘贴进公众号会丢图';
      return;
    }
  }
  var html=el.innerHTML;
  var text=el.innerText;
  if(navigator.clipboard && window.ClipboardItem){
    try{
      var item=new ClipboardItem({
        'text/html':new Blob([html],{type:'text/html'}),
        'text/plain':new Blob([text],{type:'text/plain'})
      });
      await navigator.clipboard.write([item]);
      hint.textContent='✅ 已复制，图片在剪贴板里。去公众号编辑器 Ctrl+V';
      return;
    }catch(e){}
  }
  var r=document.createRange();
  r.selectNodeContents(el);
  var s=window.getSelection();
  s.removeAllRanges();
  s.addRange(r);
  var ok=false;
  try{ok=document.execCommand('copy')}catch(e){}
  s.removeAllRanges();
  hint.textContent=ok?'✅ 已复制，图片在剪贴板里。去公众号编辑器 Ctrl+V':'❌ 复制失败，请手动 Ctrl+A → Ctrl+C';
}
</script>`;

const copyPath = join(base, `${stem}-copy.html`);
writeFileSync(copyPath, copyPage, 'utf8');

if (!localOnly) console.log(`\n生成: ${publishPath}`);
console.log(`生成: ${copyPath}`);
console.log('一键复制：双击打开 -copy.html，点按钮，粘贴到公众号编辑器。');
