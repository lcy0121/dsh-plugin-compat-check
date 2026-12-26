/** Real shipped UI acceptance. Uses owned report/host only; never saves the draft. */
import fs from "node:fs";
import path from "node:path";
import { messages } from "../plugin/src/i18n/runtime.mjs";
// Runs via CDP in the owned host. Resize the mounted panel, keeping live
// handlers, inherited host styles, and the actual scrolling ancestors.
function measureReportLayout() {
  const page = document.querySelector(".compat-page");
  const primary = page.querySelector(".compat-primary");
  const table = primary.querySelector('[data-slot="table-container"]');
  const nav = page.querySelector(".compat-view-nav");
  const controls = [
    ...page.querySelectorAll(
      ".compat-view-nav button, .compat-toolbar :is(input, select, button)",
    ),
  ];
  const visible = (element) => element.getClientRects().length > 0;
  const action = [...table.querySelectorAll("button[data-review-link]")].find(
    visible,
  );
  const hit = (element) => {
    const rect = element.getBoundingClientRect();
    return element.contains(
      document.elementFromPoint(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
      ),
    );
  };
  const font = (element) => parseFloat(getComputedStyle(element).fontSize);
  const initial = table.scrollLeft;
  if (action)
    action.scrollIntoView({
      block: "center",
      inline: "center",
      behavior: "instant",
    });
  const result = {
    width: page.clientWidth,
    scroll: page.scrollWidth,
    background: getComputedStyle(primary).backgroundColor,
    heading: font(primary.querySelector(".compat-title")),
    body: font(page),
    controls: controls.length,
    sizes: [...new Set(controls.map(font))],
    minHeight: Math.min(
      ...controls.map((c) => c.getBoundingClientRect().height),
    ),
    buttonWrap: [...primary.querySelectorAll("button")].every(
      (b) => getComputedStyle(b).whiteSpace !== "nowrap",
    ),
    navButtons: nav.querySelectorAll("button").length,
    navReachable: [...nav.querySelectorAll("button")].every(hit),
    tableWidth: table.clientWidth,
    tableScroll: table.scrollWidth,
    actionReachable: !!action && hit(action),
  };
  table.scrollLeft = initial;
  page.scrollIntoView({ block: "start", behavior: "instant" });
  return result;
}

export async function verifyUiI18n({
  chrome,
  evalx,
  poll,
  readReport,
  screenshotDir,
}) {
  const requireTrue = (value, message) => {
    if (!value) throw Error(message);
  };
  const visibleHeaders = `[...document.querySelectorAll('.dsc-ui .compat-fold-header')].filter(h=>h.getBoundingClientRect().height>0).map(h=>{
          const title=h.querySelector('.compat-fold-title').getBoundingClientRect(),toggle=h.querySelector('button').getBoundingClientRect(),fold=h.parentElement,r=fold.getBoundingClientRect();
          return {centerDelta:Math.abs((title.top+title.bottom-toggle.top-toggle.bottom)/2),inset:title.left-r.left,expectedInset:16+parseFloat(getComputedStyle(fold).borderLeftWidth),framed:!fold.classList.contains('compat-disclosure')};
        })`;
  const before = await readReport();
  const original = await evalx(
    `({hostClass:document.documentElement.className,theme:document.documentElement.getAttribute("data-theme"),lang:document.documentElement.lang,preference:document.querySelector('[data-ui-language]').value})`,
  );
  const select = async (value) => {
    await evalx(
      `(()=>{const s=document.querySelector('[data-ui-language]');s.value=${JSON.stringify(value)};s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
  };
  const screenshot = async (name) => {
    if (!screenshotDir) return;
    fs.mkdirSync(screenshotDir, { recursive: true });
    const result = await chrome.send("Page.captureScreenshot", {
      format: "png",
    });
    fs.writeFileSync(
      path.join(screenshotDir, name + ".png"),
      Buffer.from(result.data, "base64"),
    );
  };
  await evalx(
    `document.querySelector('[aria-label="发现的人工处置"]')?.scrollIntoView({block:'center'})`,
  );
  await poll(
    () => evalx(`!!document.querySelector('[data-review-finding] textarea')`),
    "Review editor unavailable for locale preservation acceptance",
  );
  const previousNote = await evalx(
    `document.querySelector('[data-review-finding] textarea').value`,
  );
  const note = "搜索插件 · 原始依据 <not-html> · 한국어 evidence";
  const setNote = async (value) => {
    await evalx(
      `(()=>{const e=document.querySelector('[data-review-finding] textarea');e.focus();e.select()})()`,
    );
    await chrome.send("Input.insertText", { text: value });
    await poll(
      () =>
        evalx(
          `document.querySelector('[data-review-finding] textarea')?.value===${JSON.stringify(value)}`,
        ),
      "Locale draft input did not settle",
    );
  };
  try {
    await setNote(note);
    await evalx(
      `void (window.__dscLocaleEditor=document.querySelector('[data-review-finding] textarea'))`,
    );
    await select("auto");
    await evalx(`document.documentElement.lang='en-US'`);
    await poll(
      () =>
        evalx(
          `document.querySelector('.compat-title')?.textContent==='Compatibility check'`,
        ),
      "UI did not follow host document language",
    );
    requireTrue(
      await evalx(
        `document.activeElement===window.__dscLocaleEditor && window.__dscLocaleEditor.value===${JSON.stringify(note)}`,
      ),
      "Host locale change reset focus or draft",
    );
    // rc.1 adds these host locales; this plugin deliberately keeps its existing
    // English fallback. Exercise the live observer and the same unsaved editor.
    const hostLocaleFallbacks = [];
    for (const language of ["ja", "es", "fr", "de", "ru", "pt"]) {
      await evalx(`document.documentElement.lang=${JSON.stringify(language)}`);
      await poll(
        () =>
          evalx(
            `document.documentElement.lang===${JSON.stringify(language)} && document.querySelector('.compat-title')?.textContent==='Compatibility check' && document.querySelector('[data-ui-language]')?.value==='auto'`,
          ),
        `Host locale ${language} did not retain English fallback`,
      );
      requireTrue(
        await evalx(
          `window.__dscLocaleEditor===document.querySelector('[data-review-finding] textarea') && document.activeElement===window.__dscLocaleEditor && window.__dscLocaleEditor.value===${JSON.stringify(note)}`,
        ),
        `Host locale ${language} reset editor identity, focus or draft`,
      );
      hostLocaleFallbacks.push(language);
    }
    const metrics = [];
    for (const [locale, title] of [
      ["zh", "兼容性检查"],
      ["en", "Compatibility check"],
      ["ko", "호환성 검사"],
    ]) {
      await select(locale);
      await poll(
        () =>
          evalx(
            `document.querySelector('.compat-title')?.textContent===${JSON.stringify(title)}`,
          ),
        `Locale ${locale} did not update controls`,
      );
      requireTrue(
        await evalx(
          `window.__dscLocaleEditor===document.querySelector('[data-review-finding] textarea') && window.__dscLocaleEditor.value===${JSON.stringify(note)}`,
        ),
        "Language switch remounted or translated the draft",
      );
      await evalx(
        `document.querySelector('.compat-primary').scrollIntoView({block:'start'})`,
      );
      requireTrue(
        await evalx(
          `Array.from(document.querySelectorAll('.compat-metrics [data-slot="badge"]')).every(b=>{const r=b.getBoundingClientRect(),p=b.parentElement.getBoundingClientRect();return r.left>=p.left&&r.right<=p.right+1})`,
        ),
        "Translated verdict badge escaped its summary card",
      );
      if (locale === "en")
        requireTrue(
          await evalx(
            `(()=>{const b=[...document.querySelectorAll('.compat-metrics [data-slot="badge"]')].find(b=>b.textContent==='Incompatible');return b&&b.getBoundingClientRect().height<=parseFloat(getComputedStyle(b).lineHeight)+8})()`,
          ),
          "Short verdict word was split across lines",
        );
      const vocabulary = messages[locale];
      for (const key of [
        "插件顶层硬依赖在本次运行时面中明确不存在",
        "本次探针明确记录该服务不存在；依赖种类与作用域独立保留",
      ]) {
        await poll(
          () =>
            evalx(
              `[...document.querySelectorAll('[data-compat-finding]')].some(row=>row.innerText.includes(${JSON.stringify(vocabulary[key])}))`,
            ),
          `Missing localized built-in finding in ${locale}`,
        );
      }
      const showView = async (key) => {
        await evalx(
          `document.querySelector('[data-compat-view="${key}"]').click()`,
        );
        await poll(
          () =>
            evalx(
              `!!document.querySelector('[data-view-panel="${key}"]:not([hidden])')`,
            ),
          "Missing view " + key,
        );
      };
      await showView("verification");
      await poll(
        () => evalx(`!!document.querySelector('.compat-file-upload')`),
        "Missing file controls",
      );
      const gaps = [],
        otherHeaders = [];
      for (const key of ["history", "upgrade"]) {
        await showView(key);
        await poll(
          () =>
            evalx(
              `!!document.querySelector('[data-view-panel="${key}"] .compat-control-group')?.getClientRects().length`,
            ),
          "Missing form " + key,
        );
        otherHeaders.push(...(await evalx(visibleHeaders)));
        gaps.push(
          ...(await evalx(
            `[...document.querySelectorAll('[data-view-panel="${key}"] .compat-control-group')].map(g=>g.querySelector('button').getBoundingClientRect().top-g.querySelector('input').getBoundingClientRect().bottom)`,
          )),
        );
      }
      await showView("report");
      await evalx(`(()=>{
        document.querySelectorAll('.compat-dependency-panel > .compat-fold > .compat-fold-header button[aria-expanded="true"]').forEach(b=>b.click());
        if(!document.querySelector('.compat-report-export textarea'))document.querySelector('.compat-report-export > button').click();
      })()`);
      await poll(
        () =>
          evalx(
            `!!document.querySelector('.compat-report-export textarea') && !!document.querySelector('[data-upgrade-preview] .compat-control-group') && document.querySelectorAll('.compat-control-group').length>=2`,
          ),
        "Export or form controls did not mount",
      );
      const spacingAndReport = await evalx(`(()=>{
        const folds=[...document.querySelectorAll('.compat-dependency-panel > .compat-fold')];
        const cardGap=folds[1].getBoundingClientRect().top-folds[0].getBoundingClientRect().bottom;
        const formGaps=${JSON.stringify(gaps)};
        const link=[...document.querySelectorAll('[data-compat-finding] > button[data-review-link]')].find(b=>b.getClientRects().length);
        const findingGap=link && parseFloat(getComputedStyle(link).marginInlineEnd);
        const certainty=link?.parentElement.querySelector('.compat-certainty');
        const certaintyLines=certainty?.getClientRects().length ?? 0;
        return {cardGap,formGaps,findingGap,certaintyLines,report:document.querySelector('.compat-report-export textarea').value};
      })()`);
      requireTrue(
        Math.abs(spacingAndReport.findingGap - 8) <= 1 &&
          spacingAndReport.certaintyLines === 1,
        `Missing finding spacing or split certainty in ${locale}: gap=${spacingAndReport.findingGap}, lines=${spacingAndReport.certaintyLines}`,
      );
      requireTrue(
        Math.abs(spacingAndReport.cardGap - 12) <= 1 &&
          spacingAndReport.formGaps.length >= 2 &&
          spacingAndReport.formGaps.every((g) => Math.abs(g - 12) <= 1),
        "Adjacent cards or form actions lack shared spacing: " +
          JSON.stringify({
            cardGap: spacingAndReport.cardGap,
            formGaps: spacingAndReport.formGaps,
          }),
      );
      requireTrue(
        spacingAndReport.report.startsWith(
          vocabulary["# DSH 插件兼容性故障报告"],
        ),
        "Diagnostic report did not follow UI language",
      );
      requireTrue(
        JSON.stringify(
          spacingAndReport.report.match(/```sh\n[\s\S]*?\n```/g),
        ) === JSON.stringify(before.issueReport.match(/```sh\n[\s\S]*?\n```/g)),
        "Localized diagnostic changed reproduction commands",
      );
      metrics.push({
        locale,
        cardGap: spacingAndReport.cardGap,
        formGaps: spacingAndReport.formGaps,
        findingGap: spacingAndReport.findingGap,
        certaintyLines: spacingAndReport.certaintyLines,
        diagnosticReportTranslated: true,
      });
      const layout = await evalx(`(()=>{
        const graph=document.querySelector('[aria-label=${JSON.stringify(vocabulary["依赖关系与潜在影响"])}]');
        const paragraphs=[...graph.querySelectorAll(':scope > p')].map(p=>p.textContent);
        const headers=${JSON.stringify(otherHeaders)}.concat(${visibleHeaders});
        const editor=document.querySelector('[data-review-finding] textarea'),label=editor.parentElement,row=editor.closest('[data-review-finding]'),save=[...row.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(vocabulary["保存人工处置"])});
        const range=document.createRange();range.selectNode(label.firstChild);const labelRect=range.getBoundingClientRect(),editRect=editor.getBoundingClientRect();
        const output=document.querySelector('.compat-report-export'),table=document.querySelector('.compat-primary [data-slot="table-container"]');
        return {paragraphs,headers,noteGap:editRect.top-labelRect.bottom,saveGap:save.getBoundingClientRect().top-editRect.bottom,exportGap:output.getBoundingClientRect().top-table.getBoundingClientRect().bottom,fileLabels:[...document.querySelectorAll('.compat-file-upload')].map(e=>e.textContent)};
      })()`);
      requireTrue(
        layout.headers.length >= 8 &&
          layout.headers.every(
            (h) =>
              h.centerDelta <= 1.5 &&
              (!h.framed || Math.abs(h.inset - h.expectedInset) <= 1.5),
          ),
        "Disclosure headings have inconsistent alignment: " +
          JSON.stringify(layout.headers),
      );
      requireTrue(
        layout.noteGap >= 6 && layout.saveGap >= 10 && layout.exportGap >= 12,
        "Form or report controls touch adjacent content: " +
          JSON.stringify(layout),
      );
      requireTrue(
        layout.fileLabels.every((label) =>
          label.includes(vocabulary["选择文件"]),
        ) &&
          layout.fileLabels.some((label) =>
            label.includes(vocabulary["未选择文件"]),
          ),
        "File control follows browser language instead of plugin language: " +
          JSON.stringify(layout.fileLabels),
      );
      if (locale !== "zh")
        requireTrue(
          layout.paragraphs.every((p) => !/[\p{Script=Han}]/u.test(p)),
          "Dependency explanations retain untranslated built-in Chinese",
        );
      metrics.push({ locale, alignmentAndSpacing: layout });
      await evalx(
        `document.querySelector('[aria-label=${JSON.stringify(vocabulary["依赖关系与潜在影响"])}]').scrollIntoView({block:'start'})`,
      );
      await screenshot("ui-dependencies-" + locale);
      await evalx(
        `document.querySelector('[data-review-finding]').scrollIntoView({block:'start'})`,
      );
      await screenshot("ui-review-spacing-" + locale);
      await showView("history");
      await screenshot("ui-section-alignment-" + locale);
      await showView("report");
      await evalx(
        `document.querySelector('.compat-primary').scrollIntoView({block:'start'})`,
      );
      await screenshot("ui-language-" + locale);
      const backgrounds = new Set();
      for (const theme of ["light", "dark"]) {
        await evalx(`(()=>{
          const root=document.documentElement;
          root.classList.remove("light","dark");
          root.classList.add("${theme}");
          root.dataset.theme="${theme}";
        })()`);
        await poll(
          () =>
            evalx(
              `document.querySelector(".compat-page").closest(".dsc-ui").dataset.theme==="${theme}"`,
            ),
          "Mounted panel missed host theme " + theme,
        );
        for (const narrow of [false, true]) {
          if (narrow)
            await evalx(`(()=>{
            const style=document.createElement("style");
            style.dataset.localeFixture="";
            style.textContent=".dsc-ui .compat-page { inline-size: 360px; }";
            document.head.append(style);
          })()`);
          const measured = await evalx(`(${measureReportLayout})()`);
          requireTrue(
            measured &&
              measured.width > 0 &&
              measured.scroll <= measured.width + 2 &&
              measured.heading === 14 &&
              measured.body === 13 &&
              measured.controls >= 8 &&
              measured.sizes.length === 1 &&
              measured.sizes[0] === measured.body &&
              measured.minHeight >= 35 &&
              measured.buttonWrap &&
              measured.navButtons === 4 &&
              measured.navReachable &&
              measured.actionReachable &&
              (!narrow ||
                (measured.width === 360 &&
                  measured.tableWidth <= 360 &&
                  measured.tableScroll >= 580)),
            `Mounted layout failure (${locale}, ${theme}, narrow=${narrow}): ${JSON.stringify(measured)}`,
          );
          backgrounds.add(measured.background);
          metrics.push({ locale, theme, narrow, ...measured });
          if (narrow) {
            await screenshot(
              "ui-language-" +
                locale +
                (theme === "dark" ? "-narrow" : "-light-narrow"),
            );
            await evalx(
              `document.querySelector('[data-locale-fixture]').remove()`,
            );
          }
        }
      }
      requireTrue(
        backgrounds.size === 2,
        "Mounted card did not change with host theme",
      );
    }
    const after = await readReport();
    requireTrue(
      JSON.stringify(before.report) === JSON.stringify(after.report) &&
        JSON.stringify(before.baseline) === JSON.stringify(after.baseline) &&
        JSON.stringify(before.reviews) === JSON.stringify(after.reviews),
      "Presentation locale changed canonical report/reviews/baseline",
    );
    return {
      realBrowser: true,
      hostLanguage: true,
      hostLocaleFallbacks,
      threeLanguages: true,
      findingSpacing: true,
      draftPreserved: true,
      identityPreserved: true,
      narrowAndTheme: true,
      canonicalReportUnchanged: true,
      metrics,
    };
  } finally {
    await evalx(
      `(()=>{
        document.querySelector('[data-locale-fixture]')?.remove();
        const root=document.documentElement;
        root.lang=${JSON.stringify(original.lang)};
        root.className=${JSON.stringify(original.hostClass)};
        const theme=${JSON.stringify(original.theme)};
        if(theme===null) root.removeAttribute("data-theme");
        else root.dataset.theme=theme;
      })()`,
    );
    await select(original.preference);
    await setNote(previousNote);
    await evalx(`delete window.__dscLocaleEditor`);
  }
}
