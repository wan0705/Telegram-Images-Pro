import { authenticateUploadRequest } from "./utils/auth.js";
import { jsonResponse, handleCORS, withCORS } from "./utils/http.js";
import { createDefaultMetadata, putMetadata } from "./utils/metadata.js";
import { allocateShortId, isShortUrlsEnabled, putShortLink } from "./utils/shortlink.js";
import { telegramProvider } from "./storage/telegram.js";
import { r2Provider } from "./storage/r2.js";

const PROVIDERS = {
    [telegramProvider.key]: telegramProvider,
    [r2Provider.key]: r2Provider,
};

const DEFAULT_MAX_UPLOAD_MB = 50;
const REMOTE_FETCH_TIMEOUT_MS = 30000;

const MIME_EXTENSION = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/avif': 'avif',
    'image/apng': 'apng',
    'image/bmp': 'bmp',
    'image/x-icon': 'ico',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
    'audio/ogg': 'ogg',
    'audio/wav': 'wav',
    'application/pdf': 'pdf',
};

const EXTENSION_MIME = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
    avif: 'image/avif',
    apng: 'image/apng',
    bmp: 'image/bmp',
    ico: 'image/x-icon',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    ogg: 'audio/ogg',
    wav: 'audio/wav',
    pdf: 'application/pdf',
};

// Types that would execute in the deployment's origin if served inline.
const DANGEROUS_TYPES = new Set([
    'text/html',
    'application/xhtml+xml',
    'image/svg+xml',
    'application/javascript',
    'text/javascript',
    'application/x-javascript',
]);

export async function onRequestPost(context) {
    const { request, env } = context;

    // 处理 OPTIONS 预检
    const corsResponse = handleCORS(request);
    if (corsResponse) return corsResponse;

    try {
        const authResponse = authenticateUploadRequest(request, env);
        if (authResponse) {
            return withCORS(authResponse, request);
        }

        const maxBytes = maxUploadBytes(env);
        const payload = await readUploadPayload(request, maxBytes);

        // 不要在读取请求体之后调用 errorHandling / telemetryData：
        // 它们内部会走 sentryPlugin 的 context.next()，再次访问 request.body，
        // 在新版 workerd 上会抛 "This ReadableStream is currently locked to a reader"。
        // 上传入口的监控交由 /api 的中间件链处理即可。

        let providerName = String(
            payload.provider || env.STORAGE_PROVIDER || telegramProvider.key
        ).toLowerCase().trim();
        const explicitlySelected = Boolean(payload.provider);
        let provider = PROVIDERS[providerName];
        let warning = null;

        // 只有用户在页面上主动选了 R2、而部署没有绑定 R2 时才自动回退。
        // 如果 STORAGE_PROVIDER=r2 是部署配置，缺绑定应当直接报错，避免悄悄换存储。
        if (providerName === 'r2' && !env.img_r2 && explicitlySelected) {
            warning = 'R2 未配置，已自动回退到 Telegram';
            providerName = telegramProvider.key;
            provider = telegramProvider;
        }

        if (!provider) {
            throw new Error(`Unknown storage provider: ${providerName}`);
        }

        provider.validateConfig(env);

        const uploadFile = payload.file;
        const fileName = uploadFile.name || `image.${extensionFor('', uploadFile.type)}`;
        const fileExtension = extensionFor(fileName, uploadFile.type);

        // 短链分配只依赖 KV，可以和 Telegram/R2 上传并行，省掉一个串行往返。
        const shortIdPromise = (env.img_url && isShortUrlsEnabled(env))
            ? allocateShortId(env)
            : Promise.resolve(null);

        const [longId, shortId] = await Promise.all([
            provider.upload(env, uploadFile, { fileName, fileExtension }),
            shortIdPromise,
        ]);

        // 将文件信息保存到 KV 存储（元数据与短链映射并行写入）
        if (env.img_url) {
            const writes = [
                putMetadata(env, longId, createDefaultMetadata(longId, {
                    fileName,
                    fileSize: uploadFile.size,
                    provider: provider.key,
                    ...(shortId ? { shortId } : {}),
                })),
            ];
            if (shortId) {
                writes.push(putShortLink(env, shortId, longId));
            }
            await Promise.all(writes);
        }

        const response = [{ 'src': `/file/${shortId || longId}` }];
        if (warning) {
            response[0].warning = warning;
        }

        return withCORS(jsonResponse(response, {
            headers: { 'Cache-Control': 'no-store' },
        }), request);
    } catch (error) {
        const status = error.status || 500;
        if (status >= 500) {
            console.error('Upload error:', error);
        }
        return withCORS(jsonResponse({ error: error.message }, { status }), request);
    }
}

async function readUploadPayload(request, maxBytes) {
    const contentType = (request.headers.get('Content-Type') || '').toLowerCase();

    // 远程上传：JSON { url, provider }。旧版首页会这样调用，但后端此前只解析
    // multipart，导致远程上传必然失败；这里统一成同一条上传管线。
    if (contentType.includes('application/json')) {
        let body;
        try {
            body = await request.json();
        } catch {
            throw httpError('请求体不是合法的 JSON', 400);
        }

        const remoteUrl = String(body?.url || '').trim();
        if (!remoteUrl) {
            throw httpError('缺少图片 URL', 400);
        }

        const file = await downloadRemoteFile(remoteUrl, maxBytes);
        return { file, provider: body?.provider };
    }

    let formData;
    try {
        formData = await request.formData();
    } catch {
        throw httpError('无法解析上传数据，请使用 multipart/form-data 或 JSON', 400);
    }

    const file = formData.get('file');
    if (!file || typeof file === 'string') {
        throw new Error('No file uploaded');
    }

    if (file.size > maxBytes) {
        throw httpError(`文件超过 ${Math.round(maxBytes / 1024 / 1024)}MB 限制`, 413);
    }

    if (isExecutableUpload(file)) {
        throw httpError('出于安全考虑，不支持上传 HTML/JS 文件', 415);
    }

    return { file, provider: formData.get('provider') };
}

function isExecutableUpload(file) {
    const type = String(file.type || '').split(';')[0].trim().toLowerCase();
    if (DANGEROUS_TYPES.has(type) && type !== 'image/svg+xml') return true;
    const name = String(file.name || '').toLowerCase();
    return /\.(?:html?|xhtml|js|mjs)$/.test(name);
}

async function downloadRemoteFile(remoteUrl, maxBytes) {
    let parsed;
    try {
        parsed = new URL(remoteUrl);
    } catch {
        throw httpError('图片 URL 格式不正确', 400);
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw httpError('仅支持 http/https 图片地址', 400);
    }

    if (isPrivateHost(parsed.hostname)) {
        throw httpError('不允许抓取内网或本地地址', 400);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REMOTE_FETCH_TIMEOUT_MS);

    let response;
    try {
        response = await fetch(parsed.toString(), {
            method: 'GET',
            redirect: 'follow',
            signal: controller.signal,
            headers: { 'User-Agent': 'Telegraph-Image/1.0 (+remote-upload)' },
        });
    } catch (error) {
        clearTimeout(timer);
        throw httpError(error.name === 'AbortError' ? '远程图片下载超时' : '远程图片下载失败', 400);
    }
    clearTimeout(timer);

    if (!response.ok) {
        throw httpError(`远程图片下载失败 (${response.status})`, 400);
    }

    const declaredLength = parseInt(response.headers.get('Content-Length') || '0', 10);
    if (declaredLength > maxBytes) {
        throw httpError(`远程图片超过 ${Math.round(maxBytes / 1024 / 1024)}MB 限制`, 413);
    }

    const blob = await response.blob();
    if (blob.size === 0) {
        throw httpError('远程图片内容为空', 400);
    }
    if (blob.size > maxBytes) {
        throw httpError(`远程图片超过 ${Math.round(maxBytes / 1024 / 1024)}MB 限制`, 413);
    }

    let contentType = (response.headers.get('Content-Type') || blob.type || '').split(';')[0].trim().toLowerCase();
    if (!contentType) {
        contentType = mimeFromPathname(parsed.pathname);
    }
    if (!isSupportedContentType(contentType)) {
        throw httpError('远程地址不是受支持的图片、视频、音频或 PDF', 415);
    }

    const fileName = fileNameFromUrl(parsed, contentType);
    return new File([blob], fileName, { type: contentType || blob.type || 'application/octet-stream' });
}

function isSupportedContentType(contentType) {
    if (!contentType) return false;
    return contentType.startsWith('image/')
        || contentType.startsWith('video/')
        || contentType.startsWith('audio/')
        || contentType === 'application/pdf';
}

function mimeFromPathname(pathname) {
    const extension = String(pathname || '').split('.').pop().toLowerCase();
    return EXTENSION_MIME[extension] || '';
}

function isPrivateHost(hostname) {
    const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
    if (!host) return true;
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) return true;
    if (host === '::1' || host === '0.0.0.0') return true;
    if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return true;
    const match = host.match(/^172\.(\d{1,3})\./);
    if (match) {
        const second = Number(match[1]);
        if (second >= 16 && second <= 31) return true;
    }
    return false;
}

function fileNameFromUrl(url, contentType) {
    let base = '';
    try {
        base = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || '');
    } catch {
        base = '';
    }

    const safeBase = base.replace(/[^\w.\-]+/g, '_').slice(0, 80);
    if (safeBase && safeBase.includes('.')) return safeBase;
    if (safeBase) return `${safeBase}.${extensionFor('', contentType)}`;
    return `remote-${Date.now()}.${extensionFor('', contentType)}`;
}

function extensionFor(fileName, mimeType) {
    const name = String(fileName || '');
    const dot = name.lastIndexOf('.');
    if (dot > 0 && dot < name.length - 1) {
        const ext = name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '');
        if (ext && ext.length <= 10) return ext;
    }

    const mime = String(mimeType || '').split(';')[0].trim().toLowerCase();
    if (MIME_EXTENSION[mime]) return MIME_EXTENSION[mime];
    if (mime.startsWith('image/')) return mime.slice(6).replace(/[^a-z0-9]/g, '') || 'png';
    if (mime.startsWith('video/')) return mime.slice(6).replace(/[^a-z0-9]/g, '') || 'mp4';
    if (mime.startsWith('audio/')) return mime.slice(6).replace(/[^a-z0-9]/g, '') || 'mp3';
    if (mime === 'application/pdf') return 'pdf';
    return 'bin';
}

function maxUploadBytes(env) {
    const configured = Number(env.MAX_UPLOAD_MB);
    const megabytes = Number.isFinite(configured) && configured > 0
        ? Math.min(configured, 200)
        : DEFAULT_MAX_UPLOAD_MB;
    return megabytes * 1024 * 1024;
}

function httpError(message, status) {
    const error = new Error(message);
    error.status = status;
    return error;
}
