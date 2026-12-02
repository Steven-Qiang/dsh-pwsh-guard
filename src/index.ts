import Schema from '@deepseek-ai/schemastery'
import {
  DEFAULT_TOOLS,
  commandFrom,
  inspectCommand,
  inspectToolCall,
  normalizeSettings,
  type PluginConfig,
} from './rules.js'

export const name = 'pwsh-guard'

export const inject = ['tools']

/** Rule groups a row can switch off. */
const GROUPS = ['textSearch', 'fileSearch', 'textRead', 'fileWrite', 'runtimeBypass', 'sleep', 'stderrMerge', 'jobWait']

/**
 * Plugin configuration = the normalizer's own type. The volatile fields are the
 * ones the configuration page exposes; the Loader hands them to `apply` as refs,
 * so reads go through {@link plainConfig}. `rules` stays ordinary: nested
 * localized text does not fit a field form, so custom rules remain patch-only.
 */
export type Config = PluginConfig

/**
 * Config declared through Schemastery so Cordis validates the row and the
 * settings form can project it. The annotation is omitted because volatile
 * fields type their defaults as `Volatile<T>`, which {@link resolveConfig}
 * unwraps.
 */
export const Config = Schema.object({
  enabled: Schema.boolean().volatile().default(true).description('Block matching commands at all'),
  language: Schema.union(['auto', 'zh', 'en'])
    .volatile()
    .default('auto')
    .description('Message language'),
  tools: Schema.array(Schema.string())
    .volatile()
    .default([...DEFAULT_TOOLS])
    .description('Tools whose command line is inspected'),
  disabledGroups: Schema.array(Schema.string())
    .volatile()
    .default([])
    .description(`Rule groups to skip: ${GROUPS.join(', ')}`),
  disabledRules: Schema.array(Schema.string())
    .volatile()
    .default([])
    .description('Rule ids to skip one by one'),
  enabledRules: Schema.array(Schema.string())
    .volatile()
    .default([])
    .description('Ids of rules that ship switched off and are switched on here'),
  allowPatterns: Schema.array(Schema.string())
    .volatile()
    .default([])
    .description('Regexes that let a whole command through'),
  rules: Schema.array(
    Schema.object({
      id: Schema.string(),
      group: Schema.string(),
      title: Schema.any(),
      hint: Schema.any(),
      pattern: Schema.string().required(),
      flags: Schema.string(),
    }),
  )
    .volatile()
    .default([])
    .description('Custom rules, added from the configuration page or the patch'),
})

/** The runtime schema as a callable validator; the declared type carries `Volatile<T>` defaults. */
const validate = Config as unknown as (value: unknown) => Partial<Config>

/**
 * Unwrap a Loader Volatile ref into its value. A volatile Config field arrives
 * as a box whose `get()` the Loader swaps in place; a plain row config (tests,
 * older profiles) passes through unchanged.
 */
export function plainConfig(value: unknown): unknown {
  let current: unknown = value
  while (typeof current === 'function') current = (current as () => unknown)()
  if (current !== null && typeof current === 'object' && typeof (current as { get?: unknown }).get === 'function') {
    return plainConfig((current as { get: () => unknown }).get())
  }
  if (current === null || typeof current !== 'object') return current
  if (Array.isArray(current)) return current.map(plainConfig)
  return Object.fromEntries(
    Object.entries(current as Record<string, unknown>).map(([key, entry]) => [key, plainConfig(entry)]),
  )
}

/**
 * Apply schema defaults and unwrap refs, so callers always see plain values.
 *
 * @param raw - the row config as the Loader supplied it.
 * @returns the resolved config; an invalid row falls back to the schema defaults.
 */
export function resolveConfig(raw: unknown): Config {
  const plain = plainConfig(raw) ?? {}
  try {
    return plainConfig(validate(plain)) as Config
  } catch {
    return plainConfig(validate({})) as Config
  }
}

interface GuardExecution {
  name?: unknown
  arguments?: unknown
}

interface GuardContext {
  tools: {
    guard(guard: (execution: Readonly<GuardExecution>) => string | undefined): unknown
  }
  /** Present at runtime; carries the live, volatile Config refs. */
  fiber?: { config?: unknown }
  /** Host logger; invalid regexes are reported here instead of failing silently. */
  logger?: { warn?: (message: string) => void }
}

export function apply(ctx: GuardContext, config?: PluginConfig): void {
  // The row config is read again on every guard call, so a settings-page edit
  // takes effect on the next tool call without a reload.
  const current = (): ReturnType<typeof normalizeSettings> =>
    normalizeSettings(plainConfig(ctx.fiber?.config ?? config) as PluginConfig, (message) =>
      ctx.logger?.warn?.(message),
    )

  ctx.tools.guard((execution) => {
    try {
      if (!execution || typeof execution.name !== 'string') return undefined
      const settings = current()
      if (!settings.enabled) return undefined

      const toolDenial = inspectToolCall(execution.name, execution.arguments, settings)
      if (toolDenial) return toolDenial

      if (!settings.tools.has(execution.name)) return undefined
      return inspectCommand(commandFrom(execution.name, execution.arguments), settings)
    } catch {
      // Fail open: a broken guard must not block every shell call.
      return undefined
    }
  })
}
