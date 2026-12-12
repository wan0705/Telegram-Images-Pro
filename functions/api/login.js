import { jsonResponse, handleCORS, withCORS } from "../utils/http.js";
import { buildSessionCookie, createSessionToken, getSessionMaxAge } from "../utils/session.js";

export async function onRequest(context) {
    const { request, env } = context;

    // 处理 OPTIONS 预检请求
    const corsResponse = handleCORS(request);
    if (corsResponse) return corsResponse;

    if (request.method !== 'POST') {
        return withCORS(new Response('Method Not Allowed', { status: 405 }), request);
    }
    try {
        const body = await request.json();
        const { username, password } = body || {};
        if (!username || !password) {
            return withCORS(jsonResponse({ error: '请输入用户名和密码' }, { status: 400 }), request);
        }
        if (username !== env.BASIC_USER || password !== env.BASIC_PASS) {
            return withCORS(jsonResponse({ error: '用户名或密码错误' }, { status: 401 }), request);
        }

        // 持久化会话：默认 30 天，关闭浏览器后仍然有效。
        const maxAge = getSessionMaxAge(env);
        const token = await createSessionToken(env);
        const cookie = buildSessionCookie(token, { request, maxAge });

        return withCORS(jsonResponse({ success: true, expiresIn: maxAge }, {
            status: 200,
            headers: { 'Set-Cookie': cookie }
        }), request);
    } catch (err) {
        return withCORS(jsonResponse({ error: '请求格式错误' }, { status: 400 }), request);
    }
}
