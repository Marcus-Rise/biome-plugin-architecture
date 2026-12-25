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

export function layout({ next, folders, aliases, domainFirst = false }) {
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

  function entryFor(path) {
    return entries.find((e) => path === e.path || path.startsWith(`${e.path}/`));
  }

  function identify(path) {
    if (domainFirst && (path === "src/shared-kernel" || path.startsWith("src/shared-kernel/")))
      return { layer: "domain" };
    const classic = entryFor(path);
    if (!domainFirst || classic) return classic;

    return modulePath(path);
  }

  function modulePath(path) {
    if (/^src\/[^/.]+$/.test(path)) return { module: path.slice(4), layer: "input" };
    const match = /^src\/([^/]+)\/(.+)$/.exec(path);
    if (!match) return;
    const [, module, inner] = match;
    const mapped = entryFor(`src/${inner}`);
    if (mapped && !Object.hasOwn(nextFolders, mapped.layer)) return { module, layer: mapped.layer };
    if (inner === `${module}.module` || inner.startsWith(`${module}.module.`))
      return { module, layer: "composition" };
    if (/^index(\.[cm]?[jt]sx?)?$/.test(inner)) return { module, layer: "input" };
    return { module, layer: "unclassified" };
  }

  return (filename) => {
    const file = filename.replaceAll("\\", "/");
    const src = file.lastIndexOf("/src/");
    const base = entries.find(({ path }) => file.includes(`/${path}/`));
    if ((!domainFirst || src < 0) && !base) return;
    const start = domainFirst && src >= 0 ? src + 1 : file.lastIndexOf(`/${base.path}/`) + 1;
    const path = file.slice(start);
    const source = identify(path);
    if (!source) return;
    const dir = path.slice(0, path.lastIndexOf("/") + 1);

    function resolve(specifier) {
      const alias = prefixes.find(([prefix]) => specifier.startsWith(prefix));
      if (!alias && !specifier.startsWith(".")) return { layer: "external" };
      const full = alias ? alias[1] + specifier.slice(alias[0].length) : dir + specifier;
      return identify(normalize(full)) ?? { layer: "unclassified" };
    }
    return {
      from: source.layer,
      module: source.module,
      path,
      resolve,
      target: (name) => resolve(name).layer,
    };
  };
}
