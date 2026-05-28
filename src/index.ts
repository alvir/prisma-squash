// Programmatic API
export { resolveConfig, extractSchemaFromUrl, stripSchemaFromUrl, buildSchemaUrl, detectBaselineMigration } from './config.js'
export type { SquashConfig, ConfigFileShape, ResolveOptions } from './config.js'

export { applySquash } from './apply.js'
export type { ApplyResult, SchemaResult } from './apply.js'

export { generateBaseline } from './generate.js'
export type { GenerateOptions, GenerateResult } from './generate.js'
