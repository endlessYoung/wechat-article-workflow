import { readFileSync, existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

/**
 * 把含 #card 的自包含 HTML（时序图 / 流程图 SVG）截成 PNG。
 *
 * 用法:
 *   node scripts/shot-html-card.mjs <in.html> <out.png>
 */
const htmlPath = process.argv[2];
const pngPath = process.argv[3];
const chrome = [
  String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`,
  String.raw`C:\Program Files (x86)\Google\Chrome\Application\chrome.exe`,
  String.raw`C:\Program Files\Microsoft\Edge\Application\msedge.exe`,
].find((p) => existsSync(p));
if (!chrome) {
  console.error('未找到 Chrome/Edge。');
  process.exit(1);
}
if (!htmlPath || !pngPath) {
  console.error('用法: node scripts/shot-html-card.mjs <in.html> <out.png>');
  process.exit(1);
}

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-color-profile=srgb'],
  defaultViewport: { width: 720, height: 1600, deviceScaleFactor: 2 },
});
const page = await browser.newPage();
await page.setContent(readFileSync(htmlPath, 'utf8'), { waitUntil: 'load' });
const el = await page.$('#card');
if (!el) {
  console.error('页面里没有 #card，拒绝出图。');
  process.exit(1);
}
const box = await el.boundingBox();
if (!box) {
  console.error('无法读取 #card 尺寸。');
  process.exit(1);
}
if (box.width > 650) {
  console.error(`#card 宽度 ${Math.round(box.width)}px > 640，拒绝出图（公众号列宽）。`);
  process.exit(1);
}
await el.screenshot({ path: pngPath, type: 'png' });
console.log('wrote', pngPath, `${Math.round(box.width)}x${Math.round(box.height)}`);
await browser.close();
