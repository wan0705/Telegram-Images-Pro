import {
    basicAuthentication,
    basicAuthChallengeResponse,
    dashboardDisabledResponse,
    unauthorizedResponse,
} from "../../utils/auth.js";
import { isEmptyBinding } from "../../utils/http.js";
import { readSessionToken, verifySessionToken } from "../../utils/session.js";

async function errorHandling(context) {
    try {
        return await context.next();
    } catch (err) {
        return new Response(`${err.message}\n${err.stack}`, { status: 500 });
    }
}

async function authentication(context) {
    if (isEmptyBinding(context.env.img_url)) {
        return dashboardDisabledResponse();
    }

    // 未设置 BASIC_USER 时后台保持公开（交给 Cloudflare Access 等上层鉴权）。
    if (isEmptyBinding(context.env.BASIC_USER)) {
        return context.next();
    }

    // 优先使用 /api/login 下发的持久化会话 Cookie。
    const token = readSessionToken(context.request);
    if (token && await verifySessionToken(token, context.env)) {
        return context.next();
    }

    // 回退到 Basic Auth（API 客户端、脚本、浏览器原生弹窗）。
    if (!context.request.headers.has('Authorization')) {
        return basicAuthChallengeResponse();
    }

    const credentials = basicAuthentication(context.request);
    if (credentials instanceof Response) {
        return credentials;
    }

    if (context.env.BASIC_USER !== credentials.user || context.env.BASIC_PASS !== credentials.pass) {
        return unauthorizedResponse('Invalid credentials.');
    }

    return context.next();
}

export const onRequest = [errorHandling, authentication];
