import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { parse } from 'acorn';

const tablet = fileURLToPath(new URL('../public/tablet/', import.meta.url));
const sources = readdirSync(tablet, { recursive: true, withFileTypes: true })
  .filter((file) => file.isFile() && /\.(css|html|js)$/.test(file.name));
const assets = new Map();
const fonts = new Set();
let uncompressed = 0;
let compressed = 0;
const sizes = new Map();

for (const file of sources) {
  const filename = join(file.parentPath, file.name);
  const buffer = readFileSync(filename);
  const path = relative(tablet, filename).replaceAll('\\', '/');
  const source = buffer.toString('utf8');
  assets.set(path, source);
  uncompressed += buffer.length;
  const gzipBytes = gzipSync(buffer).length;
  compressed += gzipBytes;
  sizes.set(path, [buffer.length, gzipBytes]);
  if (file.name.endsWith('.js')) {
    let ast;
    try {
      ast = parse(source, { ecmaVersion: 5 });
    } catch (error) {
      throw new Error(`${file.name}: ${error.message}`);
    }
    const forbidden = new Set(['fetch', 'Promise', 'WebSocket', 'serviceWorker']);
    // Home screen installation is optional. Keep these APIs out of the console bundle.
    if (path === 'install.js') forbidden.delete('serviceWorker');
    if (path === 'sw.js') forbidden.delete('fetch');
    const queue = [ast];
    for (const node of queue) {
      assert.ok(node.type !== 'Identifier' || !forbidden.has(node.name), `${file.name}: forbidden API ${node.name}`);
      for (const value of Object.values(node)) {
        if (Array.isArray(value)) queue.push(...value.filter((item) => item?.type));
        else if (value?.type) queue.push(value);
      }
    }
  }
  if (file.name.endsWith('.css')) {
    const styles = source.replace(/@font-face\s*\{([^{}]+)\}/gi, (_, rule) => {
      const references = [...rule.matchAll(/url\(\s*(\/tablet\/fonts\/[\w-]+\.woff)\s*\)/gi)];
      assert.equal(references.length, 1, `${path}: use a local WOFF subset`);
      assert.equal([...rule.matchAll(/\burl\s*\(/gi)].length, 1);
      fonts.add(references[0][1].slice('/tablet/'.length));
      return '';
    });
    assert.doesNotMatch(styles, /@import\b|@font-face\b|\burl\s*\(|\bvar\s*\(|\bdisplay\s*:\s*(?:inline-)?grid|\bscroll-snap|\bbackdrop-filter/i);
  }
}

for (const name of ['index.html', 'compatibility.html', 'report-paste.html']) {
  const html = assets.get(name);
  assert.ok(html, `${name} must be present`);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.doesNotMatch(html, /_next\/|supabase|\son\w+\s*=|<iframe\b|<style\b|\sstyle\s*=/i);
  const scripts = [...html.matchAll(/<script\s+src="\/tablet\/([\w.-]+\.js)(?:\?v=[a-f0-9]{10})?"(?:\s+async)?\s*>\s*<\/script>/gi)];
  assert.equal(scripts.length, [...html.matchAll(/<script\b/gi)].length, `${name}: use only local classic scripts`);
  for (const [, asset] of scripts) assert.ok(assets.has(asset), `${name}: missing ${asset}`);
  const entry = new Set([name]);
  for (const [, target] of html.matchAll(/\s(?:src|href)\s*=\s*"([^"]+)"/gi)) {
    if (/^#[a-z]+$/.test(target)) continue;
    if (name === 'index.html' && target === '/manifest.webmanifest') continue;
    assert.match(target, /^\/tablet\/[\w.-]+(?:\?v=[a-f0-9]{10})?$/);
    const asset = target.slice('/tablet/'.length).split('?')[0];
    assert.ok(assets.has(asset), `${name}: missing ${target}`);
    if (/\.(js|css)$/.test(asset)) entry.add(asset);
  }
  const [raw, gzip] = [...entry].reduce(([raw, gzip], asset) =>
    [raw + sizes.get(asset)[0], gzip + sizes.get(asset)[1]], [0, 0]);
  assert.ok(raw <= 100_000, `${name}: loaded assets exceed 100 KB`);
  assert.ok(gzip <= 50_000, `${name}: loaded assets exceed the 50 KB gzip target`);
  console.log(`${name}: ${raw} B raw / ${gzip} B gzip estimate`);
}

console.log(`All tablet routes combined: ${uncompressed} B raw / ${compressed} B gzip estimate across ${assets.size} assets`);
if (fonts.size) {
  const bytes = [...fonts].reduce((total, font) => total + statSync(join(tablet, font)).size, 0);
  console.log(`Local WOFF fonts: ${bytes} B across ${fonts.size} assets`);
}
