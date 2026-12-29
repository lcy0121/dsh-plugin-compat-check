/** Bounded, non-evaluating subset of DSH's ordered bundle patch composition.
 * Unsupported expressions/aliases and missing targets limit coverage.
 * Only insert rows (and known group descendants) introduce module roots.
 */
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  LineCounter,
  parseDocument,
  isAlias,
  isMap,
  isSeq,
  isPair,
} from "yaml";
import { retiredAgentPackage, agentConfigMigration } from "./rc401-agent.mjs";
import { inputError } from "./static-input.mjs";

// Report only the config key and its location. Never retain Agent definitions,
// prompt text, account settings or other YAML payloads.
function configLocations(
  document,
  patches,
  counter,
  file,
  locations,
  nameLocations,
  locationsForConfig,
) {
  const visit = (node, value) => {
    if (isSeq(node)) node.items.forEach((child, i) => visit(child, value[i]));
    if (!isMap(node)) return;
    for (const pair of node.items) {
      const key = pair.key?.value;
      if (key === "config" && value.get(key) instanceof Map && pair.key.range) {
        const [start, end] = pair.key.range;
        const { line, col } = counter.linePos(start);
        locationsForConfig.set(value.get(key), {
          file,
          start,
          end,
          line,
          column: col - 1,
        });
      }
      if (key === "name" && pair.value?.range) {
        const [start, end] = pair.value.range;
        const { line, col } = counter.linePos(start);
        nameLocations.set(value, { file, start, end, line, column: col - 1 });
      }
      if (key === "agents" && value.get(key) != null && pair.key.range)
        locations.set(value, {
          file,
          line: counter.linePos(pair.key.range[0]).line,
        });
      const child = value.get(key);
      if (Array.isArray(child) || child instanceof Map)
        visit(pair.value, child);
    }
  };
  visit(document, patches);
}

// Bundle package ownership follows inserted names, including disabled rows
// and nested preset plugins, independently of later config replacements.
function insertedNames(entries, names) {
  if (!Array.isArray(entries)) return;
  for (const row of entries) {
    if (!(row instanceof Map)) continue;
    const name = row.get("name"),
      config = row.get("config");
    if (typeof name === "string") names.add(name);
    if (
      row.get("group") ||
      name === "cordis:group" ||
      name === "@deepseek-ai/cordis-plugin-group"
    )
      insertedNames(config, names);
    else if (config instanceof Map) insertedNames(config.get("plugins"), names);
  }
}

export function patchMounts(
  files,
  { root, read, check, note, limits, reindexGroups = false, onMount },
) {
  const locations = new WeakMap(),
    nameLocations = new WeakMap(),
    locationsForConfig = new WeakMap(),
    configSites = [],
    inserted = new Set();
  const rows = [],
    index = new Map(),
    sources = new WeakMap(),
    assertionNames = new WeakMap();
  let nodes = 0,
    complete = true;
  const uncertain = (file, message) => {
    complete = false;
    note("patch-resolution-uncertain", file, message);
  };
  const invalid = (message) => {
    throw new Error(message);
  };
  const inspect = (root) => {
    const queue = [[root, 0]];
    while (queue.length) {
      check();
      const [node, depth] = queue.pop();
      if (!node || typeof node !== "object") continue;
      if (++nodes > limits.yamlNodes || depth > limits.yamlDepth)
        throw inputError(
          "STATIC_INPUT_BUDGET",
          "Patch node/depth budget exceeded",
        );
      // Zero alias expansion: anchors alone are harmless, aliases are explicit
      // unsupported input. No cyclic graph or expansion reaches composition.
      if (isAlias(node))
        invalid("Patch aliases are unsupported (expansion budget 0)");
      if (isMap(node) || isSeq(node))
        for (const item of node.items) queue.push([item, depth + 1]);
      else if (isPair(node)) {
        queue.push([node.key, depth + 1], [node.value, depth + 1]);
      }
    }
  };
  const rowList = (entries, file, base) => {
    if (!Array.isArray(entries))
      invalid("Patch insert/group config must be a literal row list");
    for (const row of entries) {
      if (!(row instanceof Map)) invalid("Patch row must be a literal mapping");
      for (const key of ["group", "disabled"])
        if (
          row.has(key) &&
          row.get(key) !== null &&
          typeof row.get(key) !== "boolean"
        )
          invalid("Patch row flags must be literal booleans");
      if (typeof row.get("name") !== "string" || !row.get("name"))
        invalid("Patch row name is unavailable");
      if (row.has("id") && typeof row.get("id") !== "string")
        invalid("Patch row id must be a string");
      sources.set(row, { file, base });
      const name = row.get("name");
      assertionNames.set(
        row,
        base !== null &&
          (path.isAbsolute(name) ||
            name.startsWith("./") ||
            name.startsWith("../"))
          ? pathToFileURL(path.resolve(file.root ?? root, base, name)).href
          : name,
      );
      const id = row.get("id");
      if (id) {
        if (index.has(id)) invalid("Duplicate patch row id is ambiguous");
        index.set(id, row);
      }
      if (row.get("group") && Array.isArray(row.get("config")))
        rowList(row.get("config"), file, base);
    }
    return entries;
  };
  // Include 1.2 removes displaced children before indexing replacement
  // rows. Older versions retain the original index for later overrides.
  const unmount = (entries) => {
    for (const entry of entries) {
      if (!(entry instanceof Map)) continue;
      const id = entry.get("id");
      if (index.get(id) === entry) index.delete(id);
      if (entry.get("group") && Array.isArray(entry.get("config")))
        unmount(entry.get("config"));
    }
  };
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    try {
      check();
      if (i >= limits.yamlFiles)
        throw inputError(
          "STATIC_INPUT_BUDGET",
          "Patch file count budget exceeded",
        );
      const lineCounter = new LineCounter();
      const doc = parseDocument(read(file), {
        lineCounter,
        uniqueKeys: true,
        schema: "core",
      });
      check();
      if (doc.errors.length || doc.warnings.length)
        invalid("Invalid or unsupported patch YAML");
      inspect(doc.contents);
      const patches = doc.toJS({ mapAsMap: true, maxAliasCount: 0 });
      if (!Array.isArray(patches)) invalid("Patch must be a top-level list");
      configLocations(
        doc.contents,
        patches,
        lineCounter,
        file,
        locations,
        nameLocations,
        locationsForConfig,
      );
      for (const patch of patches) {
        check();
        if (!(patch instanceof Map))
          invalid("Patch operation must be a mapping");
        const id = patch.get("id"),
          insert = patch.get("insert");
        if (patch.has("insert")) {
          insertedNames(insert, inserted);
          const target = id ? index.get(id) : null;
          if (id && (!target || !target.get("group"))) {
            uncertain(file, "Insert target is unavailable or not a group");
            continue;
          }
          const added = rowList(insert, file, path.dirname(file.path ?? file));
          if (target) {
            if (!Array.isArray(target.get("config"))) target.set("config", []);
            target.get("config").push(...added);
          } else rows.push(...added);
          continue;
        }
        const target = id && index.get(id);
        if (!target) {
          const location = locations.get(patch.get("config"));
          if (
            location &&
            (patch.get("name") === "@deepseek-ai/dsh-agent-loop" ||
              id === "agent-loop")
          )
            configSites.push({
              config: "agent-loop.agents",
              ...location,
              uncertain: true,
            });
          uncertain(
            file,
            "Override target is unavailable; name is an assertion, not a mount",
          );
          continue;
        }
        if (
          patch.get("name") &&
          patch.get("name") !== assertionNames.get(target)
        ) {
          uncertain(file, "Override name assertion did not match");
          continue;
        }
        const replace = reindexGroups && patch.has("config");
        if (
          replace &&
          target.get("group") &&
          Array.isArray(target.get("config"))
        )
          unmount(target.get("config"));
        for (const [key, value] of patch) {
          if (["id", "name"].includes(key)) continue;
          if (
            ["group", "disabled"].includes(key) &&
            value !== null &&
            typeof value !== "boolean"
          )
            invalid("Dynamic patch flags cannot establish mounts");
          target.set(key, value);
        }
        // Relative replacements use the profile base, not the patch directory.
        if (
          replace &&
          target.get("group") &&
          Array.isArray(target.get("config"))
        )
          rowList(target.get("config"), file, null);
      }
    } catch (error) {
      if (error.code === "STATIC_INVENTORY_BUDGET") throw error;
      complete = false;
      note(
        error.code === "STATIC_INPUT_BUDGET"
          ? "scan-budget-exceeded"
          : "patch-unreadable",
        file,
        error.message,
      );
      return { mounts: [], complete: false };
    }
  }
  const mounts = [];
  const walk = (entries, disabled = false) => {
    for (const row of entries) {
      check();
      if (!(row instanceof Map)) {
        uncertain(null, "Group replacement contains an invalid row");
        continue;
      }
      const name = row.get("name"),
        group = row.get("group") === true;
      if (
        ["group", "disabled"].some(
          (key) =>
            row.has(key) &&
            row.get(key) !== null &&
            typeof row.get(key) !== "boolean",
        )
      ) {
        uncertain(null, "Replacement row flags are not literal booleans");
        continue;
      }
      const blocked = disabled || row.get("disabled") === true;
      if (!group && blocked) continue;
      if (typeof name !== "string") {
        uncertain(null, "Group replacement name is unavailable");
        continue;
      }
      if (
        name === "cordis:group" ||
        name === "@deepseek-ai/cordis-plugin-group"
      ) {
        const children = row.get("config");
        if (!Array.isArray(children))
          uncertain(null, "Group config is not a literal row list");
        else walk(children, blocked);
      } else if (name.startsWith("cordis:")) {
        uncertain(null, "Builtin subtree semantics are not established");
      } else {
        if (!blocked && name === "@deepseek-ai/dsh-agent-loop") {
          const location = locations.get(row.get("config"));
          if (location)
            configSites.push({ config: "agent-loop.agents", ...location });
        }
        if (!blocked) {
          const record = (entry) => {
            if (!(entry instanceof Map) || entry.get("disabled")) return;
            const name = entry.get("name");
            const config = entry.get("config");
            const retired = retiredAgentPackage(name);
            const rc401 = retired ?? agentConfigMigration(name, config);
            const location = retired
              ? nameLocations.get(entry)
              : locationsForConfig.get(config);
            if (rc401 && location)
              configSites.push({ ...location, rc401, sides: ["host"] });
          };
          record(row);
          const config = row.get("config");
          const plugins = config instanceof Map && config.get("plugins");
          if (
            name === "@deepseek-ai/dsh-agent-preset" &&
            Array.isArray(plugins)
          )
            plugins.forEach(record);
        }
        const source = sources.get(row);
        const mount = (value) => {
          mounts.push(value);
          onMount?.(source?.file, value);
        };
        if (path.isAbsolute(name)) mount(name);
        else if (name.startsWith("file://")) {
          try {
            const url = new URL(name);
            if (url.search || url.hash)
              throw Error("URL modifiers are not established");
            mount(fileURLToPath(url));
          } catch {
            uncertain(null, "File URL mount is not established");
          }
        } else if (name.startsWith("./") || name.startsWith("../")) {
          if (source?.base == null)
            uncertain(
              null,
              "Relative replacement row depends on the profile base",
            );
          else mount("./" + path.join(source.base, name));
        } else if (name.startsWith("."))
          uncertain(null, "Relative mount depends on the profile base");
        else mount(name);
        if (group)
          uncertain(null, "Custom group descendants are not established");
      }
    }
  };
  try {
    walk(rows);
  } catch (error) {
    note(
      error.code === "STATIC_INPUT_BUDGET"
        ? "scan-budget-exceeded"
        : "patch-unreadable",
      null,
      error.message,
    );
    return { mounts: [], complete: false };
  }
  return {
    mounts,
    complete,
    inserted,
    configSites: complete
      ? configSites
      : configSites.map((site) => ({ ...site, uncertain: true })),
  };
}
