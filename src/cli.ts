#!/usr/bin/env node
/**
 * prisma-squash CLI
 *
 * Commands:
 *   npx prisma-squash generate [options]   — generate baseline migration SQL
 *   npx prisma-squash apply    [options]   — update _prisma_migrations records
 */

import { Command, Option } from 'commander'
import { resolveConfig } from './config.js'
import { applySquash } from './apply.js'
import { generateBaseline } from './generate.js'

const program = new Command()

program
  .name('prisma-squash')
  .description('Squash Prisma migrations into a single baseline')
  .version('0.1.0')

// ---------------------------------------------------------------------------
// generate
// ---------------------------------------------------------------------------

program
  .command('generate')
  .description('Generate a baseline migration SQL from the current Prisma schema')
  .option('--name <suffix>', 'Migration name suffix', 'baseline')
  .option('--schema <path>', 'Path to prisma/schema.prisma', 'prisma/schema.prisma')
  .option('--migrations-dir <path>', 'Path to migrations directory', 'prisma/migrations')
  .option('--database-url <url>', 'PostgreSQL connection string (overrides DATABASE_URL)')
  .option('--clean', 'Delete all other migration folders after generating', false)
  .option('--dry-run', 'Preview without writing files', false)
  .action(async (opts: {
    name: string
    schema: string
    migrationsDir: string
    databaseUrl?: string
    clean: boolean
    dryRun: boolean
  }) => {
    try {
      const config = await resolveConfig({
        overrides: {
          databaseUrl: opts.databaseUrl,
          migrationsDir: opts.migrationsDir,
        },
      })
      await generateBaseline(config, {
        name: opts.name,
        schemaPath: opts.schema,
        clean: opts.clean,
        dryRun: opts.dryRun,
      })
    } catch (err) {
      console.error('Error:', err instanceof Error ? err.message : err)
      process.exit(1)
    }
  })

// ---------------------------------------------------------------------------
// apply
// ---------------------------------------------------------------------------

program
  .command('apply')
  .description('Apply squash: update _prisma_migrations records to reference the baseline')
  .option('--database-url <url>', 'PostgreSQL connection string (overrides DATABASE_URL)')
  .option('--schemas <list>', 'Comma-separated PostgreSQL schemas (e.g. us,eu,asia)')
  .option('--migrations-dir <path>', 'Path to migrations directory', 'prisma/migrations')
  .option('--baseline <name>', 'Baseline migration name (auto-detected if omitted)')
  .option('--removed <list>', 'Comma-separated migration names merged into the baseline')
  .action(async (opts: {
    databaseUrl?: string
    schemas?: string
    migrationsDir: string
    baseline?: string
    removed?: string
  }) => {
    try {
      const config = await resolveConfig({
        overrides: {
          databaseUrl: opts.databaseUrl,
          schemas: opts.schemas?.split(',').map(s => s.trim()),
          migrationsDir: opts.migrationsDir,
          baselineMigration: opts.baseline,
          removedMigrations: opts.removed?.split(',').map(s => s.trim()),
        },
      })
      const result = await applySquash(config)
      console.log()
      if (result.success) {
        console.log('✓ Squash apply complete')
      } else {
        console.error('✗ Squash apply finished with errors')
        process.exit(1)
      }
    } catch (err) {
      console.error('Error:', err instanceof Error ? err.message : err)
      process.exit(1)
    }
  })

program.parse()
