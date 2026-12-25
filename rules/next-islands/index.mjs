import { ast, defineRule, nodeKinds, registerDiagnostic } from "@biomejs/runtime/plugin";
import { declarations } from "../../shared/exports.mjs";

const calls = nodeKinds("JS_CALL_EXPRESSION");
const attributes = nodeKinds("JSX_ATTRIBUTE");
const refs = nodeKinds("JS_REFERENCE_IDENTIFIER");
const globals = new Set([
  "window",
  "document",
  "navigator",
  "history",
  "location",
  "localStorage",
  "sessionStorage",
  "matchMedia",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "EventSource",
  "IntersectionObserver",
  "ResizeObserver",
  "MutationObserver",
  "FileReader",
  "indexedDB",
  "screen",
  "Notification",
  "WebSocket",
]);
const message =
  "Client boundary has no local interaction, client hook or browser API. Render it on the server.";

function interactive(node, model) {
  if (
    node.descendants(calls).some((call) => {
      const name = call.callee?.text.trim().split(".").at(-1);
      return /^use[A-Z0-9]/.test(name) && !["useId", "useMemo", "useCallback"].includes(name);
    })
  )
    return true;
  if (
    node.descendants(attributes).some((attr) => {
      const name = attr.name?.text.trim();
      return (
        /^on[A-Z]/.test(name) &&
        attr.initializer &&
        !/\{\s*(undefined|false|null)\s*\}/.test(attr.text)
      );
    })
  )
    return true;
  return node
    .descendants(refs)
    .some(
      (ref) =>
        ref.parent?.kind === "JS_IDENTIFIER_EXPRESSION" &&
        globals.has(ref.text.trim()) &&
        (model.isGlobalReference(ref) || model.isUnresolvedReference(ref)),
    );
}

export const nextIslands = defineRule({
  query: ast("JS_MODULE", "JS_SCRIPT", { semantic: true }),
  run(module, ctx) {
    const directive = module.directives.find((d) => d.valueToken.slice(1, -1) === "use client");
    if (!directive) return;
    if (!interactive(module, ctx.model)) {
      registerDiagnostic(directive, "error", message);
      return;
    }
    for (const decl of declarations(module)) {
      const name = decl.id?.text.trim();
      if ((!name || /^[A-Z]/.test(name)) && !interactive(decl, ctx.model)) {
        registerDiagnostic(decl, "error", message);
      }
    }
  },
});
