/**
 * 会话 Cookie 的统一实现。
 *
 * 之前的写法散落在 login / logout / check / middleware 四处，各写各的字符串，
 * 于是出现了两类问题：
 *   1. 有效期只有 1 天，关掉浏览器第二天就要重新登录；
 *   2. 拼接时没有统一处理 Secure / Expires / 清理逻辑，登出后偶尔残留。
 *
 * 这里把「生成、校验、下发、清除」收敛到一处。Cookie 是持久化的（默认 30 天），
 * 关闭浏览器后依然有效；token 本身仍是 user:pass:salt 的 SHA-256，
 * 与旧版本签发的 Cookie 兼容，升级不会把已登录的用户踢下线。
 */

export const SESSION_COOKIE_NAME = 'admin_token';

const DEFAULT_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 天
const MIN_MAX_AGE_SECONDS = 60 * 60; // 1 小时
const MAX_MAX_AGE_SECONDS = 60 * 60 * 24 * 365; // 1 年
const TOKEN_SALT = 'telegraph-image';

/**
 * 会话有效期，默认 30 天。可用 SESSION_MAX_AGE 覆盖（单位：秒）。
 * 允许范围 1 小时 ~ 1 年，非法值回落到默认值而不是直接报错。
 */
export function getSessionMaxAge(env) {
    const raw = Number(env?.SESSION_MAX_AGE);
    if (!Number.isFinite(raw)) return DEFAULT_MAX_AGE_SECONDS;
    const seconds = Math.floor(raw);
    if (seconds < MIN_MAX_AGE_SECONDS || seconds > MAX_MAX_AGE_SECONDS) {
        return DEFAULT_MAX_AGE_SECONDS;
    }
    return seconds;
}

/** user:pass:salt 的 SHA-256，登录时签发、每次请求时比对。 */
export async function createSessionToken(env) {
    const payload = new TextEncoder().encode(`${env.BASIC_USER}:${env.BASIC_PASS}:${TOKEN_SALT}`);
    const digest = await crypto.subtle.digest('SHA-256', payload);
    return Array.from(new Uint8Array(digest))
        .map(byte => byte.toString(16).padStart(2, '0'))
        .join('');
}

/** 从 Cookie 头里取会话 token，没有则返回 null。 */
export function readSessionToken(request) {
    const cookie = request.headers.get('Cookie') || '';
    const match = cookie.match(/(?:^|;\s*)admin_token=([^;]+)/);
    return match ? match[1] : null;
}

/** 校验请求携带的会话 token 是否有效。 */
export async function verifySessionToken(token, env) {
    if (!token || !env?.BASIC_USER || !env?.BASIC_PASS) return false;
    const expected = await createSessionToken(env);
    return constantTimeEqual(token, expected);
}

/**
 * 下发会话 Cookie。
 * 同时写 Max-Age 与 Expires：前者是首选，后者兼容不接受 Max-Age 的老客户端。
 * Secure 只在 HTTPS 下添加，否则本地 http://localhost 调试时浏览器会丢弃 Cookie。
 */
export function buildSessionCookie(token, { request, maxAge = DEFAULT_MAX_AGE_SECONDS } = {}) {
    const expires = new Date(Date.now() + maxAge * 1000).toUTCString();
    return cookieParts([
        `${SESSION_COOKIE_NAME}=${token}`,
        `Expires=${expires}`,
        `Max-Age=${maxAge}`,
    ], request).join('; ');
}

/** 清除会话 Cookie（登出）。Expires 设为过去时间，兼容不支持 Max-Age 的客户端。 */
export function clearSessionCookie(request) {
    return cookieParts([
        `${SESSION_COOKIE_NAME}=`,
        'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
        'Max-Age=0',
    ], request).join('; ');
}

function cookieParts(parts, request) {
    const list = [...parts, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
    if (isSecureRequest(request)) list.push('Secure');
    return list;
}

function isSecureRequest(request) {
    try {
        return new URL(request.url).protocol === 'https:';
    } catch {
        return false;
    }
}

function constantTimeEqual(left, right) {
    if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) {
        return false;
    }
    let diff = 0;
    for (let i = 0; i < left.length; i++) {
        diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
    }
    return diff === 0;
}
