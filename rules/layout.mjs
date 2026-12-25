const standard = {
  domain: "src/domain",
  input: "src/ports/in",
  output: "src/ports/out",
  application: "src/application",
  driving: "src/adapters/in",
  driven: "src/adapters/out",
  composition: "src/composition",
};

const nextFolders = {
  ui: ["app", "src/app"],
  web: ["app/api", "src/app/api"],
  core: ["core", "src/core"],
  server: ["server", "src/server"],
};

// Same-layer imports are always allowed. External packages are opt-in per layer.
const allowed = {
  domain: [],
  input: ["domain"],
  output: ["domain"],
  application: ["domain", "input", "output"],
  driving: ["domain", "input", "external"],
  driven: ["domain", "output", "external"],
  composition: [...Object.keys(standard), "external", "server", "core"],
  ui: ["domain", "core", "input", "external", "unclassified"],
  web: ["domain", "core", "input", "server", "composition", "external"],
  core: ["domain", "application", "input", "output"],
  server: [...Object.keys(standard), "core", "external"],
};

export function permits(from, to, specifier) {
  if (from === "ui" && /^(node:|server-only$|next\/(headers|server)$)/.test(specifier))
    return false;
  return from === to || allowed[from].includes(to);
}

function normalize(path) {
  const parts = [];
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part !== "..") parts.push(part);
    else if (!parts.pop()) return "";
  }
  return parts.join("/");
}

export function layout({ next, folders, aliases }) {
  const paths = { ...standard, ...(next && nextFolders), ...folders };
  const entries = [
    { layer: "unknown", path: "src/ports" },
    { layer: "unknown", path: "src/adapters" },
  ];
  for (const [layer, value] of Object.entries(paths)) {
    if (!Object.hasOwn(allowed, layer)) throw new Error(`Unknown layer: ${layer}`);
    for (const path of [value].flat()) {
      if (!path || normalize(path) !== path || entries.some((e) => e.path === path)) {
        throw new Error(`Invalid or duplicated layer directory: ${path}`);
      }
      entries.push({ layer, path });
    }
  }
  // Prefer app/api over app, independent of the order in the configuration.
  entries.sort((a, b) => b.path.length - a.path.length);
  const prefixes = Object.entries({ "@/": "src/", ...aliases }).sort(
    ([a], [b]) => b.length - a.length,
  );

  return (filename) => {
    const file = filename.replaceAll("\\", "/");
    const source = entries.find(({ path }) => file.includes(`/${path}/`));
    if (!source) return;
    const start = file.lastIndexOf(`/${source.path}/`) + 1;
    const dir = file.slice(start, file.lastIndexOf("/") + 1);

    function target(specifier) {
      const alias = prefixes.find(([prefix]) => specifier.startsWith(prefix));
      if (!alias && !specifier.startsWith(".")) return "external";
      const full = alias ? alias[1] + specifier.slice(alias[0].length) : dir + specifier;
      const path = normalize(full);
      const entry = entries.find((e) => path === e.path || path.startsWith(`${e.path}/`));
      return entry?.layer ?? "unclassified";
    }
    return { from: source.layer, target };
  };
}
