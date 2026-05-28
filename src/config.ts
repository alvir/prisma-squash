/**
 * Configuration for prisma-squash.
 *
 * Resolution order (first match wins):
 *   1. CLI flags / programmatic overrides
 *   2. prisma-squash.config.ts / prisma-squash.config.js in cwd
 *   3. Auto-detection from DATABASE_URL and migrations directory
 */

import { existsSync, readdirSync } from 'fs'
import { resolve, join } from 'path'

export interface SquashConfig {
  /** PostgreSQL connection string. Defaults to process.env.DATABASE_URL */
  databaseUrl: string

  /**
   * PostgreSQL schemas to process.
   *   Single-schema project → ['public'] or the schema embedded in DATABASE_URL.
   *   Multi-schema project  → ['us', 'eu', 'asia', ...]
   */
  schemas: string[]

  /** Path to migrations directory. Default: prisma/migrations */
  migrationsDir: string

  /**
   * Baseline migration folder name (e.g. '20240101000000_baseline').
   * Auto-detected from migrationsDir if omitted (newest folder matching *_baseline).
   */
  baselineMigration: string

  /**
   * Migrations merged into the baseline that must be removed from
   * _prisma_migrations on existing DBs to prevent P3005.
   */
  removedMigrations: string[]
}

export interface ConfigFileShape {
  schemas?: string[]
  migrationsDir?: string
  baselineMigration?: string
  removedMigrations?: string[]
}

// ---------------------------------------------------------------------------
// URL helpers
// ---------------------------------------------------------------------------

/** Extract the ?schema= value from a connection string, or null. */
export function extractSchemaFromUrl(url: string): string | null {
  try {
    return new URL(url).searchParams.get('schema')
  } catch {
    return null
  }
}

/** Remove ?schema= (or &schema=) from a DATABASE_URL. */
export function stripSchemaFromUrl(url: string): string {
  return url.replace(/([?&])schema=[^&]+(&?)/, (_, prefix: string, suffix: string) =>
    suffix ? prefix : ''
  )
}

/** Build a schema-scoped DATABASE_URL from a clean base URL. */
export function buildSchemaUrl(baseUrl: string, schema: string): string {
  const clean = stripSchemaFromUrl(baseUrl)
  const sep = clean.includes('?') ? '&' : '?'
  return `${clean}${sep}schema=${schema}`
}

// ---------------------------------------------------------------------------
// Baseline detection
// ---------------------------------------------------------------------------

/** Find the newest *_baseline folder in migrationsDir, or null. */
export function detectBaselineMigration(migrationsDir: string): string | null {
  if (!existsSync(migrationsDir)) return null
  const folders = readdirSync(migrationsDir, { withFileTypes: true })
    .filter(d => d.isDirectory() && d.name.includes('_baseline'))
    .map(d => d.name)
    .sort()
  return folders.at(-1) ?? null
}

// ---------------------------------------------------------------------------
// Config file
// ---------------------------------------------------------------------------

async function loadConfigFile(cwd: string): Promise<ConfigFileShape> {
  for (const name of ['prisma-squash.config.ts', 'prisma-squash.config.js']) {
    const path = join(cwd, name)
    if (existsSync(path)) {
      try {
        const mod = (await import(path)) as { default?: ConfigFileShape } | ConfigFileShape
        return (('default' in mod ? mod.default : mod) as ConfigFileShape) ?? {}
      } catch {
        // silently skip — broken config will surface via tsc
      }
    }
  }
  return {}
}

// ---------------------------------------------------------------------------
// Resolve
// ---------------------------------------------------------------------------

export interface ResolveOptions {
  cwd?: string
  overrides?: Partial<SquashConfig>
}

export async function resolveConfig(options: ResolveOptions = {}): Promise<SquashConfig> {
  const cwd = options.cwd ?? process.cwd()
  const file = await loadConfigFile(cwd)
  const ov = options.overrides ?? {}

  const databaseUrl = ov.databaseUrl ?? process.env.DATABASE_URL ?? ''
  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL is not defined. Set it in your environment or pass --database-url.'
    )
  }

  const schemas: string[] =
    ov.schemas ??
    file.schemas ??
    (() => {
      const s = extractSchemaFromUrl(databaseUrl)
      return s ? [s] : ['public']
    })()

  const migrationsDir = resolve(
    cwd,
    ov.migrationsDir ?? file.migrationsDir ?? 'prisma/migrations'
  )

  const baselineMigration: string =
    ov.baselineMigration ??
    file.baselineMigration ??
    (() => {
      const detected = detectBaselineMigration(migrationsDir)
      if (!detected) {
        throw new Error(
          'Could not detect a baseline migration. ' +
          'Create a folder matching *_baseline in your migrations directory, ' +
          'or set baselineMigration in prisma-squash.config.ts.'
        )
      }
      return detected
    })()

  const removedMigrations: string[] =
    ov.removedMigrations ?? file.removedMigrations ?? []

  return { databaseUrl, schemas, migrationsDir, baselineMigration, removedMigrations }
}
