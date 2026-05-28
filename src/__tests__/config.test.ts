import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdirSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import {
  extractSchemaFromUrl,
  stripSchemaFromUrl,
  buildSchemaUrl,
  detectBaselineMigration,
  resolveConfig,
} from '../config.js'

// ---------------------------------------------------------------------------
// extractSchemaFromUrl
// ---------------------------------------------------------------------------

describe('extractSchemaFromUrl', () => {
  it('returns schema when ?schema= is present', () => {
    expect(extractSchemaFromUrl('postgresql://user:pass@host/db?schema=bg')).toBe('bg')
  })

  it('returns schema when &schema= appears after another param', () => {
    expect(extractSchemaFromUrl('postgresql://host/db?sslmode=require&schema=com')).toBe('com')
  })

  it('returns null when no schema param', () => {
    expect(extractSchemaFromUrl('postgresql://host/db')).toBeNull()
  })

  it('returns null for invalid URL', () => {
    expect(extractSchemaFromUrl('not-a-url')).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// stripSchemaFromUrl
// ---------------------------------------------------------------------------

describe('stripSchemaFromUrl', () => {
  it('removes ?schema= when it is the only query param', () => {
    expect(stripSchemaFromUrl('postgresql://host/db?schema=bg')).toBe('postgresql://host/db')
  })

  it('removes ?schema= and preserves other params that follow', () => {
    expect(stripSchemaFromUrl('postgresql://host/db?schema=bg&sslmode=require')).toBe(
      'postgresql://host/db?sslmode=require'
    )
  })

  it('removes &schema= when another param comes first', () => {
    expect(stripSchemaFromUrl('postgresql://host/db?sslmode=require&schema=bg')).toBe(
      'postgresql://host/db?sslmode=require'
    )
  })

  it('removes &schema= when params follow it too', () => {
    expect(stripSchemaFromUrl('postgresql://host/db?a=1&schema=bg&b=2')).toBe(
      'postgresql://host/db?a=1&b=2'
    )
  })

  it('is a no-op when no schema param exists', () => {
    const url = 'postgresql://host/db?sslmode=require'
    expect(stripSchemaFromUrl(url)).toBe(url)
  })

  it('is a no-op for a bare URL', () => {
    const url = 'postgresql://host/db'
    expect(stripSchemaFromUrl(url)).toBe(url)
  })
})

// ---------------------------------------------------------------------------
// buildSchemaUrl
// ---------------------------------------------------------------------------

describe('buildSchemaUrl', () => {
  it('appends ?schema= to a plain URL', () => {
    expect(buildSchemaUrl('postgresql://host/db', 'bg')).toBe(
      'postgresql://host/db?schema=bg'
    )
  })

  it('appends &schema= when other params exist', () => {
    expect(buildSchemaUrl('postgresql://host/db?sslmode=require', 'com')).toBe(
      'postgresql://host/db?sslmode=require&schema=com'
    )
  })

  it('replaces an existing ?schema= correctly', () => {
    // buildSchemaUrl strips old schema first via stripSchemaFromUrl
    expect(buildSchemaUrl('postgresql://host/db?schema=bg', 'com')).toBe(
      'postgresql://host/db?schema=com'
    )
  })

  it('replaces &schema= when it is not the first param', () => {
    expect(buildSchemaUrl('postgresql://host/db?sslmode=require&schema=bg', 'de')).toBe(
      'postgresql://host/db?sslmode=require&schema=de'
    )
  })
})

// ---------------------------------------------------------------------------
// detectBaselineMigration
// ---------------------------------------------------------------------------

describe('detectBaselineMigration', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = join(tmpdir(), `prisma-squash-test-${Date.now()}`)
    mkdirSync(tmpDir)
  })

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it('returns null when directory does not exist', () => {
    expect(detectBaselineMigration('/nonexistent/path/xyz')).toBeNull()
  })

  it('returns null when no *_baseline folders exist', () => {
    mkdirSync(join(tmpDir, '20230101000000_add_user'))
    mkdirSync(join(tmpDir, '20230102000000_add_post'))
    expect(detectBaselineMigration(tmpDir)).toBeNull()
  })

  it('returns the single baseline folder', () => {
    mkdirSync(join(tmpDir, '20240101000000_baseline'))
    expect(detectBaselineMigration(tmpDir)).toBe('20240101000000_baseline')
  })

  it('returns the newest baseline when multiple exist', () => {
    mkdirSync(join(tmpDir, '20240101000000_baseline'))
    mkdirSync(join(tmpDir, '20250101000000_baseline'))
    expect(detectBaselineMigration(tmpDir)).toBe('20250101000000_baseline')
  })

  it('ignores non-baseline folders', () => {
    mkdirSync(join(tmpDir, '20230101000000_add_user'))
    mkdirSync(join(tmpDir, '20240101000000_baseline'))
    mkdirSync(join(tmpDir, '20260527000000_add_feature'))
    expect(detectBaselineMigration(tmpDir)).toBe('20240101000000_baseline')
  })

  it('returns null for empty directory', () => {
    expect(detectBaselineMigration(tmpDir)).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// resolveConfig
// ---------------------------------------------------------------------------

describe('resolveConfig', () => {
  const ORIGINAL_ENV = process.env

  beforeEach(() => {
    process.env = { ...ORIGINAL_ENV }
  })

  afterEach(() => {
    process.env = ORIGINAL_ENV
  })

  it('throws when DATABASE_URL is not set', async () => {
    delete process.env.DATABASE_URL
    await expect(resolveConfig()).rejects.toThrow('DATABASE_URL is not defined')
  })

  it('throws when no baseline migration can be detected', async () => {
    process.env.DATABASE_URL = 'postgresql://host/db?schema=bg'
    await expect(
      resolveConfig({ overrides: { migrationsDir: '/nonexistent/migrations' } })
    ).rejects.toThrow('Could not detect a baseline migration')
  })

  it('extracts schema from DATABASE_URL when schemas not specified', async () => {
    process.env.DATABASE_URL = 'postgresql://host/db?schema=bg'
    const config = await resolveConfig({
      overrides: { baselineMigration: '20240101000000_baseline' },
    })
    expect(config.schemas).toEqual(['bg'])
  })

  it('defaults schemas to ["public"] when DATABASE_URL has no schema param', async () => {
    process.env.DATABASE_URL = 'postgresql://host/db'
    const config = await resolveConfig({
      overrides: { baselineMigration: '20240101000000_baseline' },
    })
    expect(config.schemas).toEqual(['public'])
  })

  it('overrides take precedence over DATABASE_URL auto-detection', async () => {
    process.env.DATABASE_URL = 'postgresql://host/db?schema=bg'
    const config = await resolveConfig({
      overrides: {
        schemas: ['com', 'de'],
        baselineMigration: '20240101000000_baseline',
      },
    })
    expect(config.schemas).toEqual(['com', 'de'])
  })

  it('uses provided baselineMigration override', async () => {
    process.env.DATABASE_URL = 'postgresql://host/db?schema=bg'
    const config = await resolveConfig({
      overrides: { baselineMigration: '20991231000000_baseline' },
    })
    expect(config.baselineMigration).toBe('20991231000000_baseline')
  })

  it('removedMigrations defaults to empty array', async () => {
    process.env.DATABASE_URL = 'postgresql://host/db?schema=bg'
    const config = await resolveConfig({
      overrides: { baselineMigration: '20240101000000_baseline' },
    })
    expect(config.removedMigrations).toEqual([])
  })
})
