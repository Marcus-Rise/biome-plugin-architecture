import { nodeKinds } from "@biomejs/runtime/plugin";

const bindings = nodeKinds("JS_VARIABLE_DECLARATOR");
const functions = new Set([
  "JS_FUNCTION_DECLARATION",
  "JS_FUNCTION_EXPORT_DEFAULT_DECLARATION",
  "JS_CLASS_DECLARATION",
  "JS_CLASS_EXPORT_DEFAULT_DECLARATION",
  "JS_ARROW_FUNCTION_EXPRESSION",
  "JS_FUNCTION_EXPRESSION",
  "JS_CLASS_EXPRESSION",
]);

function implementations(clause) {
  if (clause.kind === "JS_VARIABLE_DECLARATION_CLAUSE") {
    return clause
      .descendants(bindings)
      .filter(
        (binding) =>
          binding.parent?.parent?.parent?.kind === "JS_VARIABLE_DECLARATION_CLAUSE" &&
          functions.has(binding.initializer?.expression?.kind),
      );
  }
  const value = clause.declaration ?? clause.expression ?? clause;
  return functions.has(value.kind) ? [value] : [];
}

// A callback's local variables are private. Type declarations and constants
// beside a public function are not separate implementations.
export function declarations(module) {
  const result = [];
  for (const item of module.items ?? []) {
    if (item.exportClause) result.push(...implementations(item.exportClause));
  }
  return result;
}
