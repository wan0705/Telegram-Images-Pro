import {
    createTelegramFormData,
    getFileId,
    getTelegramFilePath,
    getUploadTarget,
    sendToTelegram,
    validateTelegramConfig,
} from '../utils/telegram.js';

export const telegramProvider = {
    key: 'telegram',

    validateConfig(env) {
        validateTelegramConfig(env);
    },

    async upload(env, file, { fileExtension }) {
        const { endpoint, field } = getUploadTarget(file);
        const formData = createTelegramFormData(env.TG_Chat_ID, field, file);

        const result = await sendToTelegram(formData, endpoint, env);
        if (!result.success) {
            throw new Error(result.error);
        }

        const fileId = getFileId(result.data);
        if (!fileId) {
            throw new Error('Failed to get file ID');
        }

        return `${fileId}.${fileExtension}`;
    },

    async fetchFile(env, request, url, fileId) {
        const method = request.method === 'HEAD' ? 'HEAD' : 'GET';
        const headers = upstreamHeaders(request);

        // Telegram file paths can expire. Resolve once, and if the proxy says the
        // file is gone, ask getFile for a fresh path and retry once instead of
        // surfacing a broken image to the visitor.
        let fileUrl = await resolveFileUrl(env, url, fileId);
        let response = await fetch(fileUrl, { method, headers, redirect: 'follow' });

        if (isExpiredPath(response.status) && fileId.length > 33) {
            fileUrl = await resolveFileUrl(env, url, fileId);
            response = await fetch(fileUrl, { method, headers, redirect: 'follow' });
        }

        return response;
    },
};

// Only forward headers that affect the file bytes. Forwarding Cookie or
// Authorization to Telegram leaks the visitor's session upstream.
function upstreamHeaders(request) {
    const headers = new Headers();
    for (const name of ['Range', 'If-None-Match', 'If-Modified-Since', 'Accept']) {
        const value = request.headers.get(name);
        if (value) headers.set(name, value);
    }
    headers.set('User-Agent', 'Telegraph-Image/1.0');
    return headers;
}

function isExpiredPath(status) {
    return status === 404 || status === 410;
}

async function resolveFileUrl(env, url, fileId) {
    // Same threshold as the old `url.pathname.length > 39` check ('/file/' + id):
    // ids longer than 33 characters were uploaded via the Telegram Bot API.
    if (fileId.length > 33) {
        const filePath = await getTelegramFilePath(env, fileId.split('.')[0]);
        return `https://api.telegram.org/file/bot${env.TG_Bot_Token}/${filePath}`;
    }

    return 'https://telegra.ph//file/' + fileId + url.search;
}
