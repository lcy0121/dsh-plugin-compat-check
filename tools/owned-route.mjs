/** Serialized only into the isolated, short-lived acceptance fixtures. */
export function ownedRejection(connection, req, peer) {
  if (peer !== undefined) {
    if (typeof peer?.signal?.aborted !== "boolean") return 503;
    if (peer.signal.aborted) return 401;
    return peer.principal?.kind === "owner" ? undefined : 403;
  }
  return typeof connection.requestRejection === "function"
    ? connection.requestRejection(req)
    : 503;
}

/** Only the private control route survives the simulated trust outage. */
export function ownedOutage(ctx) {
  const connection = ctx.connection;
  let disabled = false;
  if (
    typeof connection.requestRejection !== "function" &&
    typeof connection.admit === "function"
  ) {
    ctx.on(
      "webserver/authorize",
      (request) => {
        if (
          disabled &&
          request.url.pathname.startsWith("/plugin-compat-check/")
        )
          return { kind: "deny", status: 503 };
      },
      { prepend: true },
    );
    return {
      gate: (req, peer) => ownedRejection(connection, req, peer),
      change: (value) => {
        disabled = value;
      },
      available: () => !disabled,
    };
  }
  const descriptor = Object.getOwnPropertyDescriptor(
    connection,
    "requestRejection",
  );
  const gate = connection.requestRejection.bind(connection);
  const restore = () => {
    if (descriptor)
      Object.defineProperty(connection, "requestRejection", descriptor);
    else delete connection.requestRejection;
  };
  ctx.effect(() => restore);
  return {
    gate,
    available: () => typeof connection.requestRejection === "function",
    change: (value) => {
      if (value)
        Object.defineProperty(connection, "requestRejection", {
          configurable: true,
          writable: true,
          value: undefined,
        });
      else restore();
    },
  };
}
