/** Controlled actual-browser history acceptance; only owned profile/fixtures. */
import fs from "node:fs";
import path from "node:path";

// Only carry a known category out of the browser. The host error can contain
// a stack trace, local paths, or text from a private report.
async function snapshotConflict(chrome, requestId) {
  try {
    const response = await chrome.send("Network.getResponseBody", {
      requestId,
    });
    const { error } = JSON.parse(
      response.base64Encoded
        ? Buffer.from(response.body, "base64").toString()
        : response.body,
    );
    const firstLine = error.split("\n", 1)[0].replace(/^Error: /, "");
    switch (firstLine) {
      case "报告已变化，请重新检查后保存快照":
        return "stale-report";
      case "Stale or unloaded history operation / 过期":
        return "stale-commit";
      case "历史操作已取消或超时":
        return "cancelled-or-timeout";
      case "插件已卸载":
        return "unloaded";
    }
  } catch {
    /* The response may have expired from the browser buffer. */
  }
  return "unknown";
}

/** One deadline covers focus, the controlled input, one click, its POST and the rendered result. */
export async function saveHistorySnapshot(
  chrome,
  evalx,
  poll,
  label,
  expected,
) {
  const target = JSON.stringify(label);
  const controls = `
    const visible = el => el.getClientRects().length && !el.closest('[inert]');
    const field = [...document.querySelectorAll('input[aria-label="快照备注"]')].find(visible);
    const button = [...(field?.parentElement.querySelectorAll('button') || [])]
      .find(b => visible(b) && b.innerText === '保存当前报告快照');
    const enabled = el => !!el && !el.matches(':disabled,[aria-disabled="true"]');
    const editable = enabled(field) && !field.readOnly;`;
  const evidence = {
    focused: false,
    matched: false,
    enabled: false,
    clicked: false,
    requests: 0,
    payloadMatched: false,
    reportMatched: false,
    status: null,
    finished: false,
    failed: false,
    listed: false,
  };
  let cursor, requestId;
  const message = "Explicit snapshot was not listed";
  try {
    await poll(async () => {
      if (!evidence.focused) {
        evidence.focused = await evalx(`(() => {${controls}
          if (!editable) return false;
          field.focus();
          field.select();
          return document.activeElement === field && field.selectionStart === 0 &&
            field.selectionEnd === field.value.length;
        })()`);
        if (!evidence.focused) return false;
        await chrome.send("Input.insertText", { text: label });
        return false;
      }
      if (!evidence.clicked) {
        // Input.insertText can complete before React updates the handler or clears busy.
        // Confirm a stable value over two observations, then recheck and click atomically.
        const readyToSave = evidence.matched && evidence.enabled;
        if (readyToSave) {
          const meta = await evalx(
            `fetch('/plugin-compat-check/report?metadata=1',{headers:{'X-DSH-Compat-Request':'1'}}).then(r=>r.ok?r.json():null)`,
          );
          if (!meta?.ok || meta.kind !== "plugin-compat-check/report-metadata")
            throw Error(message);
          if (
            meta.cache?.refreshing ||
            meta.cache?.stale ||
            meta.cache?.refreshError ||
            !expected.computedAt ||
            meta.computedAt !== expected.computedAt ||
            !expected.reviews?.contextToken ||
            meta.reviewsContextToken !== expected.reviews.contextToken
          )
            return false;
        }
        cursor = chrome.events.length;
        const state = await evalx(`(() => {${controls}
          const matched = editable && field.value === ${target};
          const ready = enabled(button);
          const report = [...document.querySelectorAll('.compat-report-meta')].find(visible);
          const current = report?.innerText.includes(${JSON.stringify("报告时间：" + expected.computedAt)});
          const clicked = matched && ready && ${readyToSave} && !!current;
          if (clicked) button.click();
          return {matched, enabled: ready, clicked};
        })()`);
        if (!state) throw Error(message);
        evidence.matched = state.matched === true;
        evidence.enabled = state.enabled === true;
        evidence.clicked = state.clicked === true;
        return false;
      }
      for (; cursor < chrome.events.length; cursor++) {
        const { method, params } = chrome.events[cursor];
        if (
          method === "Network.requestWillBeSent" &&
          params.request.method === "POST" &&
          new URL(params.request.url).pathname ===
            "/plugin-compat-check/history"
        ) {
          if (++evidence.requests !== 1) throw Error(message);
          requestId = params.requestId;
          const postData =
            params.request.postData ??
            (await chrome.send("Network.getRequestPostData", { requestId }))
              .postData;
          const body = JSON.parse(postData);
          evidence.payloadMatched =
            body.action === "snapshot-save" && body.label === label;
          evidence.reportMatched =
            body.computedAt === expected.computedAt &&
            body.contextToken === expected.reviews.contextToken;
          if (!evidence.payloadMatched || !evidence.reportMatched)
            throw Error(message);
        }
        if (!requestId || params?.requestId !== requestId) continue;
        if (method === "Network.responseReceived") {
          evidence.status = params.response.status;
          if (![200, 409].includes(evidence.status)) throw Error(message);
        }
        if (method === "Network.loadingFailed") {
          evidence.failed = true;
          throw Error(message);
        }
        if (method === "Network.loadingFinished") evidence.finished = true;
      }
      if (evidence.finished && evidence.status === 409) {
        evidence.conflict = await snapshotConflict(chrome, requestId);
        throw Error(message);
      }
      if (!evidence.finished || evidence.status !== 200) return false;
      evidence.listed =
        await evalx(`[...document.querySelectorAll('article')].some(a =>
        a.getClientRects().length && a.innerText.includes(${target}) &&
        [...a.querySelectorAll('button')].some(b => b.innerText === '查看快照' && !b.disabled))`);
      return evidence.listed;
    }, message);
  } catch {
    // Do not echo request URLs, JSON, DOM text or a native JSON parser's input excerpt.
    throw Error(`${message}: ${JSON.stringify(evidence)}`);
  }
  return evidence;
}

export async function verifyLocalHistory({
  chrome,
  evalx,
  poll,
  profile,
  uploadDir,
  screenshotDir,
}) {
  const requireTrue = (condition, message) => {
    if (!condition) throw Error(message);
  };
  const baselineDir = path.join(
    path.dirname(path.dirname(profile)),
    "dsh-plugin-compat-check",
  );
  const baseline = () =>
    fs.existsSync(baselineDir)
      ? fs
          .readdirSync(baselineDir)
          .filter((n) => n.startsWith("baseline."))
          .sort()
          .map((n) => [n, fs.readFileSync(path.join(baselineDir, n), "utf8")])
      : [];
  await evalx(`document.querySelector('[aria-label="展开高级工具"]')?.click()`);
  const beforeBaseline = baseline();
  const read = () =>
    evalx(
      `fetch('/plugin-compat-check/report',{headers:{'X-DSH-Compat-Request':'1'}}).then(r=>r.json())`,
    );
  const before = await read();
  const click = async (label) => {
    await evalx(
      `[...document.querySelectorAll('button')].find(b=>b.innerText===${JSON.stringify(label)}).click()`,
    );
  };
  const field = (label) => `document.querySelector('[aria-label="${label}"]')`;
  const select = async (label, value) => {
    await evalx(
      `(()=>{const select=${field(label)};select.value=${JSON.stringify(value)};select.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
  };
  const upload = async (label, data, name) => {
    const cursor = chrome.events.length;
    // Import fixtures are not profile inputs. Keep them away from host watchers.
    const file = path.join(uploadDir, name);
    fs.writeFileSync(file, JSON.stringify(data) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    try {
      const document = await chrome.send("DOM.getDocument", {});
      const node = await chrome.send("DOM.querySelector", {
        nodeId: document.root.nodeId,
        selector: `input[aria-label="${label}"]`,
      });
      await chrome.send("DOM.setFileInputFiles", {
        nodeId: node.nodeId,
        files: [file],
      });
      await poll(() => {
        const request = chrome.events
          .slice(cursor)
          .find(
            (e) =>
              e.method === "Network.requestWillBeSent" &&
              e.params?.request?.url?.includes("/plugin-compat-check/history"),
          );
        if (!request) return false;
        return chrome.events
          .slice(cursor)
          .some(
            (e) =>
              e.method === "Network.loadingFinished" &&
              e.params.requestId === request.params.requestId,
          );
      }, "History import did not finish its authenticated request");
    } finally {
      fs.rmSync(file, { force: true });
    }
  };
  requireTrue(
    !chrome.events.some(
      (e) =>
        e.method === "Network.requestWillBeSent" &&
        e.params?.request?.url?.includes("/plugin-compat-check/history"),
    ),
    "History requested without an explicit action",
  );
  await evalx(
    `document.querySelector('[aria-label="展开人工处置记录管理"]').scrollIntoView({block:'center'});document.querySelector('[aria-label="展开人工处置记录管理"]').click()`,
  );
  await click("加载处置容量与归档");
  await poll(
    () =>
      evalx(
        `!![...document.querySelectorAll('button')].find(b=>b.innerText==='预览导出活动处置')`,
      ),
    "Review management did not load",
  );
  await click("预览导出活动处置");
  await poll(
    () => evalx(`!!${field("历史JSON导出预览")}`),
    "Active export preview missing",
  );
  const exported = JSON.parse(
    await evalx(`${field("历史JSON导出预览")}.value`),
  );
  requireTrue(
    exported.document.records.length > 0,
    "Owned review fixture has no saved record",
  );
  await click("关闭导出预览");
  await click("归档全部处置");
  requireTrue(
    (await read()).reviews.items.some(
      (i) => i.status === "reviewed" || i.status === "needs-review",
    ) || exported.document.records.length > 0,
    "Unexpected pre-archive state",
  );
  await click("确认归档或移除");
  await poll(
    async () => !(await read()).reviews.items.some((i) => i.record),
    "Archive failed to free active status",
  );
  await poll(
    () =>
      evalx(
        `!![...document.querySelectorAll('button')].find(b=>b.innerText==='查看或恢复为参考')`,
      ),
    "Archive listing missing",
  );
  await click("查看或恢复为参考");
  await poll(
    () =>
      evalx(
        `document.body.innerText.includes('历史处置参考（不是当前已复核）')`,
      ),
    "Reference-only view missing",
  );
  await upload(
    "导入处置归档（仅参考）",
    exported,
    ".owned-review-history.json",
  );
  await poll(
    () => evalx(`${field("导入处置归档（仅参考）")}.value===''`),
    "Archive import did not finish",
  );
  requireTrue(
    !(await read()).reviews.items.some((i) => i.record),
    "Import promoted old reviewed status",
  );
  await evalx(
    `document.querySelector('[aria-label="展开本地历史报告与趋势"]').scrollIntoView({block:'center'});document.querySelector('[aria-label="展开本地历史报告与趋势"]').click()`,
  );
  const snapshotSaves = [];
  for (const label of ["owned-before", "owned-after"])
    snapshotSaves.push(
      await saveHistorySnapshot(chrome, evalx, poll, label, before),
    );
  const options = await evalx(
      `[...${field("对照起点快照")}.options].filter(o=>o.value).map(o=>({id:o.value,label:o.textContent}))`,
    ),
    a = options.find((o) => o.label.includes("owned-before")),
    b = options.find((o) => o.label.includes("owned-after"));
  await select("对照起点快照", a.id);
  await select("对照终点快照", b.id);
  await click("对照两份历史报告");
  await poll(
    () =>
      evalx(
        `document.body.innerText.includes('仅为相同判定身份的历史静态/观测报告差分')`,
      ),
    "Comparable history diff missing",
  );
  await evalx(
    `[...document.querySelectorAll('article')].find(a=>a.innerText.includes('owned-before')&&a.innerText.includes('查看快照')).querySelector('button').click()`,
  );
  await poll(
    () => evalx(`document.body.innerText.includes('历史报告明细')`),
    "Historical report view missing",
  );
  await click("预览导出历史快照");
  await poll(
    () => evalx(`!!${field("历史JSON导出预览")}`),
    "Snapshot export preview missing",
  );
  const snapshot = JSON.parse(
    await evalx(`${field("历史JSON导出预览")}.value`),
  );
  requireTrue(
    JSON.stringify(snapshot.report) === JSON.stringify(before.report),
    "Saved snapshot lost original report",
  );
  await click("关闭导出预览");
  const different = structuredClone(snapshot);
  different.label = "owned-different-rules";
  different.identity.rulesSha256 = "e".repeat(64);
  await upload(
    "导入历史快照（不认证当前）",
    different,
    ".owned-report-history.json",
  );
  await poll(
    () =>
      evalx(
        `[...${field("对照终点快照")}.options].some(o=>o.textContent.includes('owned-different-rules'))`,
      ),
    "Snapshot import missing",
  );
  const other = await evalx(
    `[...${field("对照终点快照")}.options].find(o=>o.textContent.includes('owned-different-rules')).value`,
  );
  await select("对照终点快照", other);
  await click("对照两份历史报告");
  await poll(
    () =>
      evalx(
        `document.body.innerText.includes('仅可并列阅读，不判断改善或恶化')`,
      ),
    "Mismatched criteria were presented as a trend",
  );
  if (screenshotDir) {
    fs.mkdirSync(screenshotDir, { recursive: true });
    await evalx(`${field("对照终点快照")}.scrollIntoView({block:'center'})`);
    const shot = await chrome.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(
      path.join(screenshotDir, "local-history.png"),
      Buffer.from(shot.data, "base64"),
    );
  }
  await evalx(
    `[...document.querySelectorAll('article')].find(a=>a.innerText.includes('owned-different-rules')&&a.innerText.includes('移除快照')).querySelectorAll('button')[1].click()`,
  );
  await click("确认移除快照");
  await poll(
    () =>
      evalx(
        `![...${field("对照终点快照")}.options].some(o=>o.textContent.includes('owned-different-rules'))`,
      ),
    "Explicit snapshot delete failed",
  );
  requireTrue(
    JSON.stringify((await read()).report) === JSON.stringify(before.report),
    "History operations changed original report",
  );
  requireTrue(
    JSON.stringify(baseline()) === JSON.stringify(beforeBaseline),
    "History operations advanced baseline bytes",
  );
  return {
    realBrowser: true,
    explicitSnapshotSave: true,
    snapshotSaves,
    archiveCapacityFreed: true,
    referenceImportOnly: true,
    fullExportPreview: true,
    comparison: true,
    criteriaMismatchNeutral: true,
    explicitDelete: true,
    originalReportAndBaselineUnchanged: true,
  };
}
