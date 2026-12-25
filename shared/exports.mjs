import { nodeKinds } from "@biomejs/runtime/plugin";

const bindings = nodeKinds("JS_VARIABLE_DECLARATOR");
const values = new Set([
  "JS_EXPORT_DEFAULT_DECLARATION_CLAUSE",
  "JS_FUNCTION_DECLARATION",
  "JS_FUNCTION_EXPORT_DEFAULT_DECLARATION",
  "JS_CLASS_DECLARATION",
  "JS_CLASS_EXPORT_DEFAULT_DECLARATION",
]);

// Only value declarations at module scope. A callback's local variables are private.
export function declarations(module) {
  const result = [];
  for (const item of module.items) {
    const decl = item.exportClause;
    if (!decl) continue;
    if (values.has(decl.kind)) result.push(decl);
    if (decl.kind === "JS_VARIABLE_DECLARATION_CLAUSE") {
      for (const binding of decl.descendants(bindings)) {
        if (binding.parent?.parent?.parent?.kind === "JS_VARIABLE_DECLARATION_CLAUSE")
          result.push(binding);
      }
    }
  }
  return result;
}
