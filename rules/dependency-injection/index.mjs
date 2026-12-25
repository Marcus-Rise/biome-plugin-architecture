import { ast, defineRule, registerDiagnostic } from "@biomejs/runtime/plugin";
import { imports, isDependency, moduleName } from "../../shared/imports.mjs";

const packages = /^(?:inversify|@inversifyjs\/[^/]+|tsyringe|awilix|typedi)(?:\/|$)/;
const locator = /^(?:[cC]ontainer|diContainer|serviceLocator|services)$/;
const accessors = /^(?:services|getServices|getContainer|getServiceLocator)$/;
const methods = /^(?:get(?:All)?(?:Async)?|resolve(?:All)?|getService)$/;
const wiring = /(?:^|\/)(?:composition|container|runtime|service-locator|services)(?:[./]|$)/;
const composition = /(?:^|\/)composition(?:[./]|$)/;
const entry =
  /(?:^|\/)(?:container|runtime|service-locator|services)(?:\/index)?(?:\.[cm]?[jt]sx?)?$/;
const message =
  "Service Locator outside the composition root. Inject the operation or import a named, ready-to-call handler.";

function unwrap(node) {
  while (
    [
      "TS_NON_NULL_ASSERTION_EXPRESSION",
      "JS_PARENTHESIZED_EXPRESSION",
      "TS_AS_EXPRESSION",
      "TS_SATISFIES_EXPRESSION",
    ].includes(node?.kind)
  )
    node = node.expression;
  return node;
}

function member(node) {
  if (node?.kind === "JS_STATIC_MEMBER_EXPRESSION") return node.member?.text.trim();
  if (
    node?.kind === "JS_COMPUTED_MEMBER_EXPRESSION" &&
    node.member?.kind === "JS_STRING_LITERAL_EXPRESSION"
  )
    return node.member.valueToken.slice(1, -1);
  if (node?.kind === "JS_IDENTIFIER_EXPRESSION") return node.text.trim();
}

function lookup(call) {
  const callee = unwrap(call.callee);
  const name = member(callee);
  if (accessors.test(name) && call.arguments.args.length === 0) return true;
  return methods.test(name) && locator.test(member(unwrap(callee?.object)));
}

function importsLocator(node, source) {
  if (!wiring.test(source) || node.kind === "TS_IMPORT_TYPE") return false;
  const root = composition.test(source);
  if (node.kind !== "JS_MODULE_SOURCE") return root;

  const clause = node.parent;
  if (clause.typeToken || clause.kind === "JS_IMPORT_BARE_CLAUSE") return false;
  if (clause.kind === "TS_EXTERNAL_MODULE_REFERENCE" && clause.parent?.typeToken) return false;
  // Namespace, default and star bindings hide the original export names.
  if (root && !["JS_IMPORT_NAMED_CLAUSE", "JS_EXPORT_NAMED_FROM_CLAUSE"].includes(clause.kind))
    return true;

  const specifiers = clause.specifiers ?? (clause.namedSpecifiers ?? clause.specifier)?.specifiers;
  return specifiers?.some((s) => {
    if (s.typeToken) return false;
    const name = (s.sourceName ?? s.name ?? s.localName).text.trim().replace(/^["']|["']$/g, "");
    return (
      (root && name === "default") ||
      locator.test(name) ||
      accessors.test(name) ||
      ((root || entry.test(source)) && /^resolve(?:[A-Z_]|$)/.test(name))
    );
  });
}

export const dependencyInjection = defineRule({
  query: ast(...imports),
  run(node) {
    if (node.kind === "JS_CALL_EXPRESSION" && lookup(node)) {
      registerDiagnostic(node, "error", message);
      return;
    }
    if (!isDependency(node)) return;
    const source = moduleName(node);
    if (packages.test(source) || importsLocator(node, source))
      registerDiagnostic(node, "error", message);
  },
});
