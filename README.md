# Architecture rules for Biome

Choose which architectural decisions to enforce in `biome check`. A project using ports and adapters can keep its existing folders. Teams that organize code by business domain can add module boundaries and Domain-Driven Design (DDD) naming conventions. The dependency injection check keeps service lookup inside the composition root. Next.js projects can check where their React client boundaries begin.

## Install from GitHub

Use Biome **2.6.12**. The [JavaScript plugin API](https://biomejs.dev/guides/plugins/) is in developer preview and can change between patch releases. To pin both dependencies to exact revisions, run this from your project root.

```sh
repo=https://github.com/Marcus-Rise/biome-plugin-architecture.git
sha=$(git ls-remote "$repo" refs/heads/main | cut -f1)
test -n "$sha" && npm install --save-dev --save-exact @biomejs/biome@2.6.12 \
  "https://codeload.github.com/Marcus-Rise/biome-plugin-architecture/tar.gz/$sha"
```

Commit `package.json` and your lockfile. Use `npm ci` to reproduce the install.

### Upgrading from 0.1

If you pinned a GitHub tarball before the repository rename, a fresh `npm ci` can fail with `EINTEGRITY`. GitHub now uses the new directory name inside the archive, so even an unchanged commit can produce different bytes.

1. Remove the old entry from `package.json`. For a development dependency, run `npm pkg delete devDependencies.biome-plugin-hexagonal-architecture`.
2. Run the [install commands](#install-from-github) above. npm will record the new URL and integrity value in the lockfile.
3. Replace `biome-plugin-hexagonal-architecture` with `biome-plugin-architecture` in `extends`, `plugins` and local JavaScript imports. The `recommended` and `next` presets retain their classic layouts. The additional conventions are opt-in.
4. Verify with `npm ci` and `npx biome check .`. Commit both dependency files with the configuration changes.

## Pick a preset

For classic hexagonal architecture, add the following to `biome.json`.

```json
{
  "extends": ["biome-plugin-architecture/configs/recommended"]
}
```

Run `npx biome check .`. To test the setup, put `import "node:sqlite"` in `src/domain/cart.ts`. Running `npx biome lint --only=plugin src` should report `Forbidden dependency: domain → external (node:sqlite).` Remove the test import afterwards.

| Preset under `biome-plugin-architecture/configs/` | Checks                                                                     |
| ------------------------------------------------- | -------------------------------------------------------------------------- |
| `recommended`                                     | Classic ports and adapters                                                 |
| `next`                                            | Classic plus Next.js layers and recommended React and Next.js rules        |
| `package-by-domain`                               | Module folders and public boundaries only                                  |
| `domain-first`                                    | Hexagonal layers within each module plus module boundaries                 |
| `domain-first-next`                               | Domain-first with the Next.js layers and framework rules                   |
| `ddd`                                             | Role suffixes and one public implementation per use case, in either layout |
| `next-islands`                                    | Explicit `"use client"` boundaries only                                    |
| `dependency-injection`                            | Service Locator and DI library imports outside composition roots           |
| `full`                                            | `domain-first-next`, `ddd`, `next-islands` and `dependency-injection`      |

Select one base layout and add only the independent checks you want. For example, a classic Next.js project can check client boundaries without adopting DDD.

```json
{
  "extends": [
    "biome-plugin-architecture/configs/next",
    "biome-plugin-architecture/configs/next-islands"
  ]
}
```

For the complete setup use a single preset.

```json
{
  "extends": ["biome-plugin-architecture/configs/full"]
}
```

## Package by domain

The business domain comes first. The same dependency directions apply inside each module. This example includes the optional DDD suffixes.

```text
src/
  spaces/
    spaces.module.ts
    domain/
      space.aggregate.ts
      invitation.entity.ts
      membership.policy.ts
    application/
      create-space.use-case.ts
      issue-invitation.use-case.ts
    ports/
      in/spaces.port.ts
      out/invitations.port.ts
    adapters/out/sqlite.repository.ts
  shared-lists/
    shared-lists.module.ts
    domain/list.aggregate.ts
    application/create-list.use-case.ts
    ports/in/lists.port.ts
  shared-kernel/person.entity.ts
  composition/application.ts
```

A sibling module may use the public `index.ts` or `ports/in` of another module if the layer rules permit it. For example, `shared-lists/application/create-list.use-case.ts` can import `@/spaces/ports/in/spaces.port`. Importing `@/spaces/domain/space.aggregate` there exposes private details and fails the check. Keep wiring in `<module>.module.ts` and assemble modules in `src/composition`. Keep shared domain types in `src/shared-kernel`. The classic layer folders remain available for shared infrastructure and gradual migration.

The package rule checks imports **between modules** under `src`. The outer app and composition folders follow the layer matrix below. Use `domain-first` or `domain-first-next` for both checks together.

## DDD conventions

The `ddd` preset checks these filename suffixes before the JavaScript or TypeScript extension.

| Location                      | Role                                                                      |
| ----------------------------- | ------------------------------------------------------------------------- |
| `domain`, `shared-kernel`     | `.aggregate`, `.entity`, `.value-object`, `.policy`, `.event`, `.service` |
| `application`                 | `.use-case` with at most one directly exported implementation             |
| `ports/in`, `ports/out`       | `.port`                                                                   |
| `adapters/in`, `adapters/out` | `.adapter` or `.repository`                                               |

Reserve `.service` for a domain operation. Give each application process its own verb, such as `issue-invitation.use-case.ts`. Type exports can accompany an implementation. Index files, declarations, tests and specs are exempt from the naming check. A name alone cannot establish that an aggregate protects its invariants.

## Next.js client islands

Keep rendering on the server by default. Move a client boundary down to the button, editor or browser subscription that needs it. Render static children on the server and pass them into the interactive component.

```tsx
// app/page.tsx
import { Print } from "./print";

export default function Page() {
  return (
    <main>
      <h1>Shopping list</h1>
      <Print />
    </main>
  );
}
```

```tsx
// app/print.tsx
"use client";

export function Print() {
  return (
    <button type="button" onClick={() => window.print()}>
      Print
    </button>
  );
}
```

Adding `"use client"` to the page above triggers a diagnostic. The rule looks for JSX event handlers, calls resembling client hooks and references to common browser globals. A comment, a shadowed `window` or `useMemo` alone does not count. It also checks directly exported component declarations beside interactive siblings.

This is a local heuristic. Review custom hooks, aliases, providers and framework-required boundaries manually. An unused handler or a hook name can satisfy the check. A file imported from a client entry can ship client code even without the directive. Inspect the import graph or bundle to verify that static views stay on the server.

## Dependency injection

Use this preset on its own or select `full`. Other presets keep their previous behavior.

```json
{
  "extends": ["biome-plugin-architecture/configs/dependency-injection"]
}
```

Keep the container private in `src/composition/`, `server/composition/` or `src/server/composition/`. Export named handlers that accept the actual request or input. Resolve dependencies privately when the operation runs. Inject only the ports that the operation uses. A project can use plain functions without installing a container library.

```ts
// server/composition/index.ts
export const handlePreview = (token: string) => container.get<Preview>(previewToken)(token);

// actions/invitations.ts
import { handlePreview } from "../server/composition";
export const preview = (token: string) => handlePreview(token);
```

Outside those directories the check flags:

- Direct dependencies on Inversify (including `@inversifyjs/*`), TSyringe, Awilix or TypeDI, including type imports, re-exports and literal dynamic imports or `require` calls.
- Zero-argument calls to `services`, `getServices`, `getContainer` or `getServiceLocator`. Named imports of these accessors or containers from common wiring modules such as `runtime` and `composition` are checked even when renamed.
- Named imports and re-exports of `resolve` and `resolveX` from `composition` directories and the `container`, `runtime`, `service-locator` and `services` entry points. This includes aliases and passing a resolver as a callback. For example, `resolvePreview()(token)` still asks the caller to obtain a dependency.
- Default and namespace imports, star re-exports, literal `require` and dynamic imports of `composition` modules. Use named bindings so the rule can check the original export. Type-only imports from these modules are fine.
- Lookups such as `container.get(Token)`, `this.serviceLocator.resolve(Token)` and `diContainer.getAsync(Token)`. Ordinary `store.get(id)` and `headers.get(name)` calls remain valid.

This is a naming convention checked in one file. An unrelated object named `container` can match. Arbitrary aliases, computed keys and indirect lookups can escape detection. Keep tests for resource lifetimes, such as a guest read that never constructs authentication or event delivery. The rule cannot prove when a provider runs.

## Dependency rules

Each layer can also import itself. The directory names below are relative to the project root.

| Directory          | Layer         | Other allowed dependencies                 |
| ------------------ | ------------- | ------------------------------------------ |
| `src/domain`       | `domain`      | None                                       |
| `src/ports/in`     | `input`       | Domain                                     |
| `src/ports/out`    | `output`      | Domain                                     |
| `src/application`  | `application` | Domain and both ports                      |
| `src/adapters/in`  | `driving`     | Domain, input ports and external packages  |
| `src/adapters/out` | `driven`      | Domain, output ports and external packages |
| `src/composition`  | `composition` | All layers above and external packages     |

Use `in/` or `out/` under `src/ports` and `src/adapters`. Port files can contain interfaces and types. Classes and function implementations belong outside these directories.

A use case class must implement a named input port import. An outbound adapter class must implement a named output port import. Renamed imports and generic ports work. An inbound adapter calls an input port. If you model that adapter as a class, declare its transport contract with `implements`. A handler function works without an extra interface.

```ts
// src/ports/out/Clock.ts
export interface Clock {
  now(): number;
}
```

```ts
// src/adapters/out/SystemClock.ts
import type { Clock } from "../../ports/out/Clock";

export class SystemClock implements Clock {
  now() {
    return Date.now();
  }
}
```

## Next.js layers

Select `biome-plugin-architecture/configs/next` **instead of** the recommended preset. It includes the rules above and the recommended React and Next.js domains. It also recognizes these directories at the project root or under `src/`.

| Directory  | Layer    | Policy                                                                                                                                                            |
| ---------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/`     | `ui`     | Allows UI, domain, core, input ports, unclassified helpers and external modules. Rejects server wiring, `node:`, `server-only`, `next/headers` and `next/server`. |
| `app/api/` | `web`    | Allows handlers to use input ports, domain, core, composition, server wiring and external modules.                                                                |
| `core/`    | `core`   | Framework-free code. Can import domain, application and ports.                                                                                                    |
| `server/`  | `server` | Server wiring. Can import the standard layers, core and external modules.                                                                                         |

The Next.js preset uses directory conventions. It treats pages outside `app/api` as presentation code, including React Server Components. In a flat `core/` it guards the outer boundary only. Use separate port and adapter directories for directional checks.

For existing implementation files outside those directories, optionally require an explicit `implements` clause with the standalone GritQL rule. This checks syntax only.

```json
{
  "extends": ["biome-plugin-architecture/configs/next"],
  "plugins": [
    {
      "path": "biome-plugin-architecture/explicitPort",
      "includes": ["server/repositories/**"]
    }
  ]
}
```

## Custom folders and aliases

Use a local Biome plugin file for a custom layout. The factory changes only the supplied layer paths. Pass a directory or an array of directories per layer. Use `next: true` to include the Next.js folders. For a custom domain-first layout set `domainFirst: true` and register `boundaries({ aliases })` from `biome-plugin-architecture/boundaries` alongside the layer rule. Prefixes and their targets should end in `/`.

```js
// layers.mjs
import { architecture } from "biome-plugin-architecture/architecture";

export const layers = architecture({
  folders: { domain: "lib/model", driven: "lib/storage" },
  aliases: { "@db/": "lib/storage/" },
});
```

```json
{
  "plugins": [{ "path": "./layers.mjs", "includes": ["lib/**", "src/**"] }]
}
```

## Scope

- Checks direct imports, type imports, re-exports, literal `require()` and `import()` calls. Computed or escaped module paths trigger a diagnostic.
- Resolves relative paths lexically. `@/` maps to `src/` by default. Configure other aliases explicitly. Unknown bare specifiers count as external. Biome plugins cannot read your `tsconfig.json` or follow symlinks.
- Files outside configured layers are ignored. Directory matching uses path segments. Prefer distinct directory names and scope custom rules with `includes`.
- Contract checks match named imports. Run `tsc --noEmit` to verify type compatibility and use contract tests for behavior. The plugin cannot infer business responsibilities or trace indirect dependencies.

## Contributing

Use Node.js 24 and run `npm ci`, `npm run check` and `npm test`. The tests run the real Biome CLI against temporary consumer projects.

[MIT](LICENSE)
