#!/usr/bin/env node
/** Offline provenance and API diff only. Never grants compatibility support. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import semver from "semver";
import { CATALOG_REFERENCES } from "../lib/contracts.mjs";
import { SUPPORTED_PREVIEW_VERSIONS } from "../lib/upgrade-contract.mjs";
import { loadCatalog } from "../lib/catalog.mjs";
import {
  SEMANTIC_VERSIONS,
  validateSemanticBaselines,
} from "../lib/api-semantics.mjs";

const sourcesFor = (version) => ({
  host: semver.gte(version, "0.2.3-alpha.3")
    ? "dsh/node_modules/@deepseek-ai/dsh-cordis-host-runner/lib/types/api-catalog.js"
    : "dsh/node_modules/@deepseek-ai/dsh-tool-cordis/lib/types/api-catalog.js",
  client:
    "dsh/node_modules/@deepseek-ai/dsh-cordis-client-runner/lib/client.js",
});
const BOOT = "dsh/node_modules/@deepseek-ai/dsh-app-boot/package.json";
const JSON_LIMIT = 2 * 1024 * 1024;
const HEADER_LIMIT = 8 * 1024 * 1024;
const ENTRY_LIMIT = 8 * 1024 * 1024;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const record = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const requireThat = (condition, message) => {
  if (!condition) throw new Error(message);
};

// Runtime checks may use a subset of baselines. Repository checks must prove
// every reviewed baseline is present and still matches the source it names.
export function checkSemanticReviews(root = ROOT) {
  const rule = (file) => readJson(path.join(root, "rules", file)).value;
  const rules = rule("severity.json");
  const errors = validateSemanticBaselines(rules);
  requireThat(errors.length === 0, errors.join("; "));
  const baselines = rules.apiSemantics.baselines;
  for (const version of SEMANTIC_VERSIONS) {
    const baseline = baselines[version];
    requireThat(baseline, "Missing semantic baseline: " + version);
    // The first three baselines predate separate migration reviews.
    if (!baseline.migrationNotices) continue;
    const entry = CATALOG_REFERENCES.find((ref) => ref.version === version);
    const catalog = rule(`dsh-${version}-review.json`);
    const filename = `dsh-${version}-semantics-review.json`;
    const review = rule(filename);
    requireThat(
      entry &&
        catalog.dshVersion === version &&
        catalog.catalogue?.sha256 === entry.sha256 &&
        (typeof catalog.semanticReview !== "string" ||
          catalog.semanticReview === filename) &&
        review.dshVersion === version &&
        /^[0-9a-f]{40}$/.test(review.commit) &&
        review.commit === catalog.upstream?.commit &&
        review.sourceTag === catalog.upstream?.tag &&
        review.sourceTag === baseline.sourceTag &&
        review.sourceArchiveSha256 === catalog.upstream?.sourceArchiveSha256 &&
        review.sourceArchiveSha256 === baseline.sourceArchiveSha256 &&
        isDeepStrictEqual(review.sources, baseline.sources) &&
        isDeepStrictEqual(
          review.reviewedContracts,
          baseline.migrationNotices,
        ) &&
        isDeepStrictEqual(
          review.interactionNotices,
          baseline.interactionNotices,
        ),
      "Catalogue and semantic reviews disagree: " + version,
    );
  }
  return Object.keys(baselines);
}

/** Check existing registration/selection wiring only; never admit a candidate. */
export function checkCatalogRegistry(root = ROOT) {
  const versions = CATALOG_REFERENCES.map((entry) => entry.version);
  requireThat(
    versions.length > 0 &&
      new Set(versions).size === versions.length &&
      JSON.stringify([...versions].sort()) ===
        JSON.stringify([...SUPPORTED_PREVIEW_VERSIONS].sort()),
    "Catalogue registry and upgrade version lists differ",
  );
  const entries = CATALOG_REFERENCES.map((entry) => {
    const loaded = loadCatalog(root, entry.version);
    requireThat(
      loaded.evidence.verified &&
        path.basename(loaded.file) === entry.file &&
        loaded.evidence.sha256 === entry.sha256,
      "Registered catalogue selection or digest mismatch: " + entry.version,
    );
    return {
      version: entry.version,
      file: entry.file,
      sha256: entry.sha256,
      verified: true,
    };
  });
  return {
    kind: "plugin-compat-check/catalog-registry-check",
    schemaVersion: 1,
    entries,
    certification: "unchanged",
    scope:
      "Existing pinned bytes and selection wiring only. No new provenance, rule review, host execution or business certification; unregistered candidates remain uncertified.",
  };
}
const sameStat = (a, b) =>
  ["dev", "ino", "size", "mtimeMs", "ctimeMs"].every(
    (key) => a[key] === b[key],
  );

function openRegular(file, limit) {
  requireThat(
    fs.lstatSync(file).isFile(),
    `${file}: expected a regular file (no symlinks)`,
  );
  const fd = fs.openSync(
    file,
    fs.constants.O_RDONLY |
      (fs.constants.O_NOFOLLOW || 0) |
      (fs.constants.O_NONBLOCK || 0),
  );
  try {
    const stat = fs.fstatSync(fd);
    requireThat(
      stat.isFile() && stat.size <= limit,
      `${file}: regular file exceeds size limit`,
    );
    return { fd, stat };
  } catch (error) {
    fs.closeSync(fd);
    throw error;
  }
}

function readJson(file) {
  const { fd, stat } = openRegular(file, JSON_LIMIT);
  try {
    const bytes = Buffer.alloc(stat.size);
    requireThat(
      fs.readSync(fd, bytes, 0, bytes.length, 0) === bytes.length,
      `${file}: truncated read`,
    );
    requireThat(
      sameStat(stat, fs.fstatSync(fd)) && sameStat(stat, fs.statSync(file)),
      `${file}: changed while reading`,
    );
    return {
      value: JSON.parse(bytes.toString("utf8")),
      sha256: sha(bytes),
      path: path.resolve(file),
    };
  } finally {
    fs.closeSync(fd);
  }
}

function validateCatalog(catalog, provenance) {
  requireThat(record(catalog), "Invalid catalogue object");
  if (provenance) {
    requireThat(
      typeof catalog._dshVersion === "string" &&
        semver.valid(catalog._dshVersion) === catalog._dshVersion,
      "Candidate requires an exact valid _dshVersion",
    );
    requireThat(
      record(catalog._source) && record(catalog._sourceSha256),
      "Candidate requires _source and _sourceSha256",
    );
    for (const side of ["host", "client"]) {
      requireThat(
        catalog._source[side] === sourcesFor(catalog._dshVersion)[side],
        `${side}: unexpected source path`,
      );
      requireThat(
        typeof catalog._sourceSha256[side] === "string" &&
          /^[a-f0-9]{64}$/.test(catalog._sourceSha256[side]),
        `${side}: invalid source SHA-256`,
      );
    }
  }
  const normalized = {};
  for (const side of ["host", "client"]) {
    requireThat(
      record(catalog[side]) && Object.keys(catalog[side]).length > 0,
      `${side}: expected nonempty service map`,
    );
    normalized[side] = Object.fromEntries(
      Object.keys(catalog[side])
        .sort()
        .map((service) => {
          const value = catalog[side][service];
          requireThat(
            /^[A-Za-z][\w.]*(?::[\w.]+)*$/.test(service) &&
              record(value) &&
              Object.keys(value).length === 1 &&
              Array.isArray(value.methods),
            `${side}.${service}: invalid service shape`,
          );
          const methods = value.methods;
          requireThat(
            methods.every(
              (method) =>
                typeof method === "string" && /^[A-Za-z_$][\w$]*$/.test(method),
            ) && new Set(methods).size === methods.length,
            `${side}.${service}: invalid or duplicate method names`,
          );
          return [service, { methods: [...methods].sort() }];
        }),
    );
  }
  return normalized;
}

// Bound every entry the Python extractor reads before starting it. The extractor
// also checks packed entries, byte boundaries, and optional ASAR integrity hashes.
function inspectAsar(file, version) {
  const { fd, stat } = openRegular(file, 4 * 1024 ** 3);
  try {
    const prefix = Buffer.alloc(16);
    requireThat(
      fs.readSync(fd, prefix, 0, 16, 0) === 16,
      "Truncated ASAR header",
    );
    const headerSize = prefix.readUInt32LE(4),
      jsonSize = prefix.readUInt32LE(12);
    requireThat(
      prefix.readUInt32LE(0) === 4 &&
        headerSize >= 8 &&
        headerSize <= HEADER_LIMIT &&
        jsonSize <= headerSize - 8 &&
        8 + headerSize <= stat.size,
      "Invalid or oversized ASAR header",
    );
    const bytes = Buffer.alloc(jsonSize);
    requireThat(
      fs.readSync(fd, bytes, 0, jsonSize, 16) === jsonSize,
      "Truncated ASAR directory",
    );
    const header = JSON.parse(bytes.toString("utf8"));
    for (const logical of [...Object.values(sourcesFor(version)), BOOT]) {
      let node = header;
      for (const part of logical.split("/")) {
        requireThat(
          record(node) && record(node.files) && Object.hasOwn(node.files, part),
          `Missing ASAR source ${logical}`,
        );
        node = node.files[part];
      }
      requireThat(
        record(node) &&
          !node.unpacked &&
          !Object.hasOwn(node, "link") &&
          !Object.hasOwn(node, "files"),
        `Unsupported ASAR source ${logical}`,
      );
      const offset =
        typeof node.offset === "string" && /^\d+$/.test(node.offset)
          ? Number(node.offset)
          : NaN;
      const size = node.size;
      requireThat(
        Number.isSafeInteger(offset) &&
          offset >= 0 &&
          Number.isSafeInteger(size) &&
          size >= 0 &&
          size <= ENTRY_LIMIT &&
          8 + headerSize + offset + size <= stat.size,
        `Invalid, oversized or out-of-bounds ASAR source ${logical}`,
      );
    }
    requireThat(
      sameStat(stat, fs.fstatSync(fd)),
      "ASAR changed while inspecting",
    );
    return stat;
  } finally {
    fs.closeSync(fd);
  }
}

function diffSide(before, candidate) {
  const oldNames = Object.keys(before),
    newNames = Object.keys(candidate);
  const methodsAdded = [],
    methodsRemoved = [];
  for (const service of [...new Set([...oldNames, ...newNames])].sort()) {
    const oldMethods = before[service]?.methods || [],
      newMethods = candidate[service]?.methods || [];
    for (const method of newMethods)
      if (!oldMethods.includes(method)) methodsAdded.push({ service, method });
    for (const method of oldMethods)
      if (!newMethods.includes(method))
        methodsRemoved.push({ service, method });
  }
  return {
    servicesAdded: newNames.filter((name) => !Object.hasOwn(before, name)),
    servicesRemoved: oldNames.filter((name) => !Object.hasOwn(candidate, name)),
    methodsAdded,
    methodsRemoved,
  };
}

function review(options) {
  const before = readJson(options.before),
    candidate = readJson(options.candidate);
  const oldApi = validateCatalog(before.value, false),
    newApi = validateCatalog(candidate.value, true);
  const asar = path.resolve(options.asar),
    original = inspectAsar(asar, candidate.value._dshVersion);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-catalog-review-"));
  try {
    fs.chmodSync(scratch, 0o700);
    const extractedPath = path.join(scratch, "extracted.json");
    const extractor = fileURLToPath(
      new URL("./catalog/extract-host-api.py", import.meta.url),
    );
    const child = spawnSync("python3", ["-I", extractor, asar, extractedPath], {
      encoding: "utf8",
      timeout: 10000,
      killSignal: "SIGKILL",
      maxBuffer: 1024 * 1024,
    });
    requireThat(
      !child.error && child.status === 0,
      `ASAR extraction failed: ${child.error?.code || child.signal || (child.stderr || child.stdout || `exit ${child.status}`).trim().slice(0, 1500)}`,
    );
    requireThat(
      sameStat(original, fs.lstatSync(asar)),
      "ASAR changed during extraction",
    );
    const actual = readJson(extractedPath).value;
    const actualApi = validateCatalog(actual, true);
    requireThat(
      candidate.value._dshVersion === actual._dshVersion,
      "Candidate DSH version does not match ASAR",
    );
    for (const side of ["host", "client"]) {
      requireThat(
        candidate.value._sourceSha256[side] === actual._sourceSha256[side],
        `${side}: candidate source SHA-256 does not match ASAR`,
      );
      requireThat(
        JSON.stringify(newApi[side]) === JSON.stringify(actualApi[side]),
        `${side}: candidate API contents do not match ASAR extraction`,
      );
    }
    const identity = ({ value, ...rest }) => ({
      ...rest,
      dshVersion: value._dshVersion ?? null,
    });
    return {
      kind: "plugin-compat-check/catalog-review",
      schemaVersion: 1,
      sourceVerified: true,
      before: identity(before),
      candidate: identity(candidate),
      source: { asar, paths: actual._source, sha256: actual._sourceSha256 },
      diff: {
        host: diffSide(oldApi.host, newApi.host),
        client: diffSide(oldApi.client, newApi.client),
      },
      semanticReview: "pending",
      integrationAcceptance: "pending",
      certification: "not-granted",
    };
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

function main() {
  const args = process.argv.slice(2),
    options = {},
    json = args.includes("--json");
  try {
    if (args.includes("--check-registry")) {
      requireThat(
        args.length === (json ? 2 : 1) &&
          args.every((flag) => ["--check-registry", "--json"].includes(flag)) &&
          new Set(args).size === args.length,
        "Usage: node tools/catalog-review.mjs --check-registry [--json]",
      );
      const result = checkCatalogRegistry();
      result.semanticVersions = checkSemanticReviews();
      console.log(
        json
          ? JSON.stringify(result, null, 2)
          : `Checked ${result.entries.length} registered exact catalogues and ${result.semanticVersions.length} semantic baselines; certification unchanged. New versions still require source, rule and real-host acceptance.`,
      );
      return;
    }
    for (let i = 0; i < args.length; i++) {
      const flag = args[i];
      if (flag === "--json") {
        requireThat(!options.json, "Duplicate --json");
        options.json = true;
        continue;
      }
      requireThat(
        ["--before", "--candidate", "--asar"].includes(flag),
        `Unknown argument: ${flag}`,
      );
      const key = flag.slice(2);
      requireThat(
        !options[key] && args[i + 1] && !args[i + 1].startsWith("--"),
        `Missing or duplicate ${flag}`,
      );
      options[key] = args[++i];
    }
    requireThat(
      options.before && options.candidate && options.asar,
      "Usage: node tools/catalog-review.mjs --before <catalog.json> --candidate <candidate.json> --asar <app.asar> [--json]",
    );
    const result = review(options);
    if (json) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(
        `Source verified: ${result.candidate.dshVersion}; candidate SHA-256 ${result.candidate.sha256}`,
      );
      console.log(JSON.stringify(result.diff, null, 2));
      console.log(
        "Semantic review: pending; integration acceptance: pending; compatibility certification: not granted. Exit 0 verifies provenance and diff only.",
      );
    }
  } catch (error) {
    const result = {
      kind: "plugin-compat-check/catalog-review",
      schemaVersion: 1,
      sourceVerified: false,
      error: String(error.message),
      certification: "not-granted",
    };
    if (json) console.log(JSON.stringify(result, null, 2));
    else console.error(`Cannot review catalogue: ${result.error}`);
    process.exitCode = 3;
  }
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main();
