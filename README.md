# prisma-squash

Squash your Prisma migrations into a single baseline — works with any database supported by Prisma.

## Why?

After many migrations your `prisma/migrations/` folder accumulates hundreds of folders. Squashing replaces them all with one baseline file while keeping existing databases in sync.

## Features

- **Any Prisma database** — PostgreSQL, MySQL, SQLite, SQL Server, CockroachDB
- **`generate`** — runs `prisma migrate diff --from-empty` to produce full baseline SQL
- **`apply`** — safely updates `_prisma_migrations` on existing DBs (idempotent)
- **Multi-schema PostgreSQL** — processes multiple schemas (`?schema=`) in one run
- **Config file** — `prisma-squash.config.ts` for project-specific settings
- **No extra DB drivers** — uses only Prisma CLI commands
- **Programmatic API** — import and use from your own scripts

## Quick start

```bash
# 1. Install
npm install --save-dev prisma-squash

# 2. Generate baseline SQL (review it before continuing)
npx prisma-squash generate

# 3. Apply squash to _prisma_migrations on existing databases
npx prisma-squash apply
```

## Commands

### `generate`

Creates `prisma/migrations/<timestamp>_baseline/migration.sql` from the current Prisma schema.

```bash
npx prisma-squash generate [options]

Options:
  --name <suffix>          Migration name suffix (default: "baseline")
  --schema <path>          Path to schema.prisma (default: prisma/schema.prisma)
  --migrations-dir <path>  Path to migrations directory (default: prisma/migrations)
  --database-url <url>     Override DATABASE_URL
  --clean                  Delete all other migration folders after generating
  --dry-run                Preview without writing files
```

### `apply`

For each schema, deletes old `_prisma_migrations` records and marks the baseline as applied via `prisma migrate resolve --applied`.

```bash
npx prisma-squash apply [options]

Options:
  --schemas <list>         Comma-separated schemas to process (e.g. "us,eu,asia")
  --baseline <name>        Baseline migration name (auto-detected if omitted)
  --removed <list>         Migrations merged into baseline (prevents P3005 errors)
  --migrations-dir <path>  Path to migrations directory (default: prisma/migrations)
  --database-url <url>     Override DATABASE_URL
```

## Configuration file

Create `prisma-squash.config.ts` in your project root:

```ts
import type { ConfigFileShape } from 'prisma-squash'

const config: ConfigFileShape = {
  // PostgreSQL schemas to process (multi-schema projects)
  schemas: ['us', 'eu', 'asia'],

  // Migrations merged into the baseline (removes them from _prisma_migrations)
  removedMigrations: [
    '20240601120000_add_color_to_product',
  ],
}

export default config
```

## Multi-schema setup

`prisma-squash` supports projects where each PostgreSQL schema has its own `_prisma_migrations` table. This is the pattern used with Prisma's `?schema=` URL parameter.

For each schema, `prisma-squash apply`:
1. Builds `DATABASE_URL?schema=<name>`
2. Runs `SET search_path TO "<name>"` (required — pg.Pool ignores `?schema=`)
3. Deletes old migration records
4. Calls `prisma migrate resolve --applied <baseline>`

## How `apply` works (in detail)

Uses only two Prisma CLI commands — no database driver required:

For each schema:

1. **`prisma db execute --stdin`** — runs a `DELETE FROM "_prisma_migrations"` to remove old records. If the table doesn't exist (fresh database) → skips schema entirely.
2. **`prisma migrate resolve --applied <baseline>`** — records the baseline with its checksum. If P3008 (already recorded) → no-op.

Safe to run on every deploy.

## Multi-schema PostgreSQL

When `schemas` has multiple entries, `apply` loops over each schema and passes a schema-scoped `DATABASE_URL` (with `?schema=<name>`) to each Prisma CLI call. Prisma handles `search_path` internally.

For single-schema projects (MySQL, SQLite, SQL Server, etc.) the `schemas` array has one entry and the URL is used as-is.

```bash
# One-time squash
npx prisma-squash generate --clean   # generate baseline, delete old folders
npx prisma-squash apply              # update _prisma_migrations on all databases

# For ongoing development, use prisma as usual
npx prisma migrate dev --name add_new_field
```

## Programmatic API

```ts
import { resolveConfig, generateBaseline, applySquash } from 'prisma-squash'

const config = await resolveConfig({
  overrides: {
    schemas: ['us', 'eu'],
    removedMigrations: ['20240601120000_add_color_to_product'],
  }
})

await generateBaseline(config, { clean: true })
await applySquash(config)
```

## Requirements

- Node.js >= 18
- `prisma` >= 5 (peer dependency — must be installed in your project)
- Any database supported by Prisma (PostgreSQL, MySQL, SQLite, SQL Server, CockroachDB)

## License

MIT
