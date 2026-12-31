import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createOwnedLiveHost, poll } from "./owned-live-host.mjs";
import { stageOwnedCandidate } from "./owned-candidate.mjs";
import { installRc3Fixture } from "./rc3-fixture.mjs";
import { configureChineseBrowser } from "./browser-session.mjs";
import { measureContrast, press } from "./ui-accessibility.mjs";

const owned = createOwnedLiveHost();
const result = {};
try {
  assert(process.env.DSC_RC2_ARTIFACT);
  assert.match(process.env.DSC_RC2_ARTIFACT_SHA256 ?? "", /^[a-f0-9]{64}$/);
  result.carrier = owned.bootDriver().env.ELECTRON_RUN_AS_NODE
    ? "desktop"
    : "npm";
  const name = "nav401";
  const version = (await owned.exec("dsh", ["--version"]))
    .trim()
    .split("\n")
    .at(-1);
  const expected = process.argv[2] ?? "0.4.0-rc.1";
  assert(["0.4.0-rc.1", "0.4.0-rc.2"].includes(expected));
  assert.equal(version, expected);
  result.version = version;
  const candidate = await stageOwnedCandidate(owned);
  result.sha256 = candidate.sha256;
  const profile = await owned.init(name);
  await owned.exec("dsh", [
    "plugin",
    "--profile",
    name,
    "add",
    "file:" + candidate.file,
  ]);
  installRc3Fixture(profile, { registry: true, dsh: version });
  fs.appendFileSync(
    path.join(profile, "cordis.patch.yml"),
    `
- insert:
    - id: nav-connectors
      name: '@deepseek-ai/dsh-client-ui-connectors'
    - id: mcp-server-owned
      name: '@deepseek-ai/dsh-mcp-manager/server'
      disabled: true
      config:
        serverName: owned
        transport: streamable-http
        url: http://127.0.0.1:1/mcp
`,
  );
  const host = await owned.boot(name);
  assert(host.url, "host did not start");
  const chrome = await owned.openChrome(
    process.env.DSC_CHROME ||
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  );
  await configureChineseBrowser(chrome);
  const size = (width, height) =>
    chrome.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
  await size(1280, 720);
  await chrome.send("Runtime.enable");
  await chrome.send("Page.enable");
  await chrome.send("Page.navigate", { url: host.url });
  const evaluate = async (expression) => {
    const value = await chrome.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (value.exceptionDetails)
      throw Error(
        value.exceptionDetails.exception?.description || "Evaluation failed",
      );
    return value.result?.value;
  };
  const wait = (expr, label) =>
    poll(() => evaluate("Boolean(" + expr + ")"), label);
  const button = (label) =>
    `[...document.querySelectorAll('button,[role=tab]')].find(e=>e.innerText===${JSON.stringify(label)})`;
  await wait(button("继续"), "welcome");
  await evaluate(button("继续") + ".click()");
  await wait("window.__DSC_RC3__", "bridge");
  await evaluate(`document.querySelector('button[aria-label="插件"]').click()`);
  await wait('document.querySelector("[data-plugin-panel]")', "plugin manager");
  const query = (selector) =>
    `document.querySelector(${JSON.stringify(selector)})`;
  const layout = version === "0.4.0-rc.2";
  const pointer = async (selector) => {
    const coords = await poll(
      () =>
        evaluate(`(()=>{
      const el=document.querySelector(${JSON.stringify(selector)});
      if(!el) return null;
      const r=el.getBoundingClientRect(), x=r.x+r.width/2,y=r.y+r.height/2;
      return el.contains(document.elementFromPoint(x,y)) ? {x,y} : null;
    })()`),
      "obscured " + selector,
    );
    for (const type of ["mousePressed", "mouseReleased"])
      await chrome.send("Input.dispatchMouseEvent", {
        type,
        ...coords,
        button: "left",
        clickCount: 1,
      });
  };
  const toggle = async () => {
    const selector = "[data-sidebar-toggle]";
    const before = await evaluate(query(selector) + ".ariaLabel");
    await pointer(selector);
    await wait(
      query(selector) + ".ariaLabel!==" + JSON.stringify(before),
      "sidebar toggle",
    );
  };
  if (layout) {
    await toggle();
    await toggle();
  }
  const search = query("[data-plugin-panel] [role=searchbox]");
  const list = query("[data-plugin-scroll-list]");
  await wait(
    `${search} && !${search}.disabled && ${list}?.scrollHeight>${list}.clientHeight`,
    "scrollable plugin rail",
  );
  const top = await evaluate(search + ".getBoundingClientRect().top");
  await evaluate(list + ".scrollTop=500");
  await wait(list + ".scrollTop>0", "scroll rail");
  assert.equal(await evaluate(search + ".getBoundingClientRect().top"), top);
  await wait(
    `(()=>{const el=${search};el.focus();return document.activeElement===el})()`,
    "focus search",
  );
  await chrome.send("Input.insertText", { text: "zzznomatch401" });
  await wait(
    `${search}.value==="zzznomatch401" && ${list}.querySelector("[role=status]")`,
    "filter items",
  );
  for (const type of ["keyDown", "keyUp"])
    await chrome.send("Input.dispatchKeyEvent", {
      type,
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    });
  await wait(
    `${search}.value===''&&document.activeElement===${search}`,
    "clear search and retain focus",
  );
  result.fixedSearch = true;
  const click = async (selector) => {
    const el = query(selector);
    await wait(el, selector);
    if (layout) {
      await evaluate(
        el + '.scrollIntoView({block:"center",behavior:"instant"})',
      );
      await pointer(selector);
    } else await evaluate(el + ".click()");
  };
  const owner = async (selector, pkg) => {
    const page = `document.querySelector(${JSON.stringify(selector)})`;
    await wait(page, selector);
    await wait(
      `${page}?.querySelector('[data-compat-detail-badge="${pkg}"]')`,
      "badge " + selector,
    );
    await evaluate(
      `${page}.querySelector("div.dsc-ui")?.scrollIntoView({block:"center"})`,
    );
    await wait(
      `${page}?.querySelector('[data-compat-detail="${pkg}"]')`,
      "detail " + selector,
    );
  };
  const item = async () => {
    await click('[data-plugin-item="@label/healthy"] button');
    await owner(
      '[data-plugin-item-detail="@label/healthy"]',
      "@acceptance/rc3",
    );
  };
  await item();
  const box = await evaluate(
    `[${search}.getBoundingClientRect().right,${query("[data-plugin-item-detail]")}.getBoundingClientRect().left]`,
  );
  assert(box[0] <= box[1], "detail must be beside search");
  for (const [label, selector] of [
    ["飞书", '[data-connector-detail="feishu"]'],
    ["owned", '[data-custom-server-page="owned"]'],
  ]) {
    await click(`[data-mine-group="connectors"] button[aria-label="${label}"]`);
    await wait(query(selector), selector);
    await wait(
      "!document.querySelector('[data-plugin-item-detail]')",
      "previous detail retired",
    );
    assert.equal(
      await evaluate(
        `document.querySelectorAll('[data-plugin-section-detail] :is([data-compat-detail],[data-compat-detail-badge])').length`,
      ),
      0,
    );
  }
  await item();
  const pkg = "dsh-plugin-compat-check";
  await click('[data-plugin-package="dsh-plugin-compat-check"] button');
  await owner('[data-plugin-detail="dsh-plugin-compat-check"]', pkg);
  await click('[data-plugin-package="@acceptance/rc3"] button');
  await click(
    '[data-plugin-row$="acceptance-rc3"] button[type="button"]:not([role="switch"])',
  );
  await owner(
    '[data-plugin-row-detail="@acceptance/rc3#acceptance-rc3"]',
    "@acceptance/rc3",
  );
  result.ownership = [
    "item",
    "connector",
    "disabled-mcp",
    "item",
    "bundle",
    "row",
  ];
  await evaluate(button("兼容性") + ".click()");
  await wait(query(".compat-toolbar input"), "compatibility");
  const exercise = async (state) => {
    await wait(
      `(()=>{const p=document.querySelector('.compat-page');return p?.clientWidth>0 && p.scrollWidth<=p.clientWidth+1})()`,
      state,
    );
    await evaluate(
      "document.querySelector('.compat-toolbar input').scrollIntoView({block:'start',behavior:'instant'})",
    );
    const nav = (key) => '[data-compat-view="' + key + '"]';
    await pointer(nav("history"));
    await wait(
      query(nav("history")) + '.ariaPressed==="true"',
      "history click " + state,
    );
    await evaluate(query(nav("report")) + ".focus()");
    await press(chrome, "Enter");
    await wait(
      query(nav("report")) +
        '.ariaPressed==="true" && document.activeElement===' +
        query(nav("report")),
      "report Enter " + state,
    );
    await pointer(nav("report"));
    await press(chrome, "Tab");
    await wait(
      "document.activeElement===" + query(nav("upgrade")),
      "next tab " + state,
    );
    result.layouts.push(state);
  };
  if (layout) {
    result.layouts = [];
    await toggle();
    await exercise("sidebar toggled");
    await toggle();
    await exercise("sidebar restored");
    const full = await chrome.send("Runtime.evaluate", {
      expression: "document.documentElement.requestFullscreen()",
      userGesture: true,
      awaitPromise: true,
    });
    assert(!full.exceptionDetails, "fullscreen denied");
    await wait("document.fullscreenElement", "fullscreen");
    await exercise("fullscreen");
    await evaluate("document.exitFullscreen()");
    await wait("!document.fullscreenElement", "exit fullscreen");
  }
  const contrast = async (theme) => {
    await evaluate(
      `(()=>{const e=document.documentElement;e.classList.remove('light','dark');e.classList.add('${theme}');e.dataset.theme='${theme}';document.querySelector('.compat-toolbar input').focus()})()`,
    );
    await wait(
      `document.querySelector('.compat-primary')?.closest('.dsc-ui')?.dataset.theme==='${theme}'`,
      theme,
    );
    await press(chrome, "Tab");
    assert(
      await evaluate(
        `!!document.activeElement.closest('.compat-toolbar') && !document.activeElement.matches('input')`,
      ),
      "keyboard focus",
    );
    await poll(async () => {
      const c = await evaluate(`(${measureContrast})()`);
      result[theme] = c;
      return (
        c.count >= 8 &&
        c.minText >= 4.5 &&
        c.ring >= 3 &&
        c.width >= 2 &&
        c.outline !== "none"
      );
    }, "contrast " + theme);
  };
  result.locales = [];
  for (const [locale, title] of [
    ["zh", "兼容性检查"],
    ["en", "Compatibility check"],
    ["ko", "호환성 검사"],
  ]) {
    await evaluate(
      `(()=>{const s=${query("[data-ui-language]")};s.value='${locale}';s.dispatchEvent(new Event('change',{bubbles:true}))})()`,
    );
    await wait(`${query(".compat-title")}?.textContent==='${title}'`, title);
    await size(560, 820);
    await wait(
      `innerWidth===560 && ${query(".compat-page")}?.clientWidth>0 && ${query(".compat-page")}.scrollWidth<=${query(".compat-page")}.clientWidth+1`,
      "narrow " + locale,
    );
    if (layout) {
      await contrast("dark");
      await exercise(locale + " narrow dark");
      await contrast("light");
      await exercise(locale + " narrow light");
    }
    await size(1280, 800);
    await wait("innerWidth===1280", "wide");
    if (layout) {
      await contrast("light");
      await exercise(locale + " wide light");
      await contrast("dark");
      await exercise(locale + " wide dark");
    }
    result.locales.push(locale);
  }
  if (!layout) for (const theme of ["light", "dark"]) await contrast(theme);
} finally {
  await owned.cleanup();
}
assert(!fs.existsSync(owned.root));
console.log(JSON.stringify({ ...result, cleaned: true, ok: true }));
