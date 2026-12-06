import { basicAuthentication } from "../utils/auth.js";
import { handleCORS, withCORS, textResponse } from "../utils/http.js";

async function sha256(message) {
    const msgBuffer = new TextEncoder().encode(message);
    const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
    return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function noStore(response) {
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    headers.set('Pragma', 'no-cache');
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
    });
}

export async function onRequest(context) {
    const { env, request } = context;

    // 处理 OPTIONS 预检请求
    const corsResponse = handleCORS(request);
    if (corsResponse) return corsResponse;

    if (typeof env.BASIC_USER === "undefined" || env.BASIC_USER == null || env.BASIC_USER === "") {
        return withCORS(noStore(textResponse('Not using basic auth.', { status: 200 })), request);
    }

    // 1) 浏览器会话 Cookie（/api/login 下发）
    const cookie = request.headers.get('Cookie') || '';
    const match = cookie.match(/(?:^|;\s*)admin_token=([^;]+)/);
    if (match) {
        const expected = await sha256(env.BASIC_USER + ':' + env.BASIC_PASS + ':telegraph-image');
        if (match[1] === expected) {
            return withCORS(noStore(textResponse('true', { status: 200 })), request);
        }
    }

    // 2) HTTP Basic Auth（API 客户端 / 浏览器原生弹窗）
    if (request.headers.has('Authorization')) {
        const credentials = basicAuthentication(request);
        if (!(credentials instanceof Response)
            && credentials.user === env.BASIC_USER
            && credentials.pass === env.BASIC_PASS) {
            return withCORS(noStore(textResponse('true', { status: 200 })), request);
        }
    }

    return withCORS(noStore(textResponse('false', { status: 200 })), request);
}
