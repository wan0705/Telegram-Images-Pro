import { jsonResponse, handleCORS, withCORS } from "../utils/http.js";
import { clearSessionCookie } from "../utils/session.js";

export async function onRequest(context) {
    const { request } = context;
    // 处理 OPTIONS 预检请求
    const corsResponse = handleCORS(request);
    if (corsResponse) return corsResponse;
    return withCORS(jsonResponse({ success: true }, {
        status: 200,
        headers: { 'Set-Cookie': clearSessionCookie(request) }
    }), request);
}
