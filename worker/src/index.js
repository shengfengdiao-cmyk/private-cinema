/**
 * Private Cinema Media Gate — Cloudflare Worker
 *
 * Self-contained ES Module (zero external dependencies) that fronts a private
 * Cloudflare R2 bucket (`MEDIA_BUCKET`) behind a password-issued HMAC-SHA256
 * bearer/query token with full HTTP Range (206 Partial Content) video support.
 *
 * Required bindings & secrets:
 * - R2 bucket binding: `MEDIA_BUCKET` -> `private-cinema-media`
 * - Secret: `VAULT_PASSWORD` (configured as a Cloudflare Worker secret)
 * - Secret: `TOKEN_SECRET` (random 64-hex secret)
 */

const TOKEN_TTL_SECONDS = 24 * 60 * 60; // 24 hours
const encoder = new TextEncoder();

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Range',
  'Access-Control-Expose-Headers':
    'Content-Length, Content-Range, Accept-Ranges, ETag',
  'Access-Control-Max-Age': '86400',
};

const EXT_CONTENT_TYPES = {
  json: 'application/json; charset=utf-8',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/mp4',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  png: 'image/png',
  gif: 'image/gif',
};

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function bytesToHex(buffer) {
  const bytes = new Uint8Array(buffer);
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

async function constantTimeEqual(a, b) {
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(String(a))),
    crypto.subtle.digest('SHA-256', encoder.encode(String(b))),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i += 1) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

async function signPayload(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return bytesToHex(sig);
}

async function issueToken(secret) {
  const expSec = Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS;
  const sigHex = await signPayload(secret, String(expSec));
  return {
    token: `${expSec}.${sigHex}`,
    expiresAt: expSec * 1000,
  };
}

async function verifyToken(secret, rawToken) {
  if (!rawToken || typeof rawToken !== 'string') return false;
  const dotIdx = rawToken.indexOf('.');
  if (dotIdx <= 0) return false;
  const expStr = rawToken.slice(0, dotIdx);
  const sigHex = rawToken.slice(dotIdx + 1);
  if (!/^\d+$/.test(expStr) || !/^[0-9a-f]{64}$/i.test(sigHex)) {
    return false;
  }
  const expSec = Number(expStr);
  if (!Number.isSafeInteger(expSec) || expSec <= Math.floor(Date.now() / 1000)) {
    return false;
  }
  const expectedSig = await signPayload(secret, expStr);
  return constantTimeEqual(sigHex.toLowerCase(), expectedSig);
}

function extractToken(request, url) {
  const queryToken = url.searchParams.get('token');
  if (queryToken) return queryToken.trim();
  const auth = request.headers.get('Authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function parseSafeMediaKey(pathname) {
  if (!pathname.startsWith('/media/')) return null;
  const raw = pathname.slice('/media/'.length);
  if (!raw) return null;
  let decoded;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (!decoded || decoded.startsWith('/') || decoded.includes('\\') || decoded.includes('\0')) {
    return null;
  }
  const segments = decoded.split('/');
  if (segments.some((seg) => seg === '' || seg === '.' || seg === '..')) {
    return null;
  }
  return decoded;
}

function inferContentType(key, obj) {
  const metaType = obj?.httpMetadata?.contentType;
  if (metaType) return metaType;
  const dot = key.lastIndexOf('.');
  if (dot !== -1) {
    const ext = key.slice(dot + 1).toLowerCase();
    if (EXT_CONTENT_TYPES[ext]) return EXT_CONTENT_TYPES[ext];
  }
  return 'application/octet-stream';
}

function resolveRangeBounds(r2Range, totalSize) {
  if (!r2Range || totalSize <= 0) return null;
  if (typeof r2Range.suffix === 'number') {
    const len = Math.min(r2Range.suffix, totalSize);
    if (len <= 0) return null;
    const start = totalSize - len;
    const end = totalSize - 1;
    return { start, end, length: len };
  }
  if (typeof r2Range.offset === 'number') {
    const start = r2Range.offset;
    if (start < 0 || start >= totalSize) return null;
    const maxLen = totalSize - start;
    const len =
      typeof r2Range.length === 'number'
        ? Math.min(r2Range.length, maxLen)
        : maxLen;
    if (len <= 0) return null;
    return { start, end: start + len - 1, length: len };
  }
  return null;
}

function buildMediaHeaders(key, obj, contentLength, extra = {}) {
  const headers = new Headers(CORS_HEADERS);
  headers.set('Content-Type', inferContentType(key, obj));
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Content-Length', String(contentLength));
  if (obj.httpEtag) {
    headers.set('ETag', obj.httpEtag);
  }
  headers.set(
    'Cache-Control',
    key === 'manifest.json' ? 'no-store' : 'private, max-age=86400',
  );
  for (const [k, v] of Object.entries(extra)) {
    headers.set(k, v);
  }
  return headers;
}

export default {
  async fetch(request, env) {
    const method = request.method.toUpperCase();

    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === '/health' && (method === 'GET' || method === 'HEAD')) {
      return method === 'HEAD'
        ? new Response(null, { status: 200, headers: CORS_HEADERS })
        : jsonResponse({ ok: true }, 200);
    }

    if (pathname === '/api/auth' && method === 'POST') {
      if (!env.VAULT_PASSWORD || !env.TOKEN_SECRET) {
        return jsonResponse({ error: 'Worker secrets not configured' }, 500);
      }
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400);
      }
      const password =
        body && typeof body.password === 'string' ? body.password : '';
      const matched = await constantTimeEqual(password, env.VAULT_PASSWORD);
      if (!matched) {
        return jsonResponse({ error: 'Invalid password' }, 401);
      }
      const { token, expiresAt } = await issueToken(env.TOKEN_SECRET);
      return jsonResponse({ ok: true, token, expiresAt }, 200);
    }

    if (pathname.startsWith('/media/') && (method === 'GET' || method === 'HEAD')) {
      if (!env.TOKEN_SECRET || !env.MEDIA_BUCKET) {
        return jsonResponse({ error: 'Worker bindings not configured' }, 500);
      }

      const token = extractToken(request, url);
      const valid = await verifyToken(env.TOKEN_SECRET, token);
      if (!valid) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }

      const key = parseSafeMediaKey(pathname);
      if (!key) {
        return jsonResponse({ error: 'Invalid media key' }, 400);
      }

      if (method === 'HEAD') {
        const headObj = await env.MEDIA_BUCKET.head(key);
        if (!headObj) {
          return jsonResponse({ error: 'Not found' }, 404);
        }
        const headers = buildMediaHeaders(key, headObj, headObj.size);
        return new Response(null, { status: 200, headers });
      }

      const rangeHeader = request.headers.get('Range');
      const obj = await env.MEDIA_BUCKET.get(
        key,
        rangeHeader ? { range: request.headers } : undefined,
      );
      if (!obj) {
        return jsonResponse({ error: 'Not found' }, 404);
      }

      if (rangeHeader && obj.range) {
        const bounds = resolveRangeBounds(obj.range, obj.size);
        if (!bounds) {
          return new Response(null, {
            status: 416,
            headers: {
              ...CORS_HEADERS,
              'Content-Range': `bytes */${obj.size}`,
            },
          });
        }
        const headers = buildMediaHeaders(key, obj, bounds.length, {
          'Content-Range': `bytes ${bounds.start}-${bounds.end}/${obj.size}`,
        });
        return new Response(obj.body, { status: 206, headers });
      }

      const headers = buildMediaHeaders(key, obj, obj.size);
      return new Response(obj.body, { status: 200, headers });
    }

    return jsonResponse({ error: 'Not found' }, 404);
  },
};
