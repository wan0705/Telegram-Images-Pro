import { errorHandling, telemetryData } from '../utils/middleware.js';

// Auth/config checks happen on every page load. Running Sentry + telemetry for
// them adds an outbound sample-rate fetch and a transaction to the critical
// path, so these two endpoints skip the middleware chain entirely.
const LIGHTWEIGHT_PATHS = new Set(['/api/check', '/api/config']);

export async function onRequest(context) {
    const path = new URL(context.request.url).pathname;
    if (LIGHTWEIGHT_PATHS.has(path)) {
        return context.next();
    }

    // Compose the original chain manually so lightweight requests can opt out.
    let index = 0;
    const chain = [errorHandling, telemetryData];
    const next = async () => {
        if (index >= chain.length) return context.next();
        const handler = chain[index++];
        return handler({ ...context, next });
    };
    return next();
}
