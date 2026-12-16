#!/usr/bin/env node
/**
 * 把 HTML 中引用的本地图片内嵌为 base64（自动压缩 + 统一宽度），生成自包含文件。
 * 用法: node scripts/embed-images.mjs <input.html> [output.html] [targetWidth=1080]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { inlineLocalImages } from './lib/inline-images.mjs';

const [input, output, widthArg = '1080'] = process.argv.slice(2);
if (!input) {
  console.error('用法: node scripts/embed-images.mjs <input.html> [output.html] [targetWidth=1080]');
  process.exit(1);
}

const htmlPath = resolve(input);
const outPath = output ? resolve(output) : htmlPath.replace(/\.html?$/, '-inline.html');
const targetWidth = parseInt(widthArg, 10) || 1080;

const source = readFileSync(htmlPath, 'utf8');
const html = await inlineLocalImages(source, dirname(htmlPath), {
  targetWidth,
  palette: true,
});

writeFileSync(outPath, html, 'utf8');
console.log(`saved: ${outPath} (${Math.round(html.length / 1024)} KB)`);
