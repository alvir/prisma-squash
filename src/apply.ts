/**
 * apply — replaces old _prisma_migrations records with a single baseline record.
 *
 * Works with any database supported by Prisma (PostgreSQL, MySQL, SQLite,
 * SQL Server, CockroachDB). Uses only Prisma CLI commands — no direct DB driver.
 *
 * Multi-schema PostgreSQL is supported: pass multiple entries in config.schemas
 * and the correct DATABASE_URL (with ?schema=<name>) will be built per schema.
 *
 * Operations:
 *   1. `prisma db execute --stdin` — runs DELETE SQL for old records
 *   2. `prisma migrate resolve --applied` — marks the baseline
 */

import { spawnSync } from 'child_process'
import type { SquashConfig } from './config.js'
import { buildSchemaUrl } from './config.js'

export interface SchemaResult {
  schema: string
  status: 'skipped-fresh' | 'already-applied' | 'applied' | 'error'
  error?: unknown
}

export interface ApplyResult {
  schemas: SchemaResult[]
  success: boolean
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Validate that a migration name contains only safe characters.
 * Prevents SQL injection when interpolating into the DELETE statement.
 * Prisma migration names follow: <timestamp>_<snake_case_name>
 */
function validateMigrationName(name: string): void {
  if (!/^[a-zA-Z0-9_]+$/.test(name)) {
    throw new Error(
      `Invalid migration name "${name}". ` +
      'Migration names must contain only letters, numbers, and underscores.'
    )
  }
}

/** Build the DELETE SQL to remove old migration records. */
function buildDeleteSql(baseline: string, removed: string[]): string {
  const conditions = [`migration_name < '${baseline}'`]
  if (removed.length > 0) {
    const list = removed.map(m => `'${m}'`).join(', ')
    conditions.push(`migration_name IN (${list})`)
  }
  return `DELETE FROM "_prisma_migrations" WHERE ${conditions.join(' OR ')};`
}

/** Returns true when stderr looks like the _prisma_migrations table doesn't exist yet. */
function isTableMissingError(output: string): boolean {
  const lower = output.toLowerCase()
  return (
    lower.includes('_prisma_migrations') &&
    (lower.includes('does not exist') ||   // PostgreSQL / CockroachDB
     lower.includes("doesn't exist") ||    // MySQL
     lower.includes('no such table') ||    // SQLite
     lower.includes('invalid object name') // SQL Server
    )
  )
}

/** Returns true when Prisma reports the migration is already recorded (P3008). */
function isAlreadyRecordedError(output: string): boolean {
  return output.includes('P3008') || output.includes('already been recorded')
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

export async function applySquash(config: SquashConfig): Promise<ApplyResult> {
  const { databaseUrl, schemas, baselineMigration, removedMigrations } = config

  // Validate all migration names before building any SQL
  validateMigrationName(baselineMigration)
  removedMigrations.forEach(validateMigrationName)

  const sql = buildDeleteSql(baselineMigration, removedMigrations)

  console.log(`Schemas to process: ${schemas.join(', ')}`)
  console.log(`Baseline: ${baselineMigration}`)
  if (removedMigrations.length > 0) {
    console.log(`Removed migrations: ${removedMigrations.join(', ')}`)
  }
  console.log()

  const results: SchemaResult[] = []

  for (const schema of schemas) {
    const schemaUrl = buildSchemaUrl(databaseUrl, schema)

    try {
      // Step 1: Delete old records.
      // prisma db execute --stdin reads SQL from stdin and runs it against the DB.
      // Setting DATABASE_URL in env covers all Prisma datasource configurations.
      const deleteResult = spawnSync(
        'npx',
        ['prisma', 'db', 'execute', '--stdin'],
        {
          input: sql,
          encoding: 'utf-8',
          env: { ...process.env, DATABASE_URL: schemaUrl },
          cwd: process.cwd(),
        }
      )

      if (deleteResult.status !== 0) {
        const output = [deleteResult.stdout, deleteResult.stderr].filter(Boolean).join('\n')
        if (isTableMissingError(output)) {
          console.log(`  [${schema}] No _prisma_migrations table — skipping (fresh DB)`)
          results.push({ schema, status: 'skipped-fresh' })
          continue
        }
        throw new Error(`prisma db execute failed:\n${output}`)
      }

      // Step 2: Mark the baseline as applied.
      // P3008 means it was already recorded — that's fine, treat as idempotent.
      const resolveResult = spawnSync(
        'npx',
        ['prisma', 'migrate', 'resolve', '--applied', baselineMigration],
        {
          encoding: 'utf-8',
          env: { ...process.env, DATABASE_URL: schemaUrl },
          cwd: process.cwd(),
        }
      )

      if (resolveResult.status !== 0) {
        const output = [resolveResult.stdout, resolveResult.stderr].filter(Boolean).join('\n')
        if (isAlreadyRecordedError(output)) {
          console.log(`  [${schema}] Baseline already applied — done`)
          results.push({ schema, status: 'already-applied' })
          continue
        }
        throw new Error(`prisma migrate resolve failed:\n${output}`)
      }

      console.log(`  [${schema}] Baseline marked — squash complete`)
      results.push({ schema, status: 'applied' })
    } catch (error) {
      console.error(`  [${schema}] ERROR:`, error)
      results.push({ schema, status: 'error', error })
    }
  }

  const success = results.every(r => r.status !== 'error')
  return { schemas: results, success }
}
