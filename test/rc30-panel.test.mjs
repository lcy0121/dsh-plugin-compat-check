import test from "node:test";
import assert from "node:assert/strict";
import { watchPanel, resolveSubject } from "../plugin/src/slot-adapter.mjs";

const oldTab = "settings.plugins.tab",
  newTab = "plugins.tab";

test("only one tab is active across late declarations, collapse, reload and unload", async () => {
  for (const order of [
    [oldTab, newTab],
    [newTab, oldTab],
  ]) {
    const watchers = new Map(),
      mounted = new Set();
    const dispose = watchPanel(
      {
        inject(key, setup) {
          watchers.set(key, setup);
          return () => watchers.delete(key);
        },
      },
      (name) => {
        assert.equal(mounted.size, 0);
        mounted.add(name);
        return () => mounted.delete(name);
      },
    );
    const first = watchers.get(order[0])();
    assert.deepEqual([...mounted], [order[0]]);
    const second = watchers.get(order[1])();
    assert.deepEqual([...mounted], [oldTab]);
    (order[0] === oldTab ? first : second)();
    await Promise.resolve();
    assert.deepEqual([...mounted], [newTab]);
    const removeOld = watchers.get(oldTab)();
    assert.deepEqual([...mounted], [oldTab]);
    removeOld();
    dispose();
    await Promise.resolve();
    assert.equal(mounted.size, 0);
    assert.equal(watchers.size, 0);
  }
});
test("an undeclared or unsupported legacy slot does not block the new tab", () => {
  let active;
  const dispose = watchPanel(
    {
      inject(name, cb) {
        if (name === oldTab) throw Error("unavailable");
        return cb();
      },
    },
    (name) => {
      active = name;
      return () => {
        active = null;
      };
    },
  );
  assert.equal(active, newTab);
  dispose();
  assert.equal(active, null);
});
test("package and row subjects bind to their own version and item IDs require one ledger match", () => {
  const report = {
    plugins: { p: { version: "1.0.0" }, q: { version: "2.0.0" } },
    items: [{ id: "p", packageName: "q" }],
  };
  const resolve = (subject) =>
    resolveSubject({ report }, { subject, id: "q" })?.name;
  const pkg = { name: "p", version: "1.0.0", installed: true };
  for (const kind of ["package", "bundle", "row"]) {
    assert.equal(resolve({ kind, pkg, row: { moduleName: "q" } }), "p");
    for (const bad of [
      { ...pkg, version: "2.0.0" },
      { ...pkg, installed: false },
      { ...pkg, availability: "missing" },
      { name: "p", installed: true, availability: "missing" },
      { name: "missing" },
      { name: "constructor" },
      null,
    ]) {
      assert.equal(resolve({ kind, pkg: bad }), undefined);
    }
  }
  assert.equal(resolve({ kind: "item", id: "p" }), "q");
  assert.equal(resolve({ kind: "item", id: "q" }), undefined);
  const legacy = (id) => resolveSubject({ report }, { id })?.name;
  assert.equal(legacy("p"), "q");
  assert.equal(
    legacy("q"),
    undefined,
    "an item id alone cannot prove ownership",
  );
  report.items.push({ id: "p", packageName: "p" });
  assert.equal(resolve({ kind: "item", id: "p" }), undefined);
  assert.equal(
    legacy("p"),
    undefined,
    "an ambiguous ledger must stay unmatched",
  );
  assert.equal(resolve({ kind: "other", pkg }), undefined);
});
test("reviewed rc.2 through rc.5 item slots map through their trusted module owner", () => {
  const report = { dshVersion: "0.3.0-rc.3", plugins: { a: {}, b: {} } };
  const entry = { module: "a", options: { id: "b" } };
  const resolve = (itemEntries) =>
    resolveSubject(
      { report },
      { subject: { kind: "item", id: "b" }, itemEntries },
    )?.name;
  assert.equal(
    resolve(() => [entry]),
    "a",
  );
  assert.equal(
    resolve(() => {
      throw Error("retired");
    }),
    undefined,
  );
  for (const rc of [5, 4, 2]) {
    report.dshVersion = `0.3.0-rc.${rc}`;
    assert.equal(
      resolve(() => [entry]),
      "a",
    );
  }
  report.items = [{ id: "b", packageName: "b" }];
  assert.equal(
    resolve(() => [entry]),
    undefined,
  );
  report.dshVersion = "0.2.2-rc.5";
  assert.equal(
    resolve(() => [entry]),
    "b",
  );
  delete report.items;
  assert.equal(
    resolve(() => [entry]),
    undefined,
  );
});

for (const dshVersion of ["0.4.0-rc.1", "0.4.0-rc.2"])
  test(
    dshVersion +
      " item details require a live unambiguous module, even with a stale ledger",
    () => {
      const report = {
        dshVersion,
        plugins: { owner: {}, collision: {} },
      };
      const entry = { module: "owner", options: { id: "collision" } };
      const lookup = (entries, kind = "item") =>
        resolveSubject(
          { report },
          { subject: { kind, id: "collision" }, itemEntries: () => entries },
        )?.name;
      assert.equal(lookup([entry]), "owner");
      for (const kind of ["connector", "section", "mcp"])
        assert.equal(lookup([entry], kind), undefined);
      report.items = [{ id: "collision", packageName: "owner" }];
      for (const entries of [
        null,
        [],
        [{ ...entry, options: { id: "other" } }],
        [{ options: entry.options }],
        [entry, { ...entry, module: "collision" }],
      ])
        assert.equal(lookup(entries), undefined);
      report.items[0].packageName = "collision";
      assert.equal(lookup([entry]), undefined);
      report.dshVersion = "0.4.0-rc.3";
      delete report.items;
      assert.equal(lookup([entry]), undefined);
    },
  );
