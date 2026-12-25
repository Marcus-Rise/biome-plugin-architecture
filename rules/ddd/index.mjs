import { ast, defineRule, registerDiagnostic } from "@biomejs/runtime/plugin";
import { declarations } from "../../shared/exports.mjs";
import { layout } from "../../shared/layout.mjs";

const locate = layout({ domainFirst: true });
const port = [/\.port$/, "Port names must end in .port."];
const adapter = [/\.(adapter|repository)$/, "Name the adapter .adapter or .repository."];
const names = {
  domain: [
    /\.(entity|aggregate|value-object|policy|event|service)$/,
    "Domain files need a role: .aggregate, .entity, .value-object, .policy, .event or .service.",
  ],
  application: [/\.use-case$/, "Application files use .use-case."],
  input: port,
  output: port,
  driving: adapter,
  driven: adapter,
};
export const ddd = defineRule({
  query: ast("JS_MODULE", "JS_SCRIPT"),
  run(node, ctx) {
    const file = locate(ctx.filePath);
    if (!file || /\/(index|[^/]+\.(test|spec|d))\.[cm]?[jt]sx?$/.test(file.path)) return;
    if (file.from === "application" && declarations(node).length > 1)
      registerDiagnostic(node, "error", "Keep one public implementation in a use-case file.");
    const rule = names[file.from];
    if (rule && !rule[0].test(file.path.replace(/\.[cm]?[jt]sx?$/, "")))
      registerDiagnostic(node, "error", rule[1]);
  },
});
