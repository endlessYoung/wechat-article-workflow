import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import sharp from 'sharp';

export const GIF_MAX_BYTES = 5 * 1024 * 1024;
export const LOCAL_IMG_RE = /src="((?!data:|https?:|\/\/|\/)[^"]+\.(?:png|jpe?g|webp|gif))"/gi;

/** 提取 HTML 中去重后的本地相对路径图片列表。 */
export function findLocalImages(html) {
  return [...new Set([...html.matchAll(LOCAL_IMG_RE)].map((m) => m[1]))];
}

/**
 * 把 HTML 引用的本地图片内联为 data URI：
 * - GIF（≤ 5MB）保持 image/gif 动图；
 * - PNG/JPG/WEBP 缩放到不超过 targetWidth 并输出 PNG。
 */
export async function inlineLocalImages(sourceHtml, baseDir, options = {}) {
  const {
    rels = findLocalImages(sourceHtml),
    targetWidth = 1080,
    palette = false,
    replaceCdn = false,
    log = console.log,
  } = options;

  let out = sourceHtml;
  for (const rel of rels) {
    const filePath = join(baseDir, rel);
    if (!existsSync(filePath)) {
      console.warn(`skip 内联（文件不存在）: ${rel}`);
      continue;
    }
    const buf = readFileSync(filePath);
    let dataUri;
    if (/\.gif$/i.test(rel)) {
      if (buf.length > GIF_MAX_BYTES) {
        console.warn(`GIF 超过 5MB，公众号无法作为动图插入: ${rel} (${(buf.length / 1024 / 1024).toFixed(2)}MB)`);
        continue;
      }
      dataUri = `data:image/gif;base64,${buf.toString('base64')}`;
    } else {
      const img = sharp(buf);
      const meta = await img.metadata();
      const pipeline = meta.width && meta.width > targetWidth
        ? img.resize({ width: targetWidth, withoutEnlargement: true })
        : img;
      const pngOpts = palette
        ? { compressionLevel: 9, palette: true, effort: 10 }
        : { compressionLevel: 9 };
      const png = await pipeline.png(pngOpts).toBuffer();
      dataUri = `data:image/png;base64,${png.toString('base64')}`;
    }

    out = out.split(`src="${rel}"`).join(`src="${dataUri}"`);
    if (replaceCdn) {
      const leaf = basename(rel).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(`src="https://cdn\\.jsdelivr\\.net/gh/[^"]+/${leaf}"`, 'g'), `src="${dataUri}"`);
    }
    log(`内联: ${rel} (${Math.round(buf.length / 1024)}KB)`);
  }
  return out;
}
