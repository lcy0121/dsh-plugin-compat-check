import fs from "node:fs";
export const runFixture = (probe) =>
  function apply(ctx, options) {
    const finish = (row) => {
      fs.writeFileSync(options.output + ".tmp", JSON.stringify(row), {
        flag: "wx",
        mode: 0o600,
      });
      fs.renameSync(options.output + ".tmp", options.output);
    };
    const timer = setImmediate(async () => {
      try {
        await ctx.loader.await();
        finish(await probe(ctx, options));
      } catch (error) {
        finish({ error: String(error.stack || error).slice(0, 1600) });
      }
    });
    ctx.effect(() => () => clearImmediate(timer));
  };
