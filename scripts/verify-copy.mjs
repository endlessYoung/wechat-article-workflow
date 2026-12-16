#!/usr/bin/env node
/**
 * 通用校验 -copy.html：
 * 1) 一键复制按钮存在且可点击复制带内联样式的 text/html
 * 2) 文首存在 top-banner 引流图（可通过 --skip-banner-check 跳过）
 * 3) 全部图片均为 data:image/ 且加载正常（naturalWidth > 0）
 * 4) 无残留 <pre>/``` 代码块（可通过 --allow-code 跳过）、无残留 LaTeX、无非 mp 外链
 *
 * 用法: node scripts/verify-copy.mjs <article-copy.html> [--skip-banner-check] [--allow-code]
 */
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { launchBrowser } from './lib/browser.mjs';

const argv = process.argv.slice(2);
const input = argv.find((a) => !a.startsWith('--'));
const skipBanner = argv.includes('--skip-banner-check');
const allowCode = argv.includes('--allow-code');

if (!input) {
  console.error('用法: node scripts/verify-copy.mjs <article-copy.html> [--skip-banner-check] [--allow-code]');
  process.exit(1);
}

const fileUrl = pathToFileURL(resolve(input)).href;
const browser = await launchBrowser();

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
};

try {
  const page = await browser.newPage();
  await browser.defaultBrowserContext().overridePermissions('file://', ['clipboard-read', 'clipboard-write']);
  await page.goto(fileUrl, { waitUntil: 'load' });
  await new Promise((r) => setTimeout(r, 600));

  const inspect = await page.evaluate(() => {
    const btn = document.querySelector('#bar button');
    const content = document.getElementById('content');
    const html = content ? content.innerHTML : '';
    const text = content ? content.innerText.trim() : '';
    const imgs = [...document.querySelectorAll('#content img')];
    const brokenImgs = imgs.filter((i) => !i.complete || i.naturalWidth === 0).length;
    const nonDataImgs = imgs.filter((i) => !(i.getAttribute('src') || '').startsWith('data:image/')).length;
    const firstImg = imgs[0];
    const firstH2 = content ? content.querySelector('h2') : null;
    const firstImgBeforeH2 = firstImg && (!firstH2 || Boolean(firstImg.compareDocumentPosition(firstH2) & Node.DOCUMENT_POSITION_FOLLOWING));
    const hasTopBannerAlt = Boolean(firstImg && /星标|关注|banner/i.test(firstImg.getAttribute('alt') || ''));
    const badLinks = [...document.querySelectorAll('#content a[href]')]
      .map((a) => a.getAttribute('href') || '')
      .filter((h) => !/^https?:\/\/mp\.weixin\.qq\.com\//i.test(h));
    return {
      btnText: btn ? btn.textContent.trim() : '',
      textLen: text.length,
      imgCount: imgs.length,
      brokenImgs,
      nonDataImgs,
      firstImgAlt: firstImg ? (firstImg.getAttribute('alt') || '') : '',
      firstImgBeforeH2,
      hasTopBannerAlt,
      hasPre: /<pre\b/i.test(html) || html.includes('```'),
      rawLatex: /\\(frac|text|rightarrow|longrightarrow|times)\b|\$\$/.test(html),
      badLinks,
    };
  });

  check('一键复制按钮存在', inspect.btnText.includes('一键复制'), inspect.btnText);
  check('正文内容非空', inspect.textLen > 0, `${inspect.textLen} 字符`);
  if (!skipBanner) {
    check(
      '文首包含 top-banner 头图',
      inspect.imgCount > 0 && inspect.firstImgBeforeH2 && inspect.hasTopBannerAlt,
      inspect.firstImgAlt || '未检测到首图',
    );
  }
  check(
    '全部图片已内联且加载正常',
    inspect.brokenImgs === 0 && inspect.nonDataImgs === 0,
    `${inspect.imgCount - inspect.brokenImgs}/${inspect.imgCount} 加载成功，非内联 ${inspect.nonDataImgs}`,
  );
  if (!allowCode) {
    check('无残留围栏代码块', !inspect.hasPre);
  }
  check('无残留 LaTeX 命令', !inspect.rawLatex);
  check('无非 mp.weixin.qq.com 外链 <a href>', inspect.badLinks.length === 0, inspect.badLinks.join(', '));

  await page.click('#bar button');
  await new Promise((r) => setTimeout(r, 400));
  const hint = await page.evaluate(() => document.getElementById('hint')?.textContent || '');
  check('点击后提示「已复制」', hint.includes('已复制'), hint);

  try {
    const clip = await page.evaluate(async () => {
      const items = await navigator.clipboard.read();
      const out = {};
      for (const item of items) {
        for (const type of item.types) {
          out[type] = await (await item.getType(type)).text();
        }
      }
      return out;
    });
    const htmlClip = clip['text/html'] || '';
    check('剪贴板为带内联样式的 text/html', /style="/.test(htmlClip), `types=[${Object.keys(clip).join(', ')}]`);
  } catch (e) {
    check('读回剪贴板（clipboard.read）', false, String(e.message).slice(0, 120));
  }
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${failed.length === 0 ? '全部通过' : `${failed.length} 项失败`}（共 ${results.length} 项）`);
process.exit(failed.length === 0 ? 0 : 1);
