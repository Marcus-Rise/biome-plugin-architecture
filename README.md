# Hexagonal architecture for Biome

Catch a database import in your domain, a use case that constructs its own adapter, or a class that silently stops implementing its port. Runs in `biome check` with no ESLint, build step or runtime dependencies beyond Biome.

## Install from GitHub

Use Biome **2.6.12**. The [JavaScript plugin API](https://biomejs.dev/guides/plugins/) is in developer preview and can change between patch releases.

```sh
npm install --save-dev --save-exact @biomejs/biome@2.6.12 git+https://github.com/Marcus-Rise/biome-plugin-hexagonal-architecture.git#main
```

Commit the lockfile so `npm ci` restores the same revision. For an explicit pin, replace `main` with a full commit SHA.

Add one preset to `biome.json` and run `npx biome check .`.

```json
{
  "extends": ["biome-plugin-hexagonal-architecture/configs/recommended"]
}
```

Try importing `node:sqlite` from `src/domain/cart.ts`. Biome should report `Forbidden dependency: domain → external (node:sqlite).` Run `npx biome lint --only=plugin src` to see plugin diagnostics alone.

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

## Next.js

Select `biome-plugin-hexagonal-architecture/configs/next` **instead of** the recommended preset. It includes the rules above and the recommended React and Next.js domains. It also recognizes these directories at the project root or under `src/`.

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
  "extends": ["biome-plugin-hexagonal-architecture/configs/next"],
  "plugins": [
    {
      "path": "biome-plugin-hexagonal-architecture/explicitPort",
      "includes": ["server/repositories/**"]
    }
  ]
}
```

## Custom folders and aliases

Use a local Biome plugin file for a custom layout. The factory changes only the supplied layer paths. Pass a directory or an array of directories per layer. Use `next: true` to include the extra Next.js folders. Prefixes and their targets should end in `/`.

```js
// layers.mjs
import { architecture } from "biome-plugin-hexagonal-architecture/architecture";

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
