import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { writePrivateFile } from "./private-output.mjs";
import { diffAgainstBaseline, badgeFor } from "./baseline.mjs";
import { TOOL_VERSION } from "./version.mjs";
import { acquireStateLock, stateDirectory } from "./state-lock.mjs";
import { readStaticFile } from "./static-input.mjs";
import { baselineProfileId } from "./profile-identity.mjs";
import { validateBaseline } from "./contracts.mjs";

export const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function baselineIdentity(nm, mode, rules, catalog) {
  const profileId = baselineProfileId(nm);
  return {
    profileId,
    mode,
    toolVersion: TOOL_VERSION,
    rulesDigest: digest(rules),
    catalogDigest: digest(catalog),
  };
}
export function baselinePath(nm, mode = "catalogue", profile = null) {
  const home = process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
  const parts = path.resolve(nm).split(path.sep),
    i = parts.lastIndexOf("profiles");
  const key = (
    profile ||
    (i >= 0 ? parts[i + 1] : "unknown") ||
    "unknown"
  ).replace(/[^\w.-]/g, "_");
  const canonical = baselineProfileId(nm);
  return path.join(
    home,
    "dsh-plugin-compat-check",
    `baseline.${key}.${digest(canonical).slice(0, 12)}.${mode}.json`,
  );
}
export function readBaseline(file) {
  try {
    stateDirectory(path.dirname(file));
    const prev = JSON.parse(
      readStaticFile(file, 8 * 1024 * 1024).toString("utf8"),
    );
    if (validateBaseline(prev).length)
      throw new Error("Invalid baseline structure");
    return {
      prev,
      note: null,
      status: "valid",
    };
  } catch (error) {
    if (error.code === "ENOENT")
      return {
        prev: null,
        note: "尚无可比较的历史记录",
        status: "missing",
      };
    return {
      prev: null,
      status: "unavailable",
      note:
        "基线格式不支持、损坏或不可安全读取，已保留原件；请人工核实或恢复可信备份后重试，本次不比较或覆盖" +
        (error.code === "STATE_LOCK_UNSAFE" ? "；" + error.message : ""),
    };
  }
}
/** Atomic replace never follows an existing output-file symlink. */
export function writeBaseline(file, snapshot) {
  try {
    stateDirectory(path.dirname(file), { create: true });
    writePrivateFile(file, JSON.stringify(snapshot, null, 2) + "\n");
    return null;
  } catch (error) {
    return `基线写不进去（${error.message}）`;
  }
}

/** Serialize read/compare/replace across processes. Busy locks never overwrite newer state. */
export function baselineTransaction(
  file,
  snapshot,
  { advance = true, skipReason = null } = {},
) {
  let heldLock = null;
  const lock = file + ".lock";
  try {
    heldLock = acquireStateLock(lock);
    if (validateBaseline(snapshot).length)
      throw new Error("新基线结构无效，未写入；保留原状态");
    const { prev, note, status } = readBaseline(file),
      diff = diffAgainstBaseline(prev, snapshot);
    if (status === "unavailable") diff.reason = note;
    const out = { file, note, diff, badge: badgeFor(diff), wrote: false };
    if (status === "unavailable") {
      out.writeError = note;
      return out;
    }
    if (advance) {
      const error = writeBaseline(file, snapshot);
      if (error) {
        out.writeError = error;
        out.note = [note, error].filter(Boolean).join("；");
      } else {
        out.wrote = true;
        if (status === "missing")
          out.note = "尚无可比较的历史记录；已保存本次检查，后续可用于比较。";
      }
    } else {
      const reason =
        skipReason === "incomplete"
          ? "本次检查覆盖不完整"
          : skipReason === "preview"
            ? "当前为预览检查"
            : "本次未满足保存条件";
      out.note =
        status === "missing"
          ? `尚无可比较的历史记录。${reason}，暂不建立对比记录。`
          : `${reason}，保留已有对比记录。`;
    }
    return out;
  } catch (error) {
    return {
      file,
      note: "基线不可用，本次不比较",
      diff: null,
      badge: badgeFor(null),
      wrote: false,
      writeError:
        error.code === "EEXIST"
          ? `另一个进程正在更新基线或锁已遗留；本次保留上次状态。可用对应源码仓库的 bin/recover-lock.mjs 检查 ${lock}`
          : error.message,
    };
  } finally {
    heldLock?.release();
  }
}
