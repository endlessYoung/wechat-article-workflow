import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const CANDIDATES = [
  process.env.CHROME_PATH,
  process.env.PUPPETEER_EXECUTABLE_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
];

/** 探测本机可用的 Chrome / Edge 可执行路径。 */
export function findBrowser() {
  const hit = CANDIDATES.find((p) => p && existsSync(p));
  if (!hit) {
    throw new Error('未找到 Chrome/Edge，请安装或设置环境变量 CHROME_PATH。');
  }
  return hit;
}

/** 启动统一配置的无头浏览器（锁定 sRGB，避免偏色与暗色模式反色）。 */
export function launchBrowser(extra = {}) {
  const executablePath = findBrowser();
  const { args = [], ...rest } = extra;
  return puppeteer.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-color-profile=srgb', ...args],
    ...rest,
  });
}
