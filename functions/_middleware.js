import { basicAuthentication } from './utils/auth.js';
import { isEmptyBinding } from './utils/http.js';

// Pages that must never render before the session is known. The upload page and
// every admin entry point are gated here, at the edge, so an unauthenticated
// visitor gets a redirect instead of a fully painted page that is then swapped
// for a login screen (the classic "flash of protected content").
const PROTECTED_PAGES = new Set([
    '/',
    '/index.html',
    '/index-md.html',
    '/index-nuxt.html',
    '/admin',
    '/admin.html',
    '/admin-imgtc.html',
    '/admin-waterfall.html',
]);

// Pages strips the .html suffix, so the browser actually requests /login.
// Both forms are matched, but links always use the clean one to avoid an extra
// 308 hop before the session check runs.
const LOGIN_PAGES = new Set(['/login', '/login.html']);
const LOGIN_PAGE = '/login';

export async function onRequest(context) {
    const { request, env, next } = context;
    const url = new URL(request.url);
    const path = normalizePath(url.pathname);

    if (!isDocumentRequest(request)) return next();

    // No credentials configured: keep the deployment public (Cloudflare Access
    // and other upstream auth layers own the gate in that setup).
    if (isEmptyBinding(env.BASIC_USER) || isEmptyBinding(env.BASIC_PASS)) {
        return next();
    }

    const isLoginPage = LOGIN_PAGES.has(path);

    if (!PROTECTED_PAGES.has(path) && !isLoginPage) {
        return next();
    }

    const authenticated = await hasValidSession(request, env);

    // Already signed in: never show the login form again.
    if (isLoginPage) {
        if (authenticated) {
            return redirect(safeNext(url.searchParams.get('next')));
        }
        return noStore(await next());
    }

    if (!authenticated) {
        // Relative Location on purpose: Pages may sit behind a proxy or tunnel
        // that terminates TLS, so url.origin can still be http even though the
        // visitor is on https. A relative hop always keeps the same scheme.
        const nextPath = path === '/' ? '/' : path + url.search;
        return new Response(null, {
            status: 302,
            headers: {
                Location: `${LOGIN_PAGE}?next=${encodeURIComponent(nextPath)}`,
                'Cache-Control': 'no-store, no-cache, must-revalidate',
                Vary: 'Cookie, Authorization',
            },
        });
    }

    // Authenticated HTML must not be replayable from the back/forward cache
    // after a logout.
    return noStore(await next());
}

function normalizePath(pathname) {
    if (!pathname || pathname === '/') return '/';
    // Cloudflare Pages serves /admin and /admin.html from the same file.
    if (pathname.length > 1 && pathname.endsWith('/')) {
        return pathname.slice(0, -1);
    }
    return pathname;
}

function isDocumentRequest(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return false;
    const mode = request.headers.get('Sec-Fetch-Mode');
    if (mode && mode !== 'navigate') return false;
    return true;
}

async function hasValidSession(request, env) {
    // Browser session cookie issued by /api/login.
    const cookie = request.headers.get('Cookie') || '';
    const match = cookie.match(/(?:^|;\s*)admin_token=([^;]+)/);
    if (match) {
        const expected = await sha256(`${env.BASIC_USER}:${env.BASIC_PASS}:telegraph-image`);
        if (constantTimeEqual(match[1], expected)) return true;
    }

    // HTTP Basic Auth stays supported for API clients and existing browser
    // prompts. It is checked only when a header is present to avoid extra work.
    if (request.headers.has('Authorization')) {
        const credentials = basicAuthentication(request);
        if (!(credentials instanceof Response)) {
            return credentials.user === env.BASIC_USER && credentials.pass === env.BASIC_PASS;
        }
    }

    return false;
}

async function sha256(message) {
    const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(message));
    return Array.from(new Uint8Array(buffer))
        .map(byte => byte.toString(16).padStart(2, '0'))
        .join('');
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

function safeNext(value) {
    if (!value) return '/';
    // Only same-origin absolute paths; reject protocol-relative and /login loops.
    if (!value.startsWith('/') || value.startsWith('//')) return '/';
    if (value.startsWith(LOGIN_PAGE)) return '/';
    if (value.startsWith('/api/')) return '/';
    return value;
}

function redirect(location) {
    return new Response(null, {
        status: 302,
        headers: {
            Location: location,
            'Cache-Control': 'no-store, no-cache, must-revalidate',
            Vary: 'Cookie, Authorization',
        },
    });
}

async function noStore(response) {
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    headers.set('Pragma', 'no-cache');
    headers.append('Vary', 'Cookie, Authorization');
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
    });
}
