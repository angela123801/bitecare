/*
 * Static file server that also applies public/_headers.
 *
 * `vite preview` and `python -m http.server` serve no security or cache
 * headers, so a Lighthouse run against them reports cache and header audits as
 * failures that would not occur on Cloudflare Pages. This server reads the
 * same _headers file that ships to production and applies the matching rules,
 * so the audit measures the real deployment behaviour.
 *
 * Usage: node scripts/serve-with-headers.mjs [port] [dir]
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const port = Number(process.argv[2] ?? 4173);
const root = process.argv[3] ?? 'dist';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

/** Parses the Netlify/Cloudflare `_headers` format into { pattern, headers }. */
async function loadRules() {
  let text = '';
  try {
    text = await readFile(join(root, '_headers'), 'utf8');
  } catch {
    return [];
  }
  const rules = [];
  let current = null;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (/^\s/.test(line)) {
      const idx = line.indexOf(':');
      if (current && idx > -1) {
        current.headers.push([line.slice(0, idx).trim(), line.slice(idx + 1).trim()]);
      }
    } else {
      current = { pattern: line.trim(), headers: [] };
      rules.push(current);
    }
  }
  return rules;
}

/** Cloudflare glob: `*` matches within a path segment, trailing `*` is a prefix. */
function matches(pattern, pathname) {
  if (pattern === '/*') return true;
  if (pattern.endsWith('/*')) return pathname.startsWith(pattern.slice(0, -1));
  if (pattern.startsWith('/*')) return pathname.endsWith(pattern.slice(1));
  return pattern === pathname;
}

const rules = await loadRules();

createServer(async (req, res) => {
  let pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  if (pathname.endsWith('/')) pathname += 'index.html';

  const headers = {};
  for (const rule of rules) {
    if (matches(rule.pattern, pathname)) {
      for (const [k, v] of rule.headers) headers[k] = v;
    }
  }

  const filePath = join(root, normalize(pathname).replace(/^(\.\.[/\\])+/, ''));
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error('not a file');
    const body = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(filePath)] ?? 'application/octet-stream',
      'Content-Length': body.length,
      ...headers,
    });
    res.end(body);
  } catch {
    // SPA fallback, matching Cloudflare Pages behaviour for unknown paths.
    const body = await readFile(join(root, 'index.html'));
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': body.length,
      ...headers,
    });
    res.end(body);
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`serving ${root} with _headers on http://127.0.0.1:${port}`);
});
