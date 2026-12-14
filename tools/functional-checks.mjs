/** Checks for an already running owned origin. No CLI dispatch, installation or browser launch. */
import http from "node:http";
import {
  FUNCTIONAL_HEALTH_LIMITS as LIMITS,
  validateFunctionalManifest,
} from "../lib/functional-health-contract.mjs";

function originUrl(origin) {
  const u = new URL(origin);
  if (
    u.protocol !== "http:" ||
    u.hostname !== "127.0.0.1" ||
    !u.port ||
    u.username ||
    u.password ||
    u.pathname !== "/" ||
    u.search ||
    u.hash
  )
    throw Error("Expected owned loopback HTTP origin");
  return u;
}
// Only an owned credential can enter checks, never arbitrary author headers.
// The explicit token option is for standalone legacy callers. The DSH runner
// exchanges its launch URL first and never retries a failed session as Bearer.
export function functionalAuth({ cookie, token }) {
  if (cookie && token) throw Error("Ambiguous functional credentials");
  if (cookie) return { Cookie: cookie };
  return token ? { Authorization: "Bearer " + token } : {};
}
export function functionalError(error) {
  return String(error?.message || error).replace(
    /Bearer\s+\S+|[?&]token=[^\s&]+|dsh-auth-[\w-]+=[^\s;,]+/gi,
    "[redacted]",
  );
}
function readHttp(url, { signal, headers }) {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const chunks = [];
    const req = http.get(url, { signal, headers }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400) {
        res.resume();
        reject(Error("Redirect refused"));
        return;
      }
      res.on("data", (chunk) => {
        bytes += chunk.length;
        if (bytes > LIMITS.responseBytes)
          req.destroy(Error("Response exceeds byte budget"));
        else chunks.push(chunk);
      });
      res.on("end", () =>
        resolve({
          status: res.statusCode,
          body: Buffer.concat(chunks).toString("utf8"),
          bytes,
        }),
      );
      res.on("error", reject);
    });
    req.setTimeout(LIMITS.requestMs, () =>
      req.destroy(Error("HTTP request timed out")),
    );
    req.on("error", reject);
  });
}
function pointerValue(value, pointer) {
  for (const part of pointer === "" ? [] : pointer.slice(1).split("/")) {
    const key = part.replaceAll("~1", "/").replaceAll("~0", "~");
    if (
      value === null ||
      typeof value !== "object" ||
      !Object.hasOwn(value, key)
    )
      return { found: false };
    value = value[key];
  }
  return { found: true, value };
}
export async function executeFunctionalChecks(
  checks,
  { origin, cookie = null, token = null, signal, dom = null } = {},
) {
  originUrl(origin);
  const manifest = validateFunctionalManifest({
    schemaVersion: 1,
    artifact: {
      name: "health-check",
      version: "1.0.0",
      sha256: "0".repeat(64),
    },
    dshVersion: "0.0.0",
    checks,
  });
  if (!manifest.valid) throw Error(manifest.errors.join("; "));
  const headers = functionalAuth({ cookie, token });
  const results = [];
  for (const check of checks) {
    const started = Date.now();
    try {
      signal?.throwIfAborted();
      let passed, evidence;
      if (check.type === "http") {
        const response = await readHttp(new URL(check.path, origin), {
          headers,
          signal: AbortSignal.any([
            ...(signal ? [signal] : []),
            AbortSignal.timeout(LIMITS.requestMs),
          ]),
        });
        passed = response.status === check.status;
        evidence = {
          httpStatus: response.status,
          responseBytes: response.bytes,
        };
        if (check.json) {
          let matches = false;
          try {
            const found = pointerValue(
              JSON.parse(response.body),
              check.json.pointer,
            );
            matches = found.found && Object.is(found.value, check.json.equals);
          } catch {
            /* Non-JSON is a failed declared JSON expectation, not a tool failure. */
          }
          evidence.jsonMatched = matches;
          passed &&= matches;
        }
      } else {
        if (!dom) throw Error("Owned Chrome required for DOM check");
        const count = await dom.count(check);
        passed = count >= check.minCount && count <= check.maxCount;
        evidence = { count };
      }
      results.push({
        id: check.id,
        type: check.type,
        status: passed ? "pass" : "failed",
        evidence: { ...evidence, elapsedMs: Date.now() - started },
      });
    } catch (error) {
      results.push({
        id: check.id,
        type: check.type,
        status: "error",
        evidence: {
          error:
            error.name === "AbortError"
              ? "Cancelled or timed out"
              : functionalError(error).slice(0, 256),
          elapsedMs: Date.now() - started,
        },
      });
    }
  }
  return results;
}
