import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";

const pkg = "biome-plugin-hexagonal-architecture";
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
