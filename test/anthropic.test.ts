import { test } from 'node:test';
import assert from 'node:assert/strict';
import { format, getTheme, listThemeIds } from '../src/index.js';

test('anthropic 主题已注册', () => {
  assert.ok(listThemeIds().includes('anthropic'));
  assert.equal(getTheme('anthropic').id, 'anthropic');
});

test('anthropic 主题输出浅色锁定包裹 + 衬线正文', () => {
  const { html } = format('正文段落。', { theme: 'anthropic' });
  assert.ok(html.includes('color-scheme:only light'), '应锁定浅色，不跟随系统深色');
  assert.ok(html.includes('forced-color-adjust:none'), '应防止暗色模式强行反色');
  assert.ok(html.includes('font-family:Georgia'), '正文应为衬线');
  assert.ok(html.startsWith('<section style='), '应包裹整篇 section');
  assert.doesNotMatch(html, /<td bgcolor=/, '纸张底不能靠表格，否则插图会拆掉底色');
});

test('anthropic 正文字号适合手机阅读列宽', () => {
  const { html } = format('正文段落。', { theme: 'anthropic' });
  const p = html.match(/<p style="[^"]*">/)?.[0] ?? '';
  assert.match(p, /font-size:15px/);
  assert.doesNotMatch(p, /letter-spacing/);
});

test('anthropic 引用上标为陶土色，正文不做跳转链接', () => {
  const { html } = format('结论[1]。\n\n:::references\n[1]: 标题 | 来源\n:::', { theme: 'anthropic' });
  assert.ok(html.includes('color:#d97757'));
  assert.ok(!html.includes('href="#ref-1"'));
});

test('minimal 主题不包裹 article', () => {
  const { html } = format('正文', { theme: 'minimal' });
  assert.ok(!html.startsWith('<section'), 'minimal 不应有整篇包裹');
  assert.ok(html.startsWith('<p style='));
});

test('含引号的字体名被正确转义，不破坏 style 属性', () => {
  const { html } = format('正文', { theme: 'anthropic' });
  assert.ok(html.includes('&quot;Times New Roman&quot;'));
});
