/** Offline review of generated arrays and TypeScript signatures. */
import { parse } from "@babel/parser";
import { createHash } from "node:crypto";

const digest = (x) => createHash("sha256").update(x).digest("hex");
const names = new Set(["SERVICE_API", "EVENT_API", "TYPE_API"]);

function literal(node) {
  switch (node?.type) {
    case "TSAsExpression":
    case "TSSatisfiesExpression":
      return literal(node.expression);
    case "NullLiteral":
      return null;
    case "BooleanLiteral":
    case "NumericLiteral":
    case "StringLiteral":
      return node.value;
    case "TemplateLiteral":
      if (!node.expressions.length && node.quasis[0].value.cooked != null)
        return node.quasis[0].value.cooked;
      break;
    case "ArrayExpression":
      return node.elements.map(literal);
    case "ObjectExpression": {
      const entries = node.properties.map((p) => {
        if (
          p.type !== "ObjectProperty" ||
          p.computed ||
          !["Identifier", "StringLiteral"].includes(p.key.type)
        )
          throw Error("Nonliteral catalogue key");
        return [p.key.name ?? p.key.value, literal(p.value)];
      });
      if (new Set(entries.map(([key]) => key)).size !== entries.length)
        throw Error("Duplicate catalogue key");
      return Object.fromEntries(entries);
    }
  }
  throw Error("Nonliteral catalogue entry " + node?.type);
}

/** Read only the three generated literal arrays. No DSH module evaluation. */
export function signatureArrays(bytes) {
  if (typeof bytes !== "string" || Buffer.byteLength(bytes) > 16 * 1024 * 1024)
    throw Error("Signature input exceeds review budget");
  const result = {};
  const ast = parse(bytes, {
    sourceType: "unambiguous",
    plugins: ["typescript"],
  });
  function visit(n) {
    if (!n || typeof n !== "object") return;
    if (n.type === "VariableDeclarator" && names.has(n.id.name)) {
      if (Object.hasOwn(result, n.id.name))
        throw Error("Duplicate catalogue array");
      result[n.id.name] = literal(n.init);
      if (!Array.isArray(result[n.id.name]))
        throw Error("Invalid catalogue array");
    }
    for (const [key, value] of Object.entries(n)) {
      if (key === "loc") continue;
      if (Array.isArray(value)) value.forEach(visit);
      else visit(value);
    }
  }
  visit(ast);
  if (Object.keys(result).length !== names.size)
    throw Error("Missing catalogue arrays");
  return result;
}

// The generator flattens comments and line breaks. Restore just the four
// documented row shapes whose object members relied on those line breaks.
// Keep all raw bytes intact in the comparisons, including decorators.
const directive =
  "@Remote // oxlint-disable-next-line typescript/require-await -- async keeps a refused or cancelled request a rejection, as Remote callers expect async ";
function member(key, raw) {
  let source = raw.startsWith(directive)
    ? "@Remote async " + raw.slice(directive.length)
    : raw;
  if (
    key === "fileUploads" &&
    /^async upload(Image)?Stream\(request: \{/.test(source)
  )
    source = source.replace(
      / (?=readonly (?:data|signal|mediaType|name)\??:)/g,
      "; ",
    );
  if (key === "fs" && source.startsWith("abstract moveFile("))
    source = source.replace(/ (?=expected(?:Source|Destination)\?:)/g, "; ");
  if (key === "sessions" && source.startsWith("fork(opts: {"))
    source = source.replace(
      / (?=(?:atSeq|increaseTitle|onCreated|allowMigration|origin)\?:)/g,
      "; ",
    );
  const ast = parse("abstract class API {" + source + "}", {
    plugins: ["typescript", "decorators-legacy"],
  }).program.body;
  const rows = ast[0]?.body?.body;
  if (
    ast.length !== 1 ||
    rows?.length !== 1 ||
    rows[0].computed ||
    rows[0].key?.type !== "Identifier" ||
    !["TSDeclareMethod", "ClassProperty"].includes(rows[0].type)
  )
    throw Error("Unexpected signature shape for " + key);
  return { name: rows[0].key.name, property: rows[0].type === "ClassProperty" };
}

/** Parse each member separately from the Python catalogue extractor. */
export function auditSignatures(arrays) {
  const methods = new Map(),
    signatures = [],
    properties = [],
    overloads = [],
    annotated = [];
  for (const { key, methods: entries } of arrays.SERVICE_API) {
    if (
      typeof key !== "string" ||
      !key ||
      methods.has(key) ||
      !Array.isArray(entries)
    )
      throw Error("Invalid or duplicate service key");
    const calls = new Set();
    for (const { signature } of entries) {
      if (typeof signature !== "string" || !signature)
        throw Error("Malformed signature");
      signatures.push([key, signature]);
      const { name, property } = member(key, signature);
      const entry = key + "." + name;
      if (signature.startsWith(directive)) annotated.push(entry);
      if (property) properties.push(entry);
      else if (calls.has(name)) overloads.push(entry);
      else calls.add(name);
    }
    methods.set(key, { methods: [...calls].sort() });
  }
  const summary = {
    services: methods.size,
    signatures: signatures.length,
    properties: properties.length,
    overloads: overloads.length,
    methods: signatures.length - properties.length - overloads.length,
    events: arrays.EVENT_API.length,
    types: arrays.TYPE_API.length,
    signaturesSha256: digest(JSON.stringify(signatures)),
    arraysSha256: digest(JSON.stringify([...names].map((k) => arrays[k]))),
  };
  return {
    summary,
    methods: Object.fromEntries(methods),
    signatures,
    properties,
    overloads,
    annotated,
  };
}

/** Count multiset changes, so an added overload or reordering cannot
 * masquerade as a renamed method. Separate ordered digests retain ordering. */
function delta(before, after) {
  const counts = new Map();
  for (const v of before) counts.set(v, (counts.get(v) ?? 0) + 1);
  let kept = 0;
  for (const v of after)
    if (counts.get(v) > 0) {
      counts.set(v, counts.get(v) - 1);
      kept++;
    }
  return { added: after.length - kept, removed: before.length - kept };
}
export function compareSignatures(before, after) {
  const namesOf = (a) =>
    Object.entries(a.methods).flatMap(([k, v]) =>
      v.methods.map((n) => k + "." + n),
    );
  const raw = (a) => a.signatures.map(([k, s]) => JSON.stringify([k, s]));
  return {
    services: delta(Object.keys(before.methods), Object.keys(after.methods)),
    signatures: delta(raw(before), raw(after)),
    methods: delta(namesOf(before), namesOf(after)),
  };
}
