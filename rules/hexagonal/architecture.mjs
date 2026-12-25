import { ast, defineRule, registerDiagnostic } from "@biomejs/runtime/plugin";
import { imports, isDependency, moduleName } from "../../shared/imports.mjs";
import { layout, permits } from "../../shared/layout.mjs";

const classes = [
  "JS_CLASS_DECLARATION",
  "JS_CLASS_EXPORT_DEFAULT_DECLARATION",
  "JS_CLASS_EXPRESSION",
];

const functions = [
  "JS_FUNCTION_DECLARATION",
  "JS_FUNCTION_EXPORT_DEFAULT_DECLARATION",
  "JS_FUNCTION_EXPRESSION",
  "JS_ARROW_FUNCTION_EXPRESSION",
];

function checkDependency(node, { from, target }) {
  if (!isDependency(node)) return;
  const name = moduleName(node);
  if (!name || name.includes("\\")) {
    registerDiagnostic(node, "error", "Use a static module path so the dependency can be checked.");
    return;
  }
  const to = target(name);
  if (!permits(from, to, name)) {
    registerDiagnostic(node, "error", `Forbidden dependency: ${from} → ${to} (${name}).`);
  }
}

// Compare local binding names, including 'import type { Port as Alias }'.
function implementsPort(node, target, port) {
  const names = node.implementsClause.types.map((t) => t.name?.text.trim());
  let root = node;
  while (root.parent) root = root.parent;
  return root.items?.some((item) => {
    const clause = item.importClause;
    const name = clause?.source && moduleName(clause.source);
    if (!name || target(name) !== port) return false;
    return clause.namedSpecifiers?.specifiers.some((s) => names.includes(s.localName?.text.trim()));
  });
}

function checkImplementation(node, { from, target }) {
  if (from === "input" || from === "output") {
    registerDiagnostic(
      node,
      "error",
      "Port files declare contracts. Move implementations to an adapter or use case.",
    );
    return;
  }
  if (functions.includes(node.kind)) return;
  const port = { driven: "output", application: "input" }[from];
  if (!port && from !== "driving") return;
  if (!node.implementsClause) {
    registerDiagnostic(node, "error", "Add an explicit implements clause to this class.");
  } else if (port && !implementsPort(node, target, port)) {
    registerDiagnostic(node, "error", `Implement a named import from an ${port} port.`);
  }
}

export function architecture(options = {}) {
  const locate = layout(options);
  return defineRule({
    query: ast(...imports, ...classes, ...functions, "JS_MODULE", "JS_SCRIPT"),
    run(node, ctx) {
      const file = locate(ctx.filePath);
      if (!file || file.from === "unclassified") return;
      if (file.from === "unknown") {
        if (["JS_MODULE", "JS_SCRIPT"].includes(node.kind))
          registerDiagnostic(
            node,
            "error",
            "Unknown port or adapter direction. Choose in/ or out/.",
          );
        return;
      }
      if (["JS_MODULE", "JS_SCRIPT"].includes(node.kind)) return;
      if (classes.includes(node.kind) || functions.includes(node.kind))
        checkImplementation(node, file);
      else checkDependency(node, file);
    },
  });
}
