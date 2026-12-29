// Register after Desktop installs its update admission guard. Only our two
// private URLs are handled; the Host owns auth and the request lifecycle.
export const inject = ["connection", "webServer"];
export function apply(ctx) {
  let registered = false;
  ctx.effect(() =>
    ctx.webServer.register({
      kind: "exact",
      path: "/dsc-enable-stream",
      auth: "required",
      handler(_req, res) {
        if (!registered) {
          registered = true;
          ctx.on("connection/request", async (req, response, next) => {
            if (req.url === "/api/dsc-probe") {
              response.writeHead(204);
              response.end();
              return;
            }
            if (req.url !== "/api/dsc-stream") return next();
            await new Promise((resolve) => {
              response.once("close", resolve);
              response.writeHead(200, { "content-type": "text/event-stream" });
              response.write("data: admitted\n\n");
            });
          });
        }
        res.writeHead(204);
        res.end();
      },
    }),
  );
}
