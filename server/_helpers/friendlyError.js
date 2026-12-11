/**
 * Turns technical server errors into messages anyone can understand, for the API's
 * error handler (app.js). The technical detail goes to the server log, never to the page.
 */

// The database could not be reached (down, restarting, network or DNS problem). Mongoose
// then waits 10 s per query ("buffering timed out") or fails to find a server.
const DB_UNAVAILABLE_NAMES = new Set([
    'MongooseServerSelectionError',
    'MongoServerSelectionError',
    'MongoNetworkError',
    'MongoNetworkTimeoutError',
    'MongoNotConnectedError',
    'MongoTopologyClosedError',
    'MongoPoolClearedError',
]);
const DB_UNAVAILABLE_TEXT = /buffering timed out|connection .* (closed|refused|timed out)|server selection timed out|topology was destroyed/i;

export const SERVICE_UNAVAILABLE_MESSAGE =
    "We can't connect to our server right now. Please try again in a few minutes. If this keeps happening, please contact support.";

/** True when the error means the database is unreachable (not a problem with the request). */
export function isDatabaseUnavailable(error) {
    if (!error) return false;
    if (DB_UNAVAILABLE_NAMES.has(error.name)) return true;
    return DB_UNAVAILABLE_TEXT.test(String(error.message || ''));
}

/**
 * The status code and message to send for an error.
 * @param {Error & { statusCode?: number }} error
 * @returns {{ statusCode: number, message: string, isTechnical: boolean }}
 */
export function toClientError(error) {
    if (isDatabaseUnavailable(error)) {
        return { statusCode: 503, message: SERVICE_UNAVAILABLE_MESSAGE, isTechnical: true };
    }
    return {
        statusCode: error?.statusCode || 500,
        message: error?.message || 'Internal server error',
        isTechnical: false,
    };
}
