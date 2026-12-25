import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";

const pkg = "biome-plugin-architecture";
const cli = resolve("node_modules/@biomejs/biome/bin/biome");

// Exercise the consumer's manifest and Biome runtime, including nonzero exit status.
function lint(t, files, preset = "recommended", flags = ["--only=plugin"]) {
  const cwd = mkdtempSync(join(tmpdir(), "biome-hex-"));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  mkdirSync(join(cwd, "node_modules"));
  symlinkSync(process.cwd(), join(cwd, "node_modules", pkg), "junction");
  const config = typeof preset === "string" ? { extends: [`${pkg}/configs/${preset}`] } : preset;
  for (const [file, text] of Object.entries({ "biome.json": JSON.stringify(config), ...files })) {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), text);
  }
  const sources = Object.keys(files).filter((file) => !file.endsWith(".mjs"));
  const result = spawnSync(
    process.execPath,
    [cli, "lint", ...flags, "--max-diagnostics=100", ...sources],
    { cwd, encoding: "utf8" },
  );
  assert.ifError(result.error);
  return { status: result.status, log: result.stdout + result.stderr };
}

test("ports, use case, two adapters and composition work together", (t) => {
  const result = lint(t, {
    "src/domain/item.ts":
      'export type Item = number; export { applicationId } from "./applicationId";',
    "src/domain/applicationId.ts": "export const applicationId = 1;",
    "src/ports/in/read.ts":
      'import type { Item } from "../../domain/item"; export interface Read { run(): Item; }',
    "src/ports/out/store.ts": "export interface Store<T> { get(): T; }",
    "src/application/read.ts":
      'import type { Read } from "../ports/in/read"; import type { Store } from "../ports/out/store"; export class UseCase implements Read { constructor(private store: Store<number>) {} run() { return this.store.get() } }',
    "src/adapters/out/sql.ts":
      'import "node:sqlite"; import type { Store as Repo } from "@/ports/out/store"; export class Sql implements Repo<number> { get() { return 1 } }',
    "src/adapters/in/api.ts":
      'import type { Read } from "../../ports/in/read"; export const handle = (useCase: Read) => useCase.run();',
    "src/composition/root.ts":
      'import "../application/read"; import "../adapters/out/sql"; import "../adapters/in/api";',
  });
  assert.equal(result.status, 0, result.log);
});

const violations = [
  ["application/a", "export class UseCase {}", "implements"],
  ["adapters/out/a", "export default class Store {}", "implements"],
  ["adapters/out/a", "export const DB = class {};", "implements"],
  ["adapters/in/a", "export class Controller {}", "implements"],
  ["ports/in/a", "export function run() { return 1 }", "Port files"],
  ["ports/out/a", "export const read = () => 1;", "Port files"],
  ["domain/a", 'import sql = require("node:sqlite");', "domain → external"],
  ["domain/a", "const sql = import(`../adapters/out/db`);", "domain → driven"],
  ["adapters/in/a", 'import impl from "../../application/read";', "driving → application"],
  [
    "application/a",
    'import type { Port } from "../ports/out/db"; export class UseCase implements Port {}',
    "input port",
  ],
  ["ports/typo/a", "export interface Write {}", "Unknown"],
  ["adapters/typo/a", "export function bad() {}", "Unknown"],
  ["domain/a", 'import "../application/b";', "domain → application"],
  ["domain/a", 'import "node:sqlite";', "domain → external"],
  ["domain/a", 'import type { X } from "next/server";', "domain → external"],
  ["domain/a", 'export { x } from "../adapters/out/db";', "domain → driven"],
  ["application/a", 'import "@/adapters/in/api";', "application → driving"],
  ["application/a", 'require("../adapters/out/db");', "application → driven"],
  ["ports/in/a", 'export type T = import("../out/db").Store;', "input → output"],
  ["ports/out/a", 'export * from "../in/handle";', "output → input"],
  ["ports/out/a", "export class Database {}", "Port files"],
  ["adapters/in/a", 'import "../../ports/out/db";', "driving → output"],
  ["adapters/out/a", 'import "../../ports/in/run";', "driven → input"],
  ["adapters/out/a", "export class Sql {}", "implements"],
  [
    "adapters/out/a",
    "interface Unrelated {} export class Sql implements Unrelated {}",
    "output port",
  ],
  ["adapters/in/a", 'import("../../domain/../adapters/out/sql");', "driving → driven"],
  ["domain/a", 'import("./" + moduleName);', "static"],
  ["domain/a", 'import "../unclassified/tool";', "domain → unclassified"],
];

for (const [file, code, message] of violations) {
  test(`${file} rejects ${code}`, (t) => {
    const { status, log } = lint(t, { [`src/${file}.ts`]: code });
    assert.equal(status, 1, log);
    assert.ok(log.includes(message), log);
  });
}

test("Next.js keeps server wiring in handlers and framework code out of the core", (t) => {
  const good = lint(
    t,
    {
      "app/page.tsx": 'import "react"; import "./page.css";',
      "app/api/home/route.ts": 'import "../../../server/runtime";',
      "server/runtime.ts": 'import "../core/tasks"; import "node:sqlite";',
      "core/tasks.ts": 'import "./policy";',
    },
    "next",
  );
  assert.equal(good.status, 0, good.log);
  const bad = lint(
    t,
    {
      "app/page.tsx": 'import "../server/db";',
      "src/app/profile/page.tsx": 'import "node:fs";',
      "core/tasks.ts": 'import "react";',
      "src/app/api/tasks/route.ts": 'import "@/adapters/out/db";',
    },
    "next",
  );
  for (const message of ["ui → server", "ui → external", "core → external", "web → driven"]) {
    assert.ok(bad.log.includes(message), bad.log);
  }
});

test("custom folder names and aliases", (t) => {
  const { log } = lint(
    t,
    {
      "layers.mjs": `import { architecture } from "${pkg}/architecture"; export const layers = architecture({folders:{domain:"lib/model",driven:"lib/sql"}, aliases:{"@db/":"lib/sql/"}});`,
      "lib/model/order.ts": 'import "@db/users";',
    },
    { plugins: ["./layers.mjs"] },
  );
  assert.ok(log.includes("domain → driven"), log);
});

test("check classes in a project-specific adapter directory", (t) => {
  const { status, log } = lint(
    t,
    {
      "backend/ok.ts": "interface Writer {} export class Database implements Writer {}",
      "backend/bad.ts": "export class Database {}",
      "client/ok.ts": "export class View {}",
    },
    { plugins: [{ path: `${pkg}/explicitPort`, includes: ["backend/**"] }] },
  );
  assert.equal(status, 1, log);
  assert.match(log, /backend[/\\]bad.ts:1:/);
  assert.match(log, /Found 1 error/);
});

test("Next.js catches server code through the default alias", (t) => {
  const { status, log } = lint(t, { "src/app/page.tsx": 'import "@/server/db";' }, "next");
  assert.equal(status, 1, log);
  assert.match(log, /ui → server/);
});

test("the optional explicitPort rule covers default exports too", (t) => {
  const { status, log } = lint(
    t,
    { "infra/adapter.ts": "export default class Storage {}" },
    {
      plugins: [{ path: `${pkg}/explicitPort`, includes: ["infra/**"] }],
    },
  );
  assert.equal(status, 1, log);
  assert.match(log, /Declare the port/);
});

test("Next preset and a local class rule run together under normal lint", (t) => {
  const result = lint(
    t,
    {
      "app/page.tsx": 'import "../server/db";',
      "core/model.ts": 'import "next/server";',
      "server/db.ts": "export class DB {}",
    },
    {
      extends: [`${pkg}/configs/next`],
      plugins: [{ path: `${pkg}/explicitPort`, includes: ["server/**"] }],
    },
    [],
  );
  assert.equal(result.status, 1, result.log);
  for (const message of ["ui → server", "core → external", "Declare the port"]) {
    assert.ok(result.log.includes(message), result.log);
  }
});

const domainViolations = {
  "src/orders/domain/order.entity.ts": 'import "node:sqlite";',
  "src/orders/application/save.use-case.ts": 'import "../adapters/out/sql.repository";',
  "src/orders/ports/input/oops.ts": "export interface Port {}",
  "src/orders/application/leak.use-case.ts": 'import "../../billing/domain/account.entity";',
  "src/orders/domain/order.ts": "export type Order = number;",
  "src/orders/application/orders.service.ts": "export function save() {}",
  "src/orders/ports/in/read.ts": "export type Read = number;",
  "app/page.tsx": 'import "../server/db";',
  "app/banner.tsx": '"use client"; export function Banner(){return <header>Title</header>}',
};
const combined = {
  extends: ["domain-first-next", "ddd", "next-islands"].map((name) => `${pkg}/configs/${name}`),
};
for (const preset of ["full", combined]) {
  test(`full and individual presets enforce the same boundaries once: ${JSON.stringify(preset)}`, (t) => {
    const { status, log } = lint(t, domainViolations, preset);
    assert.equal(status, 1, log);
    for (const text of [
      "domain → external",
      "application → driven",
      "Unknown port",
      "Private module",
      "Domain files",
      "Application files",
      "Port names",
      "ui → server",
      "Client boundary",
    ]) {
      assert.equal(log.split(text).length - 1, 1, log);
    }
  });
}

test("complete domain-first application uses contracts and interactive islands", (t) => {
  const { status, log } = lint(
    t,
    {
      "src/orders/orders.module.ts": 'import "./application/create.use-case";',
      "src/orders/domain/order.aggregate.ts": 'import "./order-id.value-object";',
      "src/orders/application/create.use-case.ts":
        'import type {Create} from "../ports/in/create.port"; import type {Payment} from "@/payments/ports/in/payment.port"; export class NewOrder implements Create {}',
      "src/orders/ports/in/create.port.ts": "export interface Create {}",
      "src/orders/ports/out/store.port.ts": "export interface Store {}",
      "src/orders/adapters/out/sql.repository.ts":
        'import type {Store} from "../../ports/out/store.port"; import "node:sqlite"; export class Sql implements Store {}',
      "app/page.tsx": "export default function Page(){return <main/>}",
      "app/counter.tsx":
        '"use client"; export function Counter(){const [count,set] = useState(0);return <b>{count}</b>}',
      "app/print.tsx":
        '"use client";export const Print=()=> <button onClick={print}>Print</button>',
      "app/viewport.tsx": '"use client";export default function View(){return window.innerWidth}',
      "app/custom.tsx":
        '"use client";export default function Search(){return useSearchParams().get("q")}',
    },
    "full",
  );
  assert.equal(status, 0, log);
});

test("classic projects can opt in to DDD names without changing layout", (t) => {
  const { status, log } = lint(
    t,
    {
      "src/domain/cart.ts": "export type Cart = number;",
      "src/application/foo.use-case.ts": "export function order(){}",
      "app/title.tsx": '"use client";export function Title(){return <b/>}',
    },
    "ddd",
  );
  assert.equal(status, 1, log);
  assert.match(log, /Domain files/);
  assert.doesNotMatch(log, /Client boundary/);
});

test("package boundaries work separately and handle reexports, aliases and dynamic imports", (t) => {
  for (const code of [
    'export * from "@/cart/domain/item";',
    'import("../../cart/application/add.use-case");',
    'type T=import("../../cart/ports/out/items.port").T;',
    'require("../../cart/adapters/out/sql");',
    'import "../../cart/cart.module";',
  ]) {
    const { status, log } = lint(t, { "src/pay/application/run.ts": code }, "package-by-domain");
    assert.equal(status, 1, log);
    assert.match(log, /Private module/);
    assert.doesNotMatch(log, /Application files/);
  }
});

test("domain-first does not force DDD names or Next.js", (t) => {
  const files = {
    "src/orders/domain/thing.ts": "export type Thing = string;",
    "app/page.tsx": 'import "../server/runtime";',
  };
  assert.equal(lint(t, files, "domain-first").status, 0);
  assert.match(
    lint(
      t,
      { ...files, "src/orders/application/run.ts": 'import "../adapters/out/a";' },
      "domain-first",
    ).log,
    /application → driven/,
  );
});

test("static exports do not inherit legitimacy from an interactive sibling or a comment", (t) => {
  const cases = [
    '"use client";export function Label(){ return <b>window useState() onClick</b> }',
    '"use client";export const Label = () => <b/>;export function Dialog(){useEffect(show);return <dialog/>}',
    '"use client";export default function Page(){/* navigator */return <div/>}',
    '"use client";export function Label(){return <button onClick={undefined}>go</button>}',
    '"use client";export {Banner} from "./banner";',
  ];
  for (const code of cases)
    assert.match(lint(t, { "app/label.tsx": code }, "next-islands").log, /Client boundary/);
});

test("src/app is a Next.js entrypoint, and a module can import a sibling public API", (t) => {
  const r = lint(
    t,
    {
      "src/app/page.tsx": 'import "@/orders/ports/in/read.port";',
      "src/orders/application/add.use-case.ts": 'import "@/payments";',
      "src/payments/index.ts": 'export type { Card } from "./ports/in/pay.port";',
    },
    "full",
  );
  assert.equal(r.status, 0, r.log);
});
test("a local variable named window is not the browser", (t) => {
  const r = lint(
    t,
    {
      "src/app/title.tsx": '"use client"; export function Title({window}) {return <p>{window}</p>}',
    },
    "next-islands",
  );
  assert.match(r.log, /Client boundary/);
});
test("full checks mixed static and interactive declarations, even with multiple bindings", (t) => {
  const r = lint(
    t,
    {
      "app/bad.tsx":
        '"use client"; export const Label = () => <b/>, Print = () => <button onClick={print} />;',
    },
    "full",
  );
  assert.match(r.log, /Client boundary/);
});
test("domain-first rejects a loose file inside a module and a service hiding processes", (t) => {
  for (const [path, kind] of [
    ["src/orders/model.ts", "Use domain"],
    ["src/orders/application/many.use-case.ts", "one public"],
  ]) {
    const r = lint(t, { [path]: "export function run(){} export function save(){}" }, "full");
    assert.match(r.log, new RegExp(kind));
  }
});

test("default arrow exports count but exported literals do not", (t) => {
  for (const [file, code, message] of [
    ["src/cart/application/pay.use-case.ts", "export function pay(){}", "one public"],
    [
      "app/label.tsx",
      '"use client"; export function Pay(){return <button onClick={go}/>}',
      "Client boundary",
    ],
  ]) {
    assert.match(
      lint(t, { [file]: `${code};export default () => 1;` }, "full").log,
      new RegExp(message),
    );
    const result = lint(t, { [file]: `${code};export const ID = 1;` }, "full");
    assert.equal(result.status, 0, result.log);
  }
});
test("browser names in types are not runtime references", (t) => {
  for (const type of ["window", "window.location"]) {
    assert.match(
      lint(
        t,
        {
          "app/label.tsx": `"use client"; export function Label(props:{ref:typeof ${type}}){return <b/>}`,
        },
        "full",
      ).log,
      /Client boundary/,
    );
  }
});
test("classic module names stay private outside Next, and the shared kernel root is domain", (t) => {
  for (const preset of ["package-by-domain", "domain-first"]) {
    assert.match(
      lint(t, { "src/pay/application/read.ts": 'import "@/core/domain/invoice";' }, preset).log,
      /Private module/,
    );
  }
  assert.match(
    lint(t, { "src/pay/server/loose.ts": "export const a=1;" }, "full").log,
    /Use domain/,
  );
  const result = lint(
    t,
    { "src/pay/domain/order.ts": 'import type {Id} from "@/shared-kernel";' },
    "domain-first",
  );
  assert.equal(result.status, 0, result.log);
});
test("script roots still check directories, suffixes and directives", (t) => {
  const result = lint(
    t,
    {
      "src/orders/domain/foo.cjs": "const x=1;",
      "src/thing/loose.cjs": "const x=1;",
      "app/banner.cjs": '"use client"; function Banner(){return null;}',
      "src/ports/other/a.cjs": "const x=1;",
    },
    "full",
  );
  for (const text of ["Use domain", "Domain files", "Client boundary", "Unknown port"])
    assert.ok(result.log.includes(text), result.log);
});
test("default interfaces can accompany a use case", (t) => {
  const result = lint(
    t,
    {
      "src/orders/application/add.use-case.ts":
        "export default interface User {name:string}; export function create(){return true}",
    },
    "full",
  );
  assert.equal(result.status, 0, result.log);
});

const lookups = [
  ["lib/alias.ts", 'import root = require("../server/composition");'],
  [
    "actions/request.ts",
    'import { resolvePreview } from "../server/composition"; resolvePreview()(token);',
  ],
  [
    "app/api/events/route.ts",
    'import {resolveSessions as identify} from "@/server/composition"; await identify();',
  ],
  [
    "actions/tasks.ts",
    'import { resolveAddTask } from "../server/composition"; action(dto.add, input, resolveAddTask);',
  ],
  ["lib/alias.ts", 'export {resolveAuth as login} from "../server/composition/index";'],
  ["lib/alias.ts", 'import {"resolveAuth" as login} from "../server/composition";'],
  ["lib/alias.ts", 'import {resolveAuth as login} from "../server/runtime";'],
  ["lib/alias.ts", 'import {default as root} from "../server/composition";'],
  ["lib/alias.ts", 'import root from "../server/composition";'],
  ["lib/alias.ts", 'import * as root from "../server/composition";'],
  ["lib/alias.ts", 'export * from "../server/composition";'],
  ["lib/alias.ts", 'const root = await import("../server/composition");'],
  ["lib/alias.cjs", 'const root = require("../server/composition");'],
  ["server/helper.ts", 'import api, { services as lookup } from "./runtime"; lookup();'],
  ["lib/read.ts", "(container).get(id);"],
  ["lib/write.ts", "container!.resolve(id);"],
  ["lib/preview.ts", "(services!)();"],
  ["src/domain/server/composition/leak.ts", 'import "inversify";'],
  ["actions/request.ts", 'import { services } from "../server/runtime"; const app = services();'],
  ["app/api/events/route.ts", 'import { services as lookup } from "@/server/runtime"; lookup();'],
  ["src/orders/application/add.use-case.ts", "container.get<Store>(StoreId);"],
  ["src/domain/model.ts", "this.container.resolve(Store);"],
  ["src/adapters/out/db.ts", "getContainer().getAll(Store);"],
  ["server/auth.ts", "serviceLocator?.getAsync(Auth);"],
  ["src/ports/in/job.ts", 'import type { Container as DI } from "inversify";'],
  ["server/wiring.ts", 'export { Container } from "@inversifyjs/container";'],
  ["server/helper.ts", 'const di = await import("tsyringe");'],
  ["legacy.cjs", 'const di = require("awilix");'],
  ["src/worker.ts", 'container["get"](token);'],
  ["src/service.ts", 'import { container as registry } from "./composition"; registry.get(id);'],
  ["lib/order.ts", "services().orders.submit();"],
  ["src/composition-extra/foo.ts", 'import "inversify";'],
];

test("dependency-injection keeps containers and service lookup inside composition roots", (t) => {
  for (const [file, source] of lookups) {
    const result = lint(t, { [file]: source }, "dependency-injection");
    assert.equal(result.status, 1, result.log);
    assert.match(result.log, /Service Locator/, file + result.log);
  }
});

test("typed entry points, ports and ordinary lookups are allowed", (t) => {
  const result = lint(
    t,
    {
      "src/composition/index.ts":
        'import { Container } from "inversify"; const container = new Container(); export const resolveAuth = () => container.get(Auth);',
      "server/composition/bindings.ts":
        'const container = require("tsyringe").container; container.resolve(Port);',
      "src/server/composition/index.ts": 'import "inversify";',
      "actions/preview.ts":
        'import { handlePreview as preview } from "../server/composition"; preview(token);',
      "app/api/events/route.ts": 'export {handleEvents as GET} from "../../../server/composition";',
      "lib/require-types.ts": 'import type X = require("../server/composition"); type T = X.Foo;',
      "app/orders.ts": 'import {resolveConflict} from "../services/orders"; resolveConflict(a,b);',
      "lib/aliases.ts":
        'import type * as Types from "../server/composition"; type T = Types.Request;',
      "src/orders/domain/price.ts": 'import {resolveConflict} from "./policy"; resolveConflict();',
      "src/orders/application/add.use-case.ts":
        "export const run = (store: Store) => store.get(id);",
      "app/related.ts": 'import { services } from "./catalog"; services(city);',
      "src/other.ts":
        'const tip = "services()"; /* container.get(x) */ const list = services(city); headers.get("origin"); Promise.resolve(1);',
    },
    "dependency-injection",
  );
  assert.equal(result.status, 0, result.log);
});

test("only full opts existing presets into the DI check", (t) => {
  const files = { "server/runtime.ts": 'import { Container } from "inversify";' };
  const full = lint(t, files, "full");
  assert.match(full.log, /Service Locator/);
  for (const preset of [
    "recommended",
    "next",
    "domain-first",
    "package-by-domain",
    "domain-first-next",
    "ddd",
    "next-islands",
  ]) {
    const result = lint(t, files, preset);
    assert.equal(result.status, 0, result.log);
  }
});
