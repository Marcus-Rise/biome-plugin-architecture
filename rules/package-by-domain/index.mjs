import { ast, defineRule, registerDiagnostic } from "@biomejs/runtime/plugin";
import { imports, isDependency, moduleName } from "../../shared/imports.mjs";
import { layout } from "../../shared/layout.mjs";

export function boundaries(options = {}) {
  const locate = layout({ ...options, domainFirst: true });
  return defineRule({
    query: ast("JS_MODULE", "JS_SCRIPT", ...imports),
    run(node, ctx) {
      const file = locate(ctx.filePath);
      if (!file?.module) return;
      if (["JS_MODULE", "JS_SCRIPT"].includes(node.kind)) {
        if (file.from === "unclassified")
          registerDiagnostic(
            node,
            "error",
            "Use domain, application, ports, adapters, index or a module entry point.",
          );
        return;
      }
      if (!isDependency(node)) return;
      const name = moduleName(node);
      if (!name || name.includes("\\")) {
        registerDiagnostic(node, "error", "Use a static module path to check module boundaries.");
        return;
      }
      const target = file.resolve(name);
      if (target.module && target.module !== file.module && target.layer !== "input") {
        registerDiagnostic(
          node,
          "error",
          "Private module dependency. Import the public index or input ports of " +
            target.module +
            ".",
        );
      }
    },
  });
}
export const packageByDomain = boundaries();
