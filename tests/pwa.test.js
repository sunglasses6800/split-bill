const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file));
const text = (file) => read(file).toString('utf8').replace(/\r\n/g, '\n');

const sw = text('sw.js');
const VERSION_LINE = /^const VERSION = '(.*)';$/m;
const files = [...sw.match(/const FILES = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
const manifest = JSON.parse(text('manifest.webmanifest'));
const html = text('index.html');

// Width and height from the PNG header.
const pngSize = (file) => {
  const data = read(file);
  assert.equal(data.toString('latin1', 1, 4), 'PNG', file);
  return `${data.readUInt32BE(16)}x${data.readUInt32BE(20)}`;
};

test('manifest has what installing needs, with relative paths', () => {
  assert.equal(manifest.name, '旅行分帳');
  assert.equal(manifest.short_name, '旅行分帳');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  for (const icon of manifest.icons) {
    assert.doesNotMatch(icon.src, /^(\/|https?:)/);
    assert.equal(pngSize(icon.src), icon.sizes);
  }
  const plain = manifest.icons.filter((i) => !i.purpose).map((i) => i.sizes);
  assert.deepEqual(plain, ['192x192', '512x512']);
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'));
});

test('page links the manifest and the iPhone icon', () => {
  assert.match(html, /<link rel="manifest" href="manifest\.webmanifest">/);
  assert.match(html, /<link rel="apple-touch-icon" href="icons\/icon-180\.png">/);
  assert.equal(pngSize('icons/icon-180.png'), '180x180');
});

test('every file the page or manifest uses is available offline', () => {
  const used = [...html.matchAll(/(?:src|href)="([^"#]+)"/g)].map((m) => m[1]);
  assert.ok(used.length >= 8);
  for (const file of ['index.html', ...used, ...manifest.icons.map((i) => i.src)]) {
    assert.ok(files.includes(file), `sw.js FILES is missing ${file}`);
  }
  for (const file of files) assert.ok(fs.existsSync(path.join(root, file)), file);
});

test('sw.js VERSION matches the files', () => {
  const hash = createHash('sha256');
  hash.update(sw.replace(VERSION_LINE, ''));
  for (const file of files) hash.update(file).update(file.endsWith('.png') ? read(file) : text(file));
  const expected = hash.digest('hex').slice(0, 12);
  assert.equal(sw.match(VERSION_LINE)[1], expected, `App files changed. In sw.js set VERSION = '${expected}'`);
});

test('first download stays small', () => {
  const bytes = ['sw.js', ...files].reduce((sum, file) => sum + read(file).length, 0);
  assert.ok(bytes <= 150 * 1024, `${bytes} bytes`);
});
