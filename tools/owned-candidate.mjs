/** One bounded reader for the candidate used in each isolated host test. */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { readStaticFile } from "../lib/static-input.mjs";
import { prepareOwnedPackageSource } from "./owned-package-source.mjs";

export function verifiedArchive(artifact, expected) {
  if (typeof artifact !== "string" || !artifact.endsWith(".tgz"))
    throw Error("Expected a selected release tgz");
  const bytes = readStaticFile(path.resolve(artifact), 32 * 1024 * 1024);
  if (!bytes.length) throw Error("Empty candidate archive");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (expected !== undefined && expected !== sha256)
    throw Error("Candidate SHA mismatch");
  return { bytes, sha256 };
}

export async function stageOwnedCandidate({
  root,
  exec,
  repo,
  artifact = process.env.DSC_RC2_ARTIFACT,
  expected = process.env.DSC_RC2_ARTIFACT_SHA256,
}) {
  if (artifact) {
    const { bytes } = verifiedArchive(artifact, expected);
    fs.writeFileSync(path.join(root, "candidate.tgz"), bytes, {
      flag: "wx",
      mode: 0o600,
    });
  } else {
    const source = path.join(root, "source");
    prepareOwnedPackageSource(repo, source);
    await exec("npm", [
      "pack",
      "--ignore-scripts=false",
      path.join(source, "plugin"),
      "--silent",
      "--pack-destination",
      root,
    ]);
  }
  const files = fs.readdirSync(root).filter((f) => f.endsWith(".tgz"));
  if (files.length !== 1) throw Error("Expected one candidate tgz");
  const file = path.join(root, files[0]);
  return { file, sha256: verifiedArchive(file, expected).sha256 };
}
