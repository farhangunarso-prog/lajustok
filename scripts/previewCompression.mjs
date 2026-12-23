import { readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * Middleware kompresi Brotli/Gzip ringan untuk `vite preview` menggunakan `node:zlib`
 * tanpa dependensi pihak ketiga tambahan.
 */
export function previewCompressionPlugin() {
  const distDir = resolve(process.cwd(), 'dist');
  const cache = new Map();

  return {
    name: 'lajustok-preview-compression',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url || (req.method !== 'GET' && req.method !== 'HEAD')) {
          next();
          return;
        }
        const urlPath = req.url.split('?')[0] ?? '/';
        const relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
        const ext = extname(relPath);
        const contentType = MIME_TYPES[ext];
        if (!contentType) {
          next();
          return;
        }

        const filePath = resolve(distDir, relPath);
        if (!filePath.startsWith(distDir)) {
          next();
          return;
        }

        let entry = cache.get(filePath);
        if (!entry) {
          try {
            if (!statSync(filePath).isFile()) {
              next();
              return;
            }
            const raw = readFileSync(filePath);
            entry = {
              raw,
              br: brotliCompressSync(raw, {
                params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 6 },
              }),
              gzip: gzipSync(raw, { level: 6 }),
            };
            cache.set(filePath, entry);
          } catch {
            next();
            return;
          }
        }

        const acceptEncoding = String(req.headers['accept-encoding'] ?? '');
        const isHashedAsset = relPath.startsWith(join('assets', ''));
        res.setHeader('Content-Type', contentType);
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader(
          'Cache-Control',
          isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
        );

        let payload = entry.raw;
        if (acceptEncoding.includes('br')) {
          res.setHeader('Content-Encoding', 'br');
          payload = entry.br;
        } else if (acceptEncoding.includes('gzip')) {
          res.setHeader('Content-Encoding', 'gzip');
          payload = entry.gzip;
        }

        res.setHeader('Content-Length', payload.byteLength);
        if (req.method === 'HEAD') {
          res.end();
        } else {
          res.end(payload);
        }
      });
    },
  };
}
