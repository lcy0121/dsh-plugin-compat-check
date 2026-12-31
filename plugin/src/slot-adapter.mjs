// Both tabs can be declared on older hosts. Prefer their existing entry,
// irrespective of declaration order. Slot lifetimes can end during HMR.
export const SETTINGS_TAB = "settings.plugins.tab";
export const PLUGINS_TAB = "plugins.tab";
export function watchPanel(slots, mount) {
  const available = new Set(),
    stops = [];
  let current,
    release,
    closed = false;
  function clear() {
    const off = release;
    release = current = undefined;
    off?.();
  }
  function reconcile() {
    if (closed) return;
    const selected = available.has(SETTINGS_TAB)
      ? SETTINGS_TAB
      : available.has(PLUGINS_TAB)
        ? PLUGINS_TAB
        : undefined;
    if (current === selected) return;
    clear();
    if (!selected) return;
    try {
      const off = mount(selected);
      current = selected;
      if (typeof off === "function") release = off;
    } catch (error) {
      available.delete(selected);
      console.warn(
        "[dsh-plugin-compat-check] Panel registration failed",
        selected,
        String(error),
      );
      reconcile();
    }
  }
  for (const name of [SETTINGS_TAB, PLUGINS_TAB]) {
    try {
      const off = slots.inject(name, () => {
        available.add(name);
        reconcile();
        return () => {
          available.delete(name);
          if (current !== name) return;
          clear();
          // The same unload may retire the other slot. Do not register into
          // a fiber while its synchronous disposal is still in progress.
          Promise.resolve().then(reconcile);
        };
      });
      if (typeof off === "function") stops.push(off);
    } catch (error) {
      console.warn(
        "[dsh-plugin-compat-check] Panel slot unavailable",
        name,
        String(error),
      );
    }
  }
  return () => {
    if (closed) return;
    closed = true;
    clear();
    for (const stop of stops) stop();
  };
}

// A row belongs to its bundle. An item id identifies a configuration
// contribution and can collide with a different package's npm name.
export function resolveSubject(data, props) {
  const report = data?.report,
    plugins = report?.plugins;
  if (!plugins) return null;
  function byName(name, version) {
    if (typeof name !== "string" || !name || !Object.hasOwn(plugins, name))
      return null;
    const plugin = plugins[name];
    if (!plugin || (version && version !== plugin.version)) return null;
    return { name, plugin };
  }
  function byItem(id) {
    if (typeof id !== "string" || !id) return null;
    const packages = new Set();
    const strict = ["0.4.0-rc.1", "0.4.0-rc.2"].includes(report.dshVersion);
    if (strict && typeof props?.itemEntries !== "function") return null;
    for (const item of Array.isArray(report.items) ? report.items : []) {
      if (item?.id === id)
        packages.add(item.packageName ?? item.package ?? item.name);
    }
    // These DSH renderers expose StoredEntry.module from the Loader. A slot
    // entry's id/label is only a contribution identity, not its package name.
    if (
      (strict ||
        ["0.3.0-rc.2", "0.3.0-rc.3", "0.3.0-rc.4", "0.3.0-rc.5"].includes(
          report.dshVersion,
        )) &&
      props?.itemEntries
    ) {
      try {
        const entries = props.itemEntries();
        let matched = false;
        if (Array.isArray(entries)) {
          for (const entry of entries) {
            if (entry?.options?.id !== id) continue;
            if (typeof entry.module !== "string" || !entry.module) return null;
            matched = true;
            packages.add(entry.module);
          }
        }
        if (strict && !matched) return null;
      } catch {
        return null;
      }
    }
    return packages.size === 1 ? byName([...packages][0]) : null;
  }
  const subject = props?.subject;
  if (subject) {
    if (subject.kind === "item") return byItem(subject.id);
    if (!["bundle", "row", "package"].includes(subject.kind)) return null;
    const pkg = subject.pkg;
    if (pkg?.installed === false || pkg?.availability === "missing")
      return null;
    return typeof pkg === "string"
      ? byName(pkg)
      : byName(pkg?.name, pkg?.version);
  }
  // A legacy id can be a contribution id. Only the ledger can identify its
  // package, even when the string is also an installed package name.
  return byItem(props?.id);
}
