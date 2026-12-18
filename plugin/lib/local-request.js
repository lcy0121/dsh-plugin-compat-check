import { bindsBundleRows } from "./upgrade-contract.js";

/** 本地信任栅栏：只有本机的 DSH 界面该读到这份数据。 */
export function isTrustedRequest(req) {
  try {
    const header = (name) => {
      const value = Object.entries(req.headers || {}).find(
        ([key]) => key.toLowerCase() === name,
      )?.[1];
      if (value !== undefined && typeof value !== "string")
        throw new Error("Invalid request header");
      return value;
    };
    // A non-safelisted header also fences legacy browsers that omit both Origin
    // and Fetch Metadata. It is a CSRF admission marker, never an auth secret.
    if (header("x-dsh-compat-request") !== "1") return false;
    const host = header("host") || "";
    const origin = header("origin");
    const hostOk = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(host);
    if (!hostOk) return false;
    // The Host header is client-controlled. A missing or detached socket
    // cannot establish locality on either generation of the host.
    if (
      !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
        req.socket?.remoteAddress,
      )
    )
      return false;
    const protocol = req.socket?.encrypted === true ? "https:" : "http:";
    const expectedOrigin = new URL(`${protocol}//${host}`).origin;
    const site = header("sec-fetch-site"),
      mode = header("sec-fetch-mode"),
      dest = header("sec-fetch-dest");
    if (site !== undefined && site !== "same-origin") return false;
    if (mode !== undefined && !["cors", "same-origin"].includes(mode))
      return false;
    if (dest !== undefined && !["", "empty"].includes(dest)) return false;
    if (
      origin !== undefined &&
      (!/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(origin) ||
        new URL(origin).origin !== expectedOrigin)
    )
      return false;
    const referer = header("referer");
    if (referer !== undefined && new URL(referer).origin !== expectedOrigin)
      return false;
    return true;
  } catch {
    return false;
  }
}

/** The server supplies PeerScope out of band, after its required admission.
 * Older servers instead expose a synchronous Connection gate. Never re-issue
 * credentials or fall back to the legacy gate for a rejected or missing Peer. */
export function requestRejection(ctx, req, peer, resolveDshVersion) {
  if (!isTrustedRequest(req)) return 403;
  try {
    if (peer !== undefined) {
      const kind = peer?.principal?.kind;
      const aborted = peer?.signal?.aborted;
      if (typeof kind !== "string" || typeof aborted !== "boolean") return 503;
      if (aborted) return 401;
      return kind === "owner" ? null : 403;
    }
    const connection = ctx.get?.("connection", false);
    if (typeof connection?.requestRejection !== "function") return 503;
    // 0.2.2 exposes both admit() and requestRejection(), but WebServer only
    // passes (request, response). Require proof of that contract before
    // accepting an ambiguous two-method host without a PeerScope.
    const version = resolveDshVersion?.();
    const legacy =
      typeof version === "string" && /^0\.2\.[012](?:-rc\.\d+)?$/.test(version);
    if (
      !legacy &&
      (bindsBundleRows(version) || typeof connection.admit === "function")
    )
      return 503;
    const result = connection.requestRejection(req);
    if (result === undefined) return null;
    if (result === 401 || result === 403) return result;
    // An unexpected async implementation is not an authentication success.
    if (result && typeof result.then === "function")
      Promise.resolve(result).catch(() => {});
    return 503;
  } catch {
    return 503;
  }
}
