// Native fallback for consumers of the pure factory without the UI adapter.
function createDisclosure(React, h, t) {
  return function Disclosure({ title, count, children }) {
    const [open, setOpen] = React.useState(false);
    const content = Array.isArray(children) ? children[0] : children;
    return h(
      "section",
      { "data-slot": "collapsible" },
      h(
        "div",
        null,
        title,
        count == null ? null : `（${count}）`,
        h(
          "button",
          {
            type: "button",
            "aria-label": t(open ? "收起{p0}" : "展开{p0}", { p0: title }),
            "aria-expanded": open,
            onClick: () => setOpen((value) => !value),
          },
          open ? t("收起") : t("展开"),
        ),
      ),
      open ? content() : null,
    );
  };
}

export function createWorkflowUI(React, UI) {
  const t =
    UI.t ||
    ((text, params = {}) =>
      text.replace(/\{(p\d+)\}/g, (match, key) =>
        Object.hasOwn(params, key) ? String(params[key]) : match,
      ));
  const h = (type, props, ...children) =>
    React.createElement(UI[type] || type, props, ...children);
  return { h, t, Disclosure: UI.Fold || createDisclosure(React, h, t) };
}

// One announcement per operation. Never announce a previous success during a retry.
export function feedback(h, { busy, error, notice, reviewable = false }) {
  const text = busy || error || notice;
  if (!text && !reviewable) return null;
  const state = busy ? "busy" : error ? "error" : "success";
  return h(
    "div",
    {
      className: text ? "compat-feedback" : undefined,
      tabIndex: reviewable && text && !busy ? 0 : undefined,
      "aria-live": state === "error" ? "assertive" : "polite",
      "data-feedback": text ? state : undefined,
      role: state === "error" ? "alert" : "status",
      "aria-atomic": true,
      "aria-busy": Boolean(busy),
    },
    text,
  );
}
