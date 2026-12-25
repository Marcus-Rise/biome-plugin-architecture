import { ast, defineRule, registerDiagnostic } from "@biomejs/runtime/plugin";
import { imports, isDependency, moduleName } from "../../shared/imports.mjs";

const packages = /^(?:inversify|@inversifyjs\/[^/]+|tsyringe|awilix|typedi)(?:\/|$)/;
const locator = /^(?:[cC]ontainer|diContainer|serviceLocator|services)$/;
const accessors = /^(?:services|getServices|getContainer|getServiceLocator)$/;
const methods = /^(?:get(?:All)?(?:Async)?|resolve(?:All)?|getService)$/;
const message =
  "Service Locator outside the composition root. Inject a port or call a typed use-case factory.";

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

function importsLocator(source) {
  const clause = source.parent;
  const specifiers = (clause?.namedSpecifiers ?? clause?.specifier)?.specifiers;
  return specifiers?.some((s) => {
    const name = (s.name ?? s.localName)?.text.trim();
    return locator.test(name) || accessors.test(name);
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
    const wiring = /(?:^|\/)(?:composition|container|runtime|service-locator|services)(?:[./]|$)/;
    if (
      packages.test(source) ||
      (node.kind === "JS_MODULE_SOURCE" && wiring.test(source) && importsLocator(node))
    )
      registerDiagnostic(node, "error", message);
  },
});
