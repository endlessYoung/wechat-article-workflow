#!/usr/bin/env node
/**
 * 渲染 HTML 并截取 #card 节点（若存在）或整页长图。
 * 复用系统 Chrome/Edge，无需额外下载内核。
 * 用法: node scripts/screenshot.mjs <input.html> [output.png] [viewportWidth=800]
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launchBrowser } from './lib/browser.mjs';

const [input, output = 'screenshot.png', widthArg = '800'] = process.argv.slice(2);
if (!input) {
  console.error('用法: node scripts/screenshot.mjs <input.html> [output.png] [viewportWidth=800]');
  process.exit(1);
}

const content = readFileSync(resolve(input), 'utf8');
const width = parseInt(widthArg, 10) || 800;

const browser = await launchBrowser({
  defaultViewport: { width, height: 1000, deviceScaleFactor: 2 },
});

try {
  const page = await browser.newPage();
  const isFullDoc = /<!doctype|<html\b/i.test(content);
  const html = isFullDoc
    ? content
    : '<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#ffffff;}</style>' + content;
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts?.ready).catch(() => {});
  await new Promise((r) => setTimeout(r, 600));
  const card = await page.$('#card');
  if (card) {
    await card.screenshot({ path: output });
  } else {
    await page.screenshot({ path: output, fullPage: true });
  }
  console.log(`saved: ${output}`);
} finally {
  await browser.close();
}
