// Measured on production (22 Dec 2026): a response sent before the request body is read never
// reaches the sender; the gateway holds the connection and answers 503, which scripts take as
// "try again". So every early refusal (too large, revoked key, bad route) reads the body first.

const DRAIN_MAX_BYTES = 32 * 1024 * 1024;

/** Reads and drops what is left of the body when the response is an error. */
export async function drainRefusedBody(req: Request, response: Response): Promise<Response> {
  if (response.status < 400 || req.bodyUsed || !req.body || req.body.locked) return response;
  const reader = req.body.getReader();
  try {
    for (let read = 0; read <= DRAIN_MAX_BYTES; ) {
      const { done, value } = await reader.read();
      if (done) return response;
      read += value.byteLength;
    }
    await reader.cancel();
  } catch {
    // The sender went away; the refusal stands.
  }
  return response;
}
