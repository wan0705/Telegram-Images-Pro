import { basicAuthentication } from "../utils/auth.js";
import { handleCORS, withCORS, textResponse } from "../utils/http.js";
import { readSessionToken, verifySessionToken } from "../utils/session.js";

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

    // 1) 浏览器会话 Cookie（/api/login 下发，默认 30 天）
    const token = readSessionToken(request);
    if (token && await verifySessionToken(token, env)) {
        return withCORS(noStore(textResponse('true', { status: 200 })), request);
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
