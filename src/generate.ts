/**
 * generate — creates a baseline migration from the current Prisma schema.
 *
 * Steps:
 *   1. Compute a timestamp-based migration name (e.g. 20240101000000_baseline).
 *   2. Run `prisma migrate diff --from-empty --to-schema-datamodel <schema>
 *             --script` to produce the baseline SQL.
 *   3. Write it to <migrationsDir>/<name>/migration.sql.
 *   4. Optionally delete all other migration folders (--clean flag).
 *
 * After generation, run `prisma-squash apply` to update _prisma_migrations.
 */

import { spawnSync } from 'child_process'
import { mkdirSync, writeFileSync, readdirSync, rmSync, existsSync } from 'fs'
import { join, resolve } from 'path'
import type { SquashConfig } from './config.js'

export interface GenerateOptions {
  /** Custom migration name suffix. Default: 'baseline' */
  name?: string
  /** Path to prisma/schema.prisma. Default: prisma/schema.prisma */
  schemaPath?: string
  /** Delete all other migration folders after generating. Default: false */
  clean?: boolean
  /** Dry run — print what would happen without writing files. Default: false */
  dryRun?: boolean
}

export interface GenerateResult {
  migrationName: string
  migrationDir: string
  sqlPath: string
  deletedFolders: string[]
  dryRun: boolean
}

function timestamp(): string {
  const now = new Date()
  const pad = (n: number, w = 2) => String(n).padStart(w, '0')
  return (
    String(now.getUTCFullYear()) +
    pad(now.getUTCMonth() + 1) +
    pad(now.getUTCDate()) +
    pad(now.getUTCHours()) +
    pad(now.getUTCMinutes()) +
    pad(now.getUTCSeconds())
  )
}

export async function generateBaseline(
  config: Pick<SquashConfig, 'migrationsDir' | 'databaseUrl'>,
  options: GenerateOptions = {}
): Promise<GenerateResult> {
  const {
    name = 'baseline',
    schemaPath = 'prisma/schema.prisma',
    clean = false,
    dryRun = false,
  } = options

  const cwd = process.cwd()
  const migrationsDir = config.migrationsDir
  const migrationName = `${timestamp()}_${name}`
  const migrationDir = join(migrationsDir, migrationName)
  const sqlPath = join(migrationDir, 'migration.sql')
  const absSchemaPath = resolve(cwd, schemaPath)

  if (!existsSync(absSchemaPath)) {
    throw new Error(`Prisma schema not found at: ${absSchemaPath}`)
  }

  console.log(`Generating baseline migration: ${migrationName}`)
  console.log(`Schema: ${absSchemaPath}`)
  console.log()

  // Run prisma migrate diff to get the full schema SQL
  const result = spawnSync(
    'npx',
    [
      'prisma', 'migrate', 'diff',
      '--from-empty',
      '--to-schema-datamodel', absSchemaPath,
      '--script',
    ],
    {
      env: { ...process.env, DATABASE_URL: config.databaseUrl },
      cwd,
      encoding: 'utf-8',
    }
  )

  if (result.status !== 0) {
    const stderr = result.stderr?.toString() ?? ''
    throw new Error(`prisma migrate diff failed (exit ${result.status ?? 'null'}):\n${stderr}`)
  }

  const sql = result.stdout?.toString() ?? ''
  if (!sql.trim()) {
    throw new Error('prisma migrate diff produced empty output. Is your schema.prisma populated?')
  }

  if (dryRun) {
    console.log(`[dry-run] Would write: ${sqlPath}`)
    console.log()
    console.log('--- SQL preview (first 20 lines) ---')
    console.log(sql.split('\n').slice(0, 20).join('\n'))
    console.log('...')
  } else {
    mkdirSync(migrationDir, { recursive: true })
    writeFileSync(sqlPath, sql, 'utf-8')
    console.log(`Written: ${sqlPath}`)
  }

  // Optionally remove old migration folders
  const deletedFolders: string[] = []
  if (clean) {
    if (!existsSync(migrationsDir)) {
      console.log('No existing migrations directory — nothing to clean.')
    } else {
      const folders = readdirSync(migrationsDir, { withFileTypes: true })
        .filter(d => d.isDirectory() && d.name !== migrationName)
        .map(d => d.name)

      for (const folder of folders) {
        const folderPath = join(migrationsDir, folder)
        if (dryRun) {
          console.log(`[dry-run] Would delete: ${folderPath}`)
        } else {
          rmSync(folderPath, { recursive: true, force: true })
          console.log(`Deleted: ${folderPath}`)
        }
        deletedFolders.push(folder)
      }

      if (folders.length > 0) {
        console.log(`\nRemoved ${folders.length} old migration folder(s).`)
      }
    }
  }

  if (!dryRun) {
    console.log()
    console.log(`✓ Baseline migration created: ${migrationDir}`)
    console.log()
    console.log('Next steps:')
    console.log('  1. Review the generated SQL in migration.sql')
    console.log('  2. If needed, add merged migration names to removedMigrations in prisma-squash.config.ts')
    console.log('  3. Run: npx prisma-squash apply')
  }

  return { migrationName, migrationDir, sqlPath, deletedFolders, dryRun }
}
