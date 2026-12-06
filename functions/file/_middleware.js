// /file/* is the hot path: every image view lands here. Sentry + telemetry
// middleware used to run on each request (including a remote sample-rate fetch),
// which added tens of milliseconds before any bytes were served. Keep this
// middleware deliberately empty so image delivery stays on the fast path.
export async function onRequest(context) {
    return context.next();
}
