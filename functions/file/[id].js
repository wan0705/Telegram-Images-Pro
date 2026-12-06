import {
    LABEL,
    createDefaultMetadata,
    getMetadata,
    isBlocked,
    isWhitelisted,
    normalizeMetadata,
    putMetadata,
} from "../utils/metadata.js";
import { isShortUrlsEnabled, looksLikeShortId, resolveShortId } from "../utils/shortlink.js";
import { getServingProvider } from "../storage/index.js";
import { getModerationProvider } from "../moderation/index.js";
import { handleCORS, withCORS } from "../utils/http.js";

const ONE_YEAR = 31536000;
const IMMUTABLE_CACHE = `public, max-age=${ONE_YEAR}, immutable`;
const ADMIN_CACHE = 'private, max-age=0, must-revalidate';

export async function onRequest(context) {
    const {
        request,
        env,
        params,
    } = context;

    // 处理 OPTIONS 预检请求
    const corsResponse = handleCORS(request);
    if (corsResponse) return corsResponse;

    const url = new URL(request.url);

    // Anti-hotlinking: reject disallowed referers before spending upstream bandwidth
    if (!isRefererAllowed(env, request, url)) {
        return withCORS(new Response('Hotlinking is not allowed on this deployment.', {
            status: 403,
            headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        }), request);
    }

    const fileId = await resolveRequestedId(env, params.id);

    // Admin previews must bypass moderation and must not touch KV (the dashboard
    // can show blocked files on purpose). Handled first so it stays cheap.
    const isAdmin = request.headers.get('Referer')?.includes(`${url.origin}/admin`);
    if (isAdmin) {
        const upstream = await getServingProvider(fileId).fetchFile(env, request, url, fileId);
        if (!upstream.ok) return withCORS(upstream, request);
        return toFileResponse(upstream, fileId, request, { cacheControl: ADMIN_CACHE });
    }

    let metadata = null;
    let existingMetadata = false;

    if (env.img_url) {
        const stored = await getMetadata(env, fileId);
        if (stored) {
            metadata = normalizeMetadata(stored, fileId);
            existingMetadata = true;
        }
    }

    // A block/whitelist decision changes the response, so it must be checked
    // before the CDN cache is consulted.
    if (metadata && isBlocked(metadata)) {
        return blockedResponse(env, request, url);
    }
    if (env.WhiteList_Mode === "true" && !(metadata && isWhitelisted(metadata))) {
        return withCORS(Response.redirect(`${url.origin}/whitelist-on.html`, 302), request);
    }

    const skipModeration = Boolean(metadata && isWhitelisted(metadata));
    const cache = getCache();
    const cacheKey = buildCacheKey(url, fileId);
    const cacheable = request.method === 'GET' && Boolean(cache);

    // Serve an edge-cached copy when available. Metadata checks above still run,
    // so a file that was blocked after being cached stops being served.
    if (cacheable) {
        const hit = await cache.match(cacheKey).catch(() => null);
        if (hit) {
            return conditionalResponse(hit, request);
        }
    }

    const provider = getServingProvider(fileId);
    let response = await provider.fetchFile(env, request, url, fileId);

    if (!response.ok) return withCORS(response, request);

    let labelChanged = false;

    if (env.img_url) {
        if (!metadata) {
            metadata = createDefaultMetadata(fileId);
        }

        if (!skipModeration) {
            const verdict = await moderateFile(env, url, fileId, metadata, response);
            labelChanged = verdict.labelChanged;

            if (verdict.blocked) {
                await putMetadata(env, fileId, metadata);
                return blockedResponse(env, request, url);
            }
        }

        // Writing metadata on every view is the old behaviour; only persist when
        // there is something new (first view or a fresh moderation verdict).
        if (!existingMetadata || labelChanged) {
            await putMetadata(env, fileId, metadata);
        }
    }

    const fileResponse = toFileResponse(response, metadata?.fileName || fileId, request, {
        cacheControl: IMMUTABLE_CACHE,
    });

    if (cacheable && response.status === 200 && !request.headers.has('Range')) {
        const cacheWrite = cache.put(cacheKey, fileResponse.clone()).catch(error => {
            console.warn('File cache write failed:', error.message);
        });
        if (typeof context.waitUntil === 'function') {
            context.waitUntil(cacheWrite);
        } else {
            await cacheWrite;
        }
    }

    return conditionalResponse(fileResponse, request);
}

// Short ids are resolved before the file URL is built, so short links work for
// Telegraph-stored files as well as Bot API files.
async function resolveRequestedId(env, requestedId) {
    if (!env.img_url || !isShortUrlsEnabled(env) || requestedId.includes('.') || !looksLikeShortId(requestedId)) {
        return requestedId;
    }

    const target = await resolveShortId(env, requestedId);
    return target || requestedId;
}

// ALLOWED_REFERERS is a comma-separated hostname allowlist ("example.com,*.example.org").
// Empty referers (direct visits, curl, native apps) always pass, as does the
// deployment's own origin; the feature is opt-in and off when the var is unset.
function isRefererAllowed(env, request, url) {
    const allowlist = String(env.ALLOWED_REFERERS || '')
        .split(',')
        .map(entry => entry.trim())
        .filter(Boolean);

    if (allowlist.length === 0) {
        return true;
    }

    const referer = request.headers.get('Referer');
    if (!referer) {
        return true;
    }

    let refererHost;
    try {
        refererHost = new URL(referer).hostname.toLowerCase();
    } catch {
        return false;
    }

    if (refererHost === url.hostname.toLowerCase()) {
        return true;
    }

    return allowlist.some(pattern => matchesHost(pattern.toLowerCase(), refererHost));
}

function matchesHost(pattern, host) {
    if (pattern.startsWith('*.')) {
        const base = pattern.slice(2);
        return host === base || host.endsWith('.' + base);
    }

    return host === pattern;
}

async function moderateFile(env, url, fileId, metadata, response) {
    // A stored verdict is final — re-moderating every view would burn provider
    // quota (and for Workers AI, neuron allocation) for no new information.
    if (metadata.Label && metadata.Label !== LABEL.NONE) {
        return { blocked: isBlocked(metadata), labelChanged: false };
    }

    let labelChanged = false;

    try {
        const provider = getModerationProvider(env);
        const label = await provider.moderate(env, {
            fileId,
            search: url.search,
            response,
        });

        if (label) {
            metadata.Label = label;
            labelChanged = true;
        }
    } catch (error) {
        console.error("Error during content moderation: " + error.message);
    }

    return { blocked: isBlocked(metadata), labelChanged };
}

function blockedResponse(env, request, url) {
    const referer = request.headers.get('Referer');
    const redirectUrl = referer
        ? "https://static-res.pages.dev/teleimage/img-block-compressed.png"
        : `${url.origin}/block-img.html`;
    return withCORS(Response.redirect(redirectUrl, 302), request);
}

function getCache() {
    try {
        if (typeof caches !== 'undefined' && caches.default) {
            return caches.default;
        }
    } catch {
        // Cache API is unavailable (local unit tests, some runtimes).
    }
    return null;
}

function buildCacheKey(url, fileId) {
    // Key by long id so the short and long URLs share one cached object, while
    // keeping query parameters that upstream files may depend on.
    return new Request(`${url.origin}/file/${encodeURIComponent(fileId)}${url.search}`, { method: 'GET' });
}

function conditionalResponse(response, request) {
    const etag = response.headers.get('ETag');
    if (etag && request.headers.get('If-None-Match') === etag) {
        return new Response(null, { status: 304, headers: response.headers });
    }

    const body = request.method === 'HEAD' ? null : response.body;
    return new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
    });
}

function extensionFromContentType(contentType) {
    const map = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/gif': 'gif',
        'image/webp': 'webp',
        'image/avif': 'avif',
        'image/apng': 'apng',
        'image/bmp': 'bmp',
        'image/x-icon': 'ico',
        'image/svg+xml': 'svg',
        'video/mp4': 'mp4',
        'video/x-m4v': 'm4v',
        'video/quicktime': 'mov',
        'video/webm': 'webm',
        'video/ogg': 'ogv',
        'audio/mpeg': 'mp3',
        'audio/mp4': 'm4a',
        'audio/ogg': 'ogg',
        'audio/wav': 'wav',
        'audio/flac': 'flac',
        'audio/aac': 'aac',
        'application/pdf': 'pdf',
    };
    return map[contentType] || null;
}

function toFileResponse(response, filename, request, { cacheControl }) {
    const upstreamType = response.headers.get('Content-Type') || '';
    const correctedType = isUsableContentType(upstreamType) ? null : contentTypeFromFilename(filename);
    const effectiveType = correctedType || upstreamType;

    // 如果 filename 没有扩展名，尝试从 Content-Type 推断一个临时扩展名用于判断
    let checkFilename = filename;
    if (!filename.includes('.') && effectiveType) {
        const ext = extensionFromContentType(effectiveType);
        if (ext) {
            checkFilename = filename + '.' + ext;
        }
    }

    let inline = isPreviewableContent(effectiveType) || isPreviewableFilename(checkFilename);

    // 如果还是无法判断（没有扩展名、没有 Content-Type），默认允许预览
    if (!inline && !filename.includes('.') && !effectiveType) {
        inline = true;
    }

    const executable = isExecutableContent(effectiveType);

    // 始终创建新 headers，删除上游可能存在的 attachment
    const headers = new Headers(response.headers);

    if (correctedType) {
        headers.set('Content-Type', correctedType);
    }

    if (executable) {
        // Never let user uploads execute script on this origin (HTML/SVG/JS).
        headers.set('Content-Type', 'application/octet-stream');
        headers.set('Content-Disposition', `attachment; filename="${escapeFilename(filename)}"`);
    } else if (inline) {
        headers.set('Content-Disposition', `inline; filename="${escapeFilename(filename)}"`);
    } else {
        const upstreamDisp = response.headers.get('Content-Disposition') || '';
        if (!upstreamDisp.toLowerCase().includes('attachment')) {
            headers.delete('Content-Disposition');
        }
    }

    // Immutable files: the id never changes, so let browsers and Cloudflare's
    // edge keep them for a year instead of revalidating and hitting Telegram.
    headers.set('Cache-Control', cacheControl);
    headers.set('CDN-Cache-Control', cacheControl);
    headers.set('Cloudflare-CDN-Cache-Control', cacheControl);

    if (!headers.has('ETag')) {
        const length = headers.get('Content-Length');
        headers.set('ETag', `"${hashString(filename)}${length ? '-' + length : ''}"`);
    }

    // Public images are embedded across origins, so a wildcard ACAO is both
    // correct and cacheable (echoed origins would fragment the cache).
    headers.set('Access-Control-Allow-Origin', '*');
    headers.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type, Range, If-None-Match');
    headers.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Content-Type, ETag');
    headers.set('Access-Control-Max-Age', '86400');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
    headers.set('Timing-Allow-Origin', '*');

    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
    });
}

function hashString(value) {
    let hash = 2166136261;
    const text = String(value);
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16);
}

function isUsableContentType(contentType) {
    return contentType !== '' && !contentType.startsWith('application/octet-stream');
}

function isExecutableContent(contentType) {
    return contentType === 'text/html'
        || contentType === 'application/xhtml+xml'
        || contentType === 'image/svg+xml'
        || contentType === 'application/javascript'
        || contentType === 'text/javascript'
        || contentType === 'application/x-javascript';
}

// svg is deliberately absent: serving user uploads as image/svg+xml would allow
// stored XSS on the deployment's own origin.
const CONTENT_TYPES_BY_EXTENSION = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    avif: 'image/avif',
    apng: 'image/apng',
    bmp: 'image/bmp',
    ico: 'image/x-icon',
    mp4: 'video/mp4',
    m4v: 'video/x-m4v',
    mov: 'video/quicktime',
    webm: 'video/webm',
    ogv: 'video/ogg',
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    ogg: 'audio/ogg',
    oga: 'audio/ogg',
    wav: 'audio/wav',
    flac: 'audio/flac',
    aac: 'audio/aac',
    pdf: 'application/pdf',
};

function contentTypeFromFilename(filename) {
    const extension = String(filename).split('.').pop().toLowerCase();
    return CONTENT_TYPES_BY_EXTENSION[extension] || null;
}

function isPreviewableContent(contentType) {
    return contentType.startsWith('image/')
        || contentType.startsWith('video/')
        || contentType.startsWith('audio/')
        || contentType.startsWith('application/pdf');
}

function isPreviewableFilename(filename) {
    return /\.(?:avif|bmp|gif|ico|jpe?g|png|svg|webp|apng|mp4|m4v|mov|webm|ogv|mp3|m4a|ogg|oga|wav|flac|aac|pdf)$/i.test(String(filename));
}

function escapeFilename(filename) {
    return String(filename).replace(/["\\]/g, '_');
}
