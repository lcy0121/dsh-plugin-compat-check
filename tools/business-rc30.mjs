/** Each reviewed host pins the original cohort directly, including outcomes
 * and budgets. Catalogue registration alone never selects a business suite. */
import fs from "node:fs";
import { createHash } from "node:crypto";

const cohort = "real-regression-manifest-rc30-2.json";
const pins = Object.freeze({
  "0.3.0-rc.3": "real-regression-manifest-rc30-3.json",
  "0.3.0-rc.4": "real-regression-manifest-rc30-4.json",
  "0.3.0-rc.5": "real-regression-manifest-rc30-5.json",
  "0.4.0-rc.2": "real-regression-manifest-rc40-2.json",
  "0.4.0-rc.1": "real-regression-manifest-rc40-1.json",
});
const read = (file) => fs.readFileSync(new URL(file, import.meta.url));

export function registryCohort(version) {
  if (typeof version !== "string") return null;
  const current = Object.hasOwn(pins, version) ? pins[version] : null;
  if (!current && version !== "0.3.0-rc.2") return null;
  const bytes = read(cohort);
  const manifest = JSON.parse(bytes);
  if (manifest.dshVersion !== "0.3.0-rc.2")
    throw Error("Wrong registry cohort host");
  if (version === manifest.dshVersion)
    return { manifest, file: cohort, sources: [cohort] };
  const pin = JSON.parse(read(current));
  if (
    pin.dshVersion !== version ||
    pin.cohortSha256 !== createHash("sha256").update(bytes).digest("hex")
  )
    throw Error(
      "Registry cohort differs from the frozen " + version + " reference",
    );
  return {
    manifest: {
      ...pin,
      budgets: manifest.budgets,
      suites: manifest.suites.map((suite) =>
        pin.rejectedActionSuites?.includes(suite.suite)
          ? {
              ...suite,
              admission: "version-rejected",
              notRun: suite.cases,
              cases: [],
            }
          : suite,
      ),
      holdoutSelection: manifest.holdoutSelection,
    },
    file: current,
    sources: [cohort, current],
  };
}
const span = (file, start, end) => ({ file, start, end });
const market = [
  span("lib/routes.js", 750, 770),
  span("lib/routes.js", 4752, 4798),
  span("lib/hot.js", 500, 544),
  span("lib/hot.js", 634, 681),
];
function marketPath(feature) {
  if (feature.id === "market.note")
    return [
      ...market,
      span("client/client.js", 15385, 15406),
      span("client/client.js", 23725, 23755),
      span("lib/routes.js", 5498, 5538),
    ];
  if (feature.id === "market.favorite")
    return [
      ...market,
      span("client/client.js", 15407, 15458),
      span("lib/routes.js", 5780, 5840),
    ];
  throw Error("Unknown pinned market action");
}

// File tree and cwd resolution, editor open/save, POST and durable write.
function editorPath(version) {
  const older = version === "0.34.1";
  if (!older && version !== "0.35.1")
    throw Error("Missing audited editor paths");
  return [
    span("lib/index.js", 3317, 3363),
    span("lib/index.js", 4262, 4319),
    span("lib/index.js", 6526, 6558),
    span("lib/index.js", 7326, 7412),
    span("lib/index.js", 8160, 8206),
    span("lib/index.js", 29901, 29945),
    span("lib/client.js", 1554, 1587),
    span("lib/client.js", 1634, 1669),
    span("lib/client.js", 15214, 15365),
    span("lib/client-editor.js", 20274, 20310),
    span("lib/client-editor.js", 20354, 20389),
    span("lib/client-editor.js", older ? 58019 : 58024, older ? 58074 : 58079),
    span("lib/client-editor.js", older ? 58533 : 58578, older ? 58656 : 58701),
    span("src/index.ts", 73, 112),
    span("src/host/routes/http-routes.ts", 240, 276),
    span("src/host/fs/fs-operations.ts", 221, 287),
    span("src/host/session-cwd.ts", 92, 121),
    span("src/host/fs/active-worktree.ts", 504, 541),
    span("src/client/shell/api.ts", 462, 481),
    span("src/client/editor/EditorHost.tsx", 177, 286),
    span(
      "src/client/editor/TextEditor.tsx",
      older ? 838 : 881,
      older ? 961 : 1004,
    ),
  ];
}
export function rc30BusinessPlan(version, suite, features) {
  const review = registryCohort(version);
  if (
    !review ||
    !["sidebar", "sidebar-ui", "sidebar-ui-previous", "market"].includes(suite)
  )
    return null;
  const pin = review.manifest.suites.find(
    (row) => row.suite === (suite === "sidebar" ? "sidebar-ui" : suite),
  );
  const actions = features.map((feature) => {
    const spans =
      suite === "market"
        ? marketPath(feature)
        : suite === "sidebar"
          ? [
              ...editorPath(pin.version).filter(
                (s) =>
                  s.file === "lib/index.js" ||
                  s.file.startsWith("src/host/") ||
                  s.file === "src/index.ts",
              ),
              span("lib/index.js", 7715, 7734),
              span("lib/index.js", 8297, 8331),
              span("src/host/routes/http-routes.ts", 408, 456),
            ]
          : editorPath(pin.version);
    if (spans.some((s) => !pin.sourceHashes[s.file]))
      throw Error("Feature is missing a source hash");
    return { ...feature, spans };
  });
  return { pin, features: actions };
}
