import { test } from "node:test";
import assert from "node:assert/strict";
import { checkApiSemantics } from "../lib/api-semantics.mjs";
import rules from "../rules/severity.json" with { type: "json" };
import {
  evidenceNote,
  findingExplanation,
} from "../plugin/src/i18n/presentation.mjs";
import { localeStore } from "../plugin/src/i18n/runtime.mjs";
import { responseError } from "../plugin/src/http-errors.mjs";

const version = "0.3.0-rc.2";
const notices = rules.apiSemantics.baselines[version].migrationNotices;
const file = "src/entry.js";

test("only fixed checker explanations change language, keeping rule text and original evidence intact", () => {
  const finding = Object.freeze({
    category: "host-service-missing",
    ruleSource: "default",
    impact: "插件顶层硬依赖在本次运行时面中明确不存在",
    basis: "本次探针明确记录该服务不存在；依赖种类与作用域独立保留",
  });
  const previous = localeStore.preference();
  try {
    for (const locale of ["zh", "en", "ko"]) {
      localeStore.setPreference(locale);
      for (const field of ["impact", "basis"]) {
        const value = findingExplanation(finding, field);
        if (locale === "zh") assert.equal(value, finding[field]);
        else assert.doesNotMatch(value, /\p{Script=Han}/u);
        if (locale === "ko") assert.match(value, /\p{Script=Hangul}/u);
        for (const ruleSource of ["runtime", "rule", undefined]) {
          assert.equal(
            findingExplanation({ ...finding, ruleSource }, field),
            finding[field],
          );
        }
        const raw = "用户备注 " + finding[field];
        assert.equal(
          findingExplanation({ ...finding, [field]: raw }, field),
          raw,
        );
      }
    }
  } finally {
    localeStore.setPreference(previous);
  }
});

test("host denials are localized without reading login or rejection text", async () => {
  const previous = localeStore.preference();
  try {
    for (const language of ["zh", "en", "ko"]) {
      localeStore.setPreference(language);
      for (const [status, body] of [
        [401, "unauthorized"],
        [403, "forbidden"],
        [503, "authentication unavailable"],
      ]) {
        const response = new Response(Buffer.from(body), { status });
        const { message } = await responseError(response);
        assert.equal(response.bodyUsed, false);
        assert(message.startsWith("HTTP " + status));
        assert.doesNotMatch(
          message,
          /Unexpected|JSON|unauthorized|forbidden|authentication unavailable/,
        );
        if (status === 403) assert.match(message, /owner/);
        if (language === "zh") assert.match(message, /\p{Script=Han}/u);
        else {
          assert.doesNotMatch(message, /\p{Script=Han}/u);
          if (language === "ko") assert.match(message, /\p{Script=Hangul}/u);
        }
        const rejected = Response.json(
          { error: "请求未通过宿主身份与同源校验；请重新打开宿主登录页面" },
          { status },
        );
        assert.equal((await responseError(rejected)).message, message);
      }
    }
  } finally {
    localeStore.setPreference(previous);
  }
});

function checkLocales(notes, check) {
  assert(notes.length);
  const previous = localeStore.preference();
  try {
    for (const language of ["zh", "en", "ko"]) {
      localeStore.setPreference(language);
      for (const note of notes) {
        const text = evidenceNote(note);
        if (language === "zh") assert.equal(text, note);
        else {
          assert.doesNotMatch(text, /\p{Script=Han}|\{p\d+\}/u);
          if (language === "ko") assert.match(text, /\p{Script=Hangul}/u);
        }
        if (note.includes(" @ ")) {
          const [, context] = note.match(/：([\w./-]+ @ .+:\d+ \[DSH .+?\])/);
          assert(text.includes(context));
        }
        assert.equal(evidenceNote("用户记录 " + note), "用户记录 " + note);
        check?.(text, note);
      }
    }
  } finally {
    localeStore.setPreference(previous);
  }
}

test("rc.2 localizes every reviewed migration while retaining API, path, line and version", () => {
  const callSites = [
    ...Object.keys(notices),
    "client:timer.setInterval",
    "client:timer.setTimeout",
  ].map((key, index) => {
    const [side, service, method] = key.split(/[:.]/);
    const kind =
      service === "slots"
        ? "legacy-plugin-tab"
        : service === "tools"
          ? "tool-when"
          : "unknown";
    return {
      file,
      line: index + 1,
      sides: [side],
      service,
      method,
      semanticArguments: { kind },
    };
  });
  const { limitations } = checkApiSemantics({ callSites }, rules, version);
  const migration = limitations.filter((note) => note.startsWith("迁移提示："));
  assert.equal(migration.length, 38);
  for (const [key, notice] of Object.entries(notices)) {
    const api = key.split(":")[1];
    assert(
      migration.some(
        (note) =>
          note.startsWith("迁移提示：" + api + " @ ") &&
          note.endsWith(notice.message),
      ),
      api,
    );
  }
  checkLocales(limitations, (text, note) => {
    if (note.includes("settings.plugins.tab"))
      assert(text.includes("settings.plugins.tab"));
    for (const replacement of [
      "plugins.tab",
      "ctx.agents.createFromData()",
      "ctx.deepseekAuth.authorize(request, signal)",
      "connection.admit",
      "getProjectionsFromCache",
      "ToolStep.capture(ctx.tools, agent)",
      "ctx.tools.setRoot(registry)",
      "register(tool, { when })",
      "parentData.fork(childId, { at, meta })",
    ])
      if (note.includes(replacement)) assert(text.includes(replacement));
  });
});

test("configuration, dynamic options and registry notices retain evidence across releases", () => {
  const config = { file: "patch.yml", line: 9, config: "agent-loop.agents" };
  const semanticSites = [
    config,
    { ...config, uncertain: true },
    { event: "agent/request", sides: ["host"], file, line: 7 },
  ];
  const startSession = (fields) => ({
    service: "uiWorkspace",
    method: "startSession",
    file,
    line: 8,
    sides: ["client"],
    semanticArguments: { kind: "options", fields },
  });
  const callSites = [
    { service: "tools", method: "register", file, line: 11, sides: ["host"] },
    startSession({ prompt: { kind: "unknown" } }),
    startSession({ prompt: { kind: "string" } }),
    startSession({
      whenDraftExists: { kind: "string" },
      clearPreviousDraft: { kind: "boolean" },
    }),
  ];
  const notes = [version, "0.3.0-rc.1", "0.3.0"].flatMap(
    (target) =>
      checkApiSemantics({ semanticSites, callSites }, rules, target)
        .limitations,
  );
  for (const prefix of [
    "配置覆盖限制",
    "配置拒绝",
    "配置已弃用",
    "配置语义未审查",
  ])
    assert(notes.some((note) => note.startsWith(prefix)));
  assert(notes.some((note) => note.includes("注册条件未知")));
  checkLocales(notes);
});

test("copy selection notices preserve paths and unknown diagnostics stay verbatim", () => {
  const source = "plugin-a/node_modules/plugin-b@0.1";
  checkLocales(
    [
      "无法确认宿主加载的包路径和版本，未将相同包名的运行状态归给此副本",
      "宿主选用的副本发生变化，差异可能来自插件代码：" + source + " → 未知",
    ],
    (text, note) => {
      if (note.includes(source)) assert(text.includes(source));
    },
  );
  const previous = localeStore.preference();
  try {
    for (const language of ["en", "ko"]) {
      localeStore.setPreference(language);
      const context = "sessions.fork @ 源码/脚本；{p0}.js:12 [DSH 0.3.0-rc.2]";
      const prefix = "迁移提示：" + context + "；";
      const translated = evidenceNote(
        prefix + notices["host:sessions.fork"].message,
      );
      assert(translated.includes(context));
      assert(translated.includes("parentData.fork"));
      for (const raw of [
        "第三方意见",
        "未知",
        "{p1}",
        "自定义文本 " + notices["host:sessions.fork"].message,
      ])
        assert.equal(evidenceNote(prefix + raw), prefix + raw);
    }
  } finally {
    localeStore.setPreference(previous);
  }
});
