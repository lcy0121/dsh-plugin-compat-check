import assert from "node:assert/strict";

// Query the actual focused control, without keeping the host's full accessibility tree.
export async function focusedControl(chrome, role, name, expanded) {
  const { root } = await chrome.send("DOM.getDocument");
  const { nodeId } = await chrome.send("DOM.querySelector", {
    nodeId: root.nodeId,
    selector: ".dsc-ui :focus",
  });
  assert(nodeId, "Focus left the compatibility panel");
  const { nodes } = await chrome.send("Accessibility.getPartialAXTree", {
    nodeId,
    fetchRelatives: false,
  });
  const node = nodes[0];
  assert.equal(node.ignored, false);
  assert.equal(node.role.value, role);
  assert.match(node.name.value, name);
  const prop = (key) =>
    node.properties.find((p) => p.name === key)?.value.value;
  assert.equal(prop("focused"), true);
  if (expanded !== undefined) assert.equal(prop("expanded"), expanded);
}

export async function press(chrome, key) {
  const code = { Enter: 13, Tab: 9 }[key];
  const params = { key, code: key, windowsVirtualKeyCode: code };
  await chrome.send("Input.dispatchKeyEvent", {
    ...params,
    type: "keyDown",
    ...(key === "Enter" ? { text: "\r", unmodifiedText: "\r" } : {}),
  });
  await chrome.send("Input.dispatchKeyEvent", { ...params, type: "keyUp" });
}

export async function importByKeyboard(chrome, evalx, poll, file) {
  await evalx(
    `document.querySelector('.compat-file-upload button[aria-label="选择文件：导入功能健康检查记录"]').focus()`,
  );
  const verify = () => focusedControl(chrome, "button", /导入功能健康检查记录/);
  await verify();
  const cursor = chrome.events.length;
  await chrome.send("Page.setInterceptFileChooserDialog", { enabled: true });
  try {
    await press(chrome, "Enter");
    const event = await poll(
      () =>
        chrome.events
          .slice(cursor)
          .find((e) => e.method === "Page.fileChooserOpened"),
      "Keyboard did not open the file chooser",
    );
    assert(event.params.backendNodeId);
    await chrome.send("DOM.setFileInputFiles", {
      backendNodeId: event.params.backendNodeId,
      files: [file],
    });
  } finally {
    await chrome.send("Page.setInterceptFileChooserDialog", { enabled: false });
  }
  await poll(
    () =>
      evalx(
        `!!document.querySelector('[data-view-panel="verification"] [role="status"][data-feedback="success"]')`,
      ),
    "Import status missing",
  );
  await verify();
}

// Runs in the owned browser. Use the resolved foreground and nearest opaque
// surface for these controls, not hard-coded palette tokens.
export function measureContrast() {
  const rgb = (color) => color.match(/[\d.]+/g).map(Number);
  function luminance(color) {
    const [r, g, b] = rgb(color)
      .slice(0, 3)
      .map((n) => n / 255)
      .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function surface(el) {
    for (; el; el = el.parentElement) {
      const color = getComputedStyle(el).backgroundColor;
      const alpha = rgb(color)[3] ?? 1;
      if (alpha === 1) return color;
      if (alpha !== 0) throw Error("Unexpected translucent control surface");
    }
    throw Error("No opaque control surface");
  }
  function ratio(a, b) {
    if ((rgb(a)[3] ?? 1) !== 1) return 1;
    const x = luminance(a),
      y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  const controls = [
    ...document.querySelectorAll(
      ".compat-view-nav button, .compat-toolbar :is(input,select,button)",
    ),
  ];
  const input = document.querySelector(".compat-toolbar input");
  input.focus({ preventScroll: true });
  const style = getComputedStyle(input);
  return {
    count: controls.length,
    minText: Math.min(
      ...controls.map((el) => ratio(getComputedStyle(el).color, surface(el))),
    ),
    ringColor: style.outlineColor,
    surfaceColor: surface(input.parentElement),
    ring: ratio(style.outlineColor, surface(input.parentElement)),
    outline: style.outlineStyle,
    width: parseFloat(style.outlineWidth),
  };
}
