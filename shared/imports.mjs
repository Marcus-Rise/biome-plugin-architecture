export const imports = [
  "JS_MODULE_SOURCE",
  "JS_CALL_EXPRESSION",
  "JS_IMPORT_CALL_EXPRESSION",
  "TS_IMPORT_TYPE",
];

export function isDependency(node) {
  return node.kind !== "JS_CALL_EXPRESSION" || node.callee?.text.trim() === "require";
}

export function moduleName(node) {
  if (node.kind === "JS_MODULE_SOURCE") return node.valueToken?.slice(1, -1);
  const arg = node.kind === "TS_IMPORT_TYPE" ? node.arguments?.argument : node.arguments?.args[0];
  if (!arg) return;
  if (arg.kind === "JS_STRING_LITERAL_EXPRESSION") return arg.valueToken?.slice(1, -1);
  if (arg.kind === "TS_STRING_LITERAL_TYPE") return arg.text.trim().slice(1, -1);
  if (arg.kind === "JS_TEMPLATE_EXPRESSION" && !arg.text.includes("${"))
    return arg.text.trim().slice(1, -1);
}
