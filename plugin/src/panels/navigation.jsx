import * as React from "react";
import { t } from "../i18n/runtime.mjs";

const sections = ["report", "upgrade", "verification", "history"];
const useLayout = React.useLayoutEffect || React.useEffect;

function scrollHost(node) {
  for (let p = node.parentElement; p; p = p.parentElement) {
    if (/^(auto|scroll|overlay)$/.test(getComputedStyle(p).overflowY)) return p;
  }
  return node.ownerDocument.scrollingElement;
}

// The host owns the scrolling viewport. Save offsets relative to this panel,
// not the document, so a resized host header does not shift a restored view.
export function useReportNavigation() {
  const [active, setActive] = React.useState("report");
  const [upgradeOpen, setUpgradeOpen] = React.useState(false);
  const visited = React.useRef(new Set(["report"]));
  const root = React.useRef(null);
  const positions = React.useRef(new Map());
  const pending = React.useRef(false);
  const choose = (next) => {
    if (active === next) return;
    const node = root.current;
    if (node?.getBoundingClientRect) {
      const host = scrollHost(node);
      if (host)
        positions.current.set(
          active,
          (host === node.ownerDocument.scrollingElement
            ? 0
            : host.getBoundingClientRect().top) -
            node.getBoundingClientRect().top,
        );
    }
    pending.current = true;
    visited.current.add(next);
    if (next === "upgrade") setUpgradeOpen(true);
    setActive(next);
  };
  useLayout(() => {
    if (!pending.current || !root.current?.getBoundingClientRect) return;
    pending.current = false;
    const node = root.current;
    const host = scrollHost(node);
    if (host)
      host.scrollTop +=
        node.getBoundingClientRect().top -
        (host === node.ownerDocument.scrollingElement
          ? 0
          : host.getBoundingClientRect().top) +
        (positions.current.get(active) ?? 0);
  }, [active]);
  const labels = [t("插件检查"), t("升级预检"), t("功能验证"), t("历史记录")];
  return {
    root,
    active,
    upgradeOpen,
    setUpgradeOpen,
    visited: visited.current,
    nav: (
      <nav className="compat-view-nav" aria-label={t("兼容性导航")}>
        {sections.map((key, i) => (
          <button
            type="button"
            key={key}
            data-compat-view={key}
            aria-pressed={active === key}
            onClick={() => choose(key)}
          >
            {labels[i]}
          </button>
        ))}
      </nav>
    ),
  };
}
