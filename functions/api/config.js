import { isEmptyBinding, jsonResponse, handleCORS, withCORS } from "../utils/http.js";
import { isShortUrlsEnabled } from '../utils/shortlink.js';
import { getSetupStatus } from '../utils/setup-status.js';

// Public, non-sensitive site configuration for the frontend. Any static UI can
// read this once at startup instead of the deployment having to edit HTML.
export async function onRequestGet(context) {
    const { env, request } = context;
    const setup = getSetupStatus(env);

    return withCORS(jsonResponse({
        siteName: env.SITE_NAME || 'Telegraph-Image',
        siteTitle: env.SITE_TITLE || env.SITE_NAME || 'Telegraph-Image | 免费图床',
        backgroundImage: env.SITE_BACKGROUND || '',
        enableShortUrls: isShortUrlsEnabled(env),
        uploadRequiresAuth: !isEmptyBinding(env.UPLOAD_BASIC_USER) && !isEmptyBinding(env.UPLOAD_BASIC_PASS),
        showAdminEntry: env.HIDE_ADMIN_ENTRY !== 'true',
        // Deployment self-check so a misconfigured site says so instead of
        // failing silently on the first upload. Enum status only, no values.
        ready: setup.ready,
        setup: setup.checks,
        problems: setup.problems,
    }, {
        headers: {
            'Cache-Control': 'no-store',
            // Lets the static UI mirror the server limit without changing the
            // JSON contract that existing deploy checks depend on.
            'X-Max-Upload-MB': String(maxUploadMB(env)),
        },
    }), request);
}

function maxUploadMB(env) {
    const configured = Number(env.MAX_UPLOAD_MB);
    if (Number.isFinite(configured) && configured > 0) {
        return Math.min(Math.round(configured), 200);
    }
    return 50;
}
