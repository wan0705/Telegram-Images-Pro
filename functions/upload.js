import { errorHandling, telemetryData } from "./utils/middleware.js";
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

        const clonedRequest = request.clone();
        const formData = await clonedRequest.formData();

        await errorHandling(context);
        telemetryData(context);

        const uploadFile = formData.get('file');
        if (!uploadFile) {
            throw new Error('No file uploaded');
        }

        // 获取用户选择的存储位置，默认 Telegram
        let providerName = (formData.get('provider') || env.STORAGE_PROVIDER || telegramProvider.key).toLowerCase().trim();
        let provider = PROVIDERS[providerName];
        let warning = null;

        // 检查所选 provider 是否可用，不可用则自动回退
        if (providerName === 'r2') {
            if (!env.img_r2) {
                warning = 'R2 未配置，已自动回退到 Telegram';
                providerName = telegramProvider.key;
                provider = telegramProvider;
            }
        }

        if (!provider) {
            throw new Error(`Unknown storage provider: ${providerName}`);
        }

        provider.validateConfig(env);

        const fileName = uploadFile.name;
        const fileExtension = fileName.split('.').pop().toLowerCase();

        const longId = await provider.upload(env, uploadFile, { fileName, fileExtension });
        let shortId = null;

        // 将文件信息保存到 KV 存储
        if (env.img_url) {
            if (isShortUrlsEnabled(env)) {
                shortId = await allocateShortId(env);
            }

            await putMetadata(env, longId, createDefaultMetadata(longId, {
                fileName,
                fileSize: uploadFile.size,
                provider: provider.key,
                ...(shortId ? { shortId } : {}),
            }));

            if (shortId) {
                await putShortLink(env, shortId, longId);
            }
        }

        const response = [{ 'src': `/file/${shortId || longId}` }];
        if (warning) {
            response[0].warning = warning;
        }

        return withCORS(jsonResponse(response), request);
    } catch (error) {
        console.error('Upload error:', error);
        return withCORS(jsonResponse({ error: error.message }, { status: 500 }), request);
    }
}
