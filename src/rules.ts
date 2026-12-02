export type Language = 'zh' | 'en'

export interface LocalizedText {
  en: string
  zh: string
}

/** Built-ins ship both languages; custom rules may pass a plain string. */
export type RuleText = string | LocalizedText

export interface RuleHit {
  matched: string
  index: number
}

export interface Rule {
  id: string
  group: string
  title: RuleText
  hint: RuleText
  /** `code` (default) matches with quoted spans blanked out; `raw` matches the original command. */
  scope?: 'raw' | 'code'
  test: (command: string) => RuleHit | null
}

/** A rule over a tool call's arguments, for tools that carry no command line. */
export interface ToolRule {
  id: string
  group: string
  tools: string[]
  title: RuleText
  hint: RuleText
  when: (args: Record<string, unknown>) => boolean
}

export interface Settings {
  enabled: boolean
  language: Language
  tools: Set<string>
  disabledGroups: Set<string>
  allowPatterns: RegExp[]
  rules: Rule[]
}

export interface ExtraRule {
  id?: string
  group?: string
  title?: RuleText
  hint?: RuleText
  pattern: string
  flags?: string
}

export interface PluginConfig {
  enabled?: boolean
  /** `auto` follows DSH_LOCALE, the host locale, then LANG/LC_ALL. */
  language?: Language | 'auto'
  tools?: string[]
  disabledGroups?: string[]
  /** Rule ids switched off one by one; the configuration page writes these. */
  disabledRules?: string[]
  allowPatterns?: string[]
  rules?: ExtraRule[]
}

const CMD_HEAD = '(?:^|[;&|(){}\\x60]|\\$\\()'

export const DEFAULT_TOOLS = ['pwsh', 'bash', 'ops_bash']

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// Short aliases match in command position only, so `-Type` and `git gc` pass.
function atCommandHead(name: string): RegExp {
  return new RegExp(`${CMD_HEAD}[ \\t]*&?[ \\t]*["']?${escapeRegExp(name)}(?=["'\\s;|)&]|$)`, 'i')
}

// Full cmdlet names cannot collide with other words.
function anywhere(name: string): RegExp {
  return new RegExp(`(?<![\\w-])${escapeRegExp(name)}(?![\\w-])`, 'i')
}

function hitBy(regex: RegExp) {
  return (command: string): RuleHit | null => {
    const match = regex.exec(command)
    return match ? { matched: match[0], index: match.index } : null
  }
}

// Two conditions: an interpreter call that also touches a file-reading API.
function hitWhen(trigger: RegExp, api: RegExp, describe: (api: string) => string) {
  return (command: string): RuleHit | null => {
    if (!trigger.test(command)) return null
    const match = api.exec(command)
    return match ? { matched: describe(match[0]), index: match.index } : null
  }
}

// Blank out quoted spans, keeping the length so indexes stay aligned. A command
// mentioned inside a string is not a command being run.
export function stripQuoted(command: string): string {
  const chars = command.split('')
  let quote: string | null = null
  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index]
    if (quote) {
      chars[index] = ' '
      if (quote === '"' && char === '`' && index + 1 < chars.length) {
        index += 1
        chars[index] = ' '
        continue
      }
      if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      chars[index] = ' '
    }
  }
  return chars.join('')
}

function envOf(): Record<string, string | undefined> {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  return proc?.env ?? {}
}

function languageOf(value: string | undefined): Language | null {
  if (!value) return null
  const normalized = value.toLowerCase()
  if (normalized.startsWith('zh')) return 'zh'
  if (normalized.startsWith('en')) return 'en'
  return null
}

function hostLocale(): string | undefined {
  try {
    return new Intl.DateTimeFormat().resolvedOptions().locale
  } catch {
    return undefined
  }
}

export function detectLanguage(explicit: unknown): Language {
  if (explicit === 'zh' || explicit === 'en') return explicit

  const env = envOf()
  const fromDs = languageOf(env.DSH_LOCALE)
  if (fromDs) return fromDs

  const fromHost = languageOf(hostLocale())
  if (fromHost) return fromHost

  for (const key of ['LANGUAGE', 'LC_ALL', 'LC_MESSAGES', 'LANG']) {
    const found = languageOf(env[key])
    if (found) return found
  }

  return 'en'
}

function pick(text: RuleText, language: Language): string {
  return typeof text === 'string' ? text : text[language]
}

const BUILTIN_RULES: Rule[] = [
  // textSearch
  {
    id: 'search.Select-String',
    group: 'textSearch',
    title: {
      en: '`Select-String` searches file contents inside the shell',
      zh: '`Select-String` 在 shell 内检索文件内容',
    },
    hint: {
      en: 'Use the `grep` tool: pass `pattern` and bound it with `path` and `include`. Use `glob` to locate files by path.',
      zh: '改用 `grep` 工具, 给出 `pattern`, 用 `path` 与 `include` 限定范围; 按路径找文件用 `glob`.',
    },
    test: hitBy(anywhere('Select-String')),
  },
  {
    id: 'search.sls',
    group: 'textSearch',
    title: {
      en: '`sls` (Select-String alias) searches file contents inside the shell',
      zh: '`sls` (Select-String 别名) 在 shell 内检索文件内容',
    },
    hint: { en: 'Use the `grep` tool (`pattern` + `path` + `include`).', zh: '改用 `grep` 工具 (`pattern` + `path` + `include`).' },
    test: hitBy(atCommandHead('sls')),
  },
  {
    id: 'search.findstr',
    group: 'textSearch',
    title: { en: '`findstr` searches file contents inside the shell', zh: '`findstr` 在 shell 内检索文件内容' },
    hint: { en: 'Use the `grep` tool (`pattern` + `path` + `include`).', zh: '改用 `grep` 工具 (`pattern` + `path` + `include`).' },
    test: hitBy(anywhere('findstr')),
  },
  {
    id: 'search.grep',
    group: 'textSearch',
    title: { en: '`grep` runs a search inside the shell', zh: '`grep` 在 shell 内执行检索' },
    hint: {
      en: 'Use the `grep` tool (`pattern` + `path` + `include`); `git grep` is not blocked.',
      zh: '改用 `grep` 工具 (`pattern` + `path` + `include`); `git grep` 不在拦截范围.',
    },
    test: hitBy(atCommandHead('grep')),
  },
  {
    id: 'search.rg',
    group: 'textSearch',
    title: { en: '`rg` runs a search inside the shell', zh: '`rg` 在 shell 内执行检索' },
    hint: {
      en: 'Use the `grep` tool and bound it with `path` and `include`.',
      zh: '改用 `grep` 工具, 用 `path` 与 `include` 限定范围.',
    },
    test: hitBy(atCommandHead('rg')),
  },

  // textRead
  {
    id: 'read.Get-Content',
    group: 'textRead',
    title: {
      en: '`Get-Content` reads a file inside the shell',
      zh: '`Get-Content` 在 shell 内读取文件',
    },
    hint: {
      en: 'Use the `read` tool (`offset` / `limit`); for server logs use the read-only MCP tools (`cat` / `tail` / `grep`).',
      zh: '改用 `read` 工具 (`offset` / `limit`); 服务器日志用只读 MCP 的 `cat` / `tail` / `grep`.',
    },
    test: hitBy(anywhere('Get-Content')),
  },
  {
    id: 'read.gc',
    group: 'textRead',
    title: { en: '`gc` (Get-Content alias) reads a file inside the shell', zh: '`gc` (Get-Content 别名) 在 shell 内读取文件' },
    hint: { en: 'Use the `read` tool (`offset` / `limit`).', zh: '改用 `read` 工具 (`offset` / `limit`).' },
    test: hitBy(atCommandHead('gc')),
  },
  {
    id: 'read.cat',
    group: 'textRead',
    title: { en: '`cat` (Get-Content alias) reads a file inside the shell', zh: '`cat` (Get-Content 别名) 在 shell 内读取文件' },
    hint: { en: 'Use the `read` tool (`offset` / `limit`).', zh: '改用 `read` 工具 (`offset` / `limit`).' },
    test: hitBy(atCommandHead('cat')),
  },
  {
    id: 'read.type',
    group: 'textRead',
    title: { en: '`type` (Get-Content alias) reads a file inside the shell', zh: '`type` (Get-Content 别名) 在 shell 内读取文件' },
    hint: { en: 'Use the `read` tool (`offset` / `limit`).', zh: '改用 `read` 工具 (`offset` / `limit`).' },
    test: hitBy(atCommandHead('type')),
  },
  {
    id: 'read.more',
    group: 'textRead',
    title: { en: '`more` pages through a file inside the shell', zh: '`more` 在 shell 内分页读取文件' },
    hint: {
      en: 'Use the `read` tool with `offset` and `limit`.',
      zh: '改用 `read` 工具 (`offset` / `limit`).',
    },
    test: hitBy(atCommandHead('more')),
  },
  {
    id: 'read.head',
    group: 'textRead',
    title: { en: '`head` slices a file inside the shell', zh: '`head` 在 shell 内截取文件头部' },
    hint: { en: 'Use the `read` tool with `offset: 1` and `limit`.', zh: '改用 `read` 工具 (`offset: 1` + `limit`).' },
    test: hitBy(atCommandHead('head')),
  },
  {
    id: 'read.tail',
    group: 'textRead',
    title: { en: '`tail` slices a file inside the shell', zh: '`tail` 在 shell 内截取文件尾部' },
    hint: {
      en: 'Use the `read` tool: read the total line count first, then request the tail with `offset`. For logs use the MCP `tail`.',
      zh: '改用 `read` 工具: 先取总行数, 再用 `offset` 读尾部; 日志用 MCP 的 `tail`.',
    },
    test: hitBy(atCommandHead('tail')),
  },

  // runtimeBypass: script bodies live inside quotes, so these read the raw command.
  {
    id: 'bypass.node-eval',
    group: 'runtimeBypass',
    scope: 'raw',
    title: {
      en: '`node -e` / `node --eval` reads a file from a script body',
      zh: '`node -e` / `node --eval` 通过脚本体读取文件',
    },
    hint: {
      en: 'Read files with the `read` tool and search with the `grep` tool; file access does not belong in an inline runtime script.',
      zh: '读文件用 `read` 工具, 搜内容用 `grep` 工具; 文件读取不从内联运行时脚本发起.',
    },
    test: hitWhen(
      /\bnode(?:\.exe)?\b[^|;&\r\n]*\s(?:-e|-p|--eval|--print)\b/i,
      /(require\s*\(\s*['"](?:node:)?fs|from\s+['"]node:fs|readFileSync|readFile\b|createReadStream|readdir\b|readdirSync|statSync|existsSync)/,
      (api) => `node -e ... ${api} ...`,
    ),
  },
  {
    id: 'bypass.python-c',
    group: 'runtimeBypass',
    scope: 'raw',
    title: { en: '`python -c` reads a file from a script body', zh: '`python -c` 通过脚本体读取文件' },
    hint: {
      en: 'Read files with the `read` tool and search with the `grep` tool; file access does not belong in an inline runtime script.',
      zh: '读文件用 `read` 工具, 搜内容用 `grep` 工具; 文件读取不从内联运行时脚本发起.',
    },
    test: hitWhen(
      /\b(?:python|python3|py)(?:\.exe)?\b[^|;&\r\n]*\s-c\b/i,
      /(open\s*\(|Path\s*\(|\bread_text\b|\bread_bytes\b|glob\.|\bos\.walk\b|\bfileinput\b)/,
      (api) => `python -c ... ${api} ...`,
    ),
  },
  {
    id: 'bypass.php-r',
    group: 'runtimeBypass',
    scope: 'raw',
    title: { en: '`php -r` reads a file from a script body', zh: '`php -r` 通过脚本体读取文件' },
    hint: {
      en: 'Read files with the `read` tool and search with the `grep` tool; file access does not belong in an inline runtime script.',
      zh: '读文件用 `read` 工具, 搜内容用 `grep` 工具; 文件读取不从内联运行时脚本发起.',
    },
    test: hitWhen(
      /\bphp(?:\.exe)?\b[^|;&\r\n]*\s-r\b/i,
      /(file_get_contents|fopen\s*\(|fgets\s*\(|fread\s*\(|scandir\s*\(|glob\s*\(|SplFileObject)/,
      (api) => `php -r ... ${api} ...`,
    ),
  },
  {
    id: 'bypass.dotnet-io',
    group: 'runtimeBypass',
    title: {
      en: '.NET file API (`[IO.File]::...`) reads a file inside the shell',
      zh: '.NET 文件 API (`[IO.File]::...`) 在 shell 内读取文件',
    },
    hint: {
      en: 'Use the `read` tool; reading files is not a shell operation.',
      zh: '改用 `read` 工具; 文件读取不属于 shell 操作.',
    },
    test: hitBy(
      /\[(?:System\.)?IO\.(?:File|Directory)\]::(?:Read\w*|Open\w*|GetFiles|GetDirectories|Enumerate\w*)/i,
    ),
  },

  // sleep
  {
    id: 'wait.Start-Sleep',
    group: 'sleep',
    title: { en: '`Start-Sleep` waits inside the shell', zh: '`Start-Sleep` 在 shell 内等待' },
    hint: {
      en: 'Waiting inside the shell is not allowed. Poll a service port or endpoint until it answers; read `job_output` again for a background job; use `schedule_create` for timed runs.',
      zh: '禁止在 shell 内空等: 服务就绪用端口或接口探测; 后台任务稍后重读 `job_output`; 定时执行用 `schedule_create`.',
    },
    test: hitBy(anywhere('Start-Sleep')),
  },
  {
    id: 'wait.sleep',
    group: 'sleep',
    title: { en: '`sleep` (Start-Sleep alias) waits inside the shell', zh: '`sleep` (Start-Sleep 别名) 在 shell 内等待' },
    hint: {
      en: 'Waiting inside the shell is not allowed. Poll a service port or endpoint until it answers; read `job_output` again for a background job; use `schedule_create` for timed runs.',
      zh: '禁止在 shell 内空等: 服务就绪用端口或接口探测; 后台任务稍后重读 `job_output`; 定时执行用 `schedule_create`.',
    },
    test: hitBy(atCommandHead('sleep')),
  },

  // stderrMerge
  {
    id: 'pipeline.stderr-merge',
    group: 'stderrMerge',
    title: {
      en: 'stderr is merged with `2>&1` and then piped',
      zh: '命令把 stderr 用 `2>&1` 合并后又接入管道',
    },
    hint: {
      en: 'Remove `2>&1`: judge success by `$LASTEXITCODE`; when stderr must be kept, redirect it to a file with `2>err.txt`.',
      zh: '去掉 `2>&1`: 成败看 `$LASTEXITCODE`; 需要保留 stderr 时用 `2>err.txt` 单独落文件.',
    },
    test: hitBy(/2>&1[^\r\n]{0,400}\|/),
  },
]

// Invalid patterns are dropped rather than failing activation; the Host log gets a warning.
function compileCustomRules(entries: unknown, warn?: (message: string) => void): Rule[] {
  if (!Array.isArray(entries)) return []
  const compiled: Rule[] = []
  for (const entry of entries as ExtraRule[]) {
    if (!entry || typeof entry !== 'object' || typeof entry.pattern !== 'string') continue
    if (entry.pattern.trim() === '') continue
    let regex: RegExp
    try {
      regex = new RegExp(entry.pattern, typeof entry.flags === 'string' ? entry.flags : 'i')
    } catch {
      warn?.(`pwsh-guard: custom rule ignored, invalid pattern: ${entry.pattern}`)
      continue
    }
    const title = entry.title
    const hint = entry.hint
    compiled.push({
      id: typeof entry.id === 'string' && entry.id !== '' ? entry.id : `custom.${compiled.length}`,
      group: typeof entry.group === 'string' && entry.group !== '' ? entry.group : 'custom',
      title: title ?? {
        en: `command matches a custom rule /${entry.pattern}/`,
        zh: `命令命中自定义规则 /${entry.pattern}/`,
      },
      hint: hint ?? {
        en: 'This construct is blocked by a custom rule; use the supported tool instead.',
        zh: '该写法被自定义规则禁用; 改用受支持的工具.',
      },
      test: hitBy(regex),
    })
  }
  return compiled
}

export function normalizeSettings(
  config: unknown,
  warn?: (message: string) => void,
): Settings {
  const raw = (
    config && typeof config === 'object' && !Array.isArray(config) ? config : {}
  ) as PluginConfig

  const toolNames = Array.isArray(raw.tools)
    ? raw.tools.filter((entry) => typeof entry === 'string' && entry.trim() !== '')
    : []
  const disabledGroups = new Set(
    Array.isArray(raw.disabledGroups)
      ? raw.disabledGroups.filter((entry) => typeof entry === 'string')
      : [],
  )
  const disabledRules = new Set(
    Array.isArray(raw.disabledRules)
      ? raw.disabledRules.filter((entry) => typeof entry === 'string')
      : [],
  )

  const allowPatterns: RegExp[] = []
  if (Array.isArray(raw.allowPatterns)) {
    for (const pattern of raw.allowPatterns) {
      if (typeof pattern !== 'string' || pattern.trim() === '') continue
      try {
        allowPatterns.push(new RegExp(pattern, 'i'))
      } catch {
        warn?.(`pwsh-guard: allow pattern ignored, invalid regex: ${pattern}`)
      }
    }
  }

  return {
    enabled: raw.enabled !== false,
    language: detectLanguage(raw.language),
    tools: new Set(toolNames.length > 0 ? toolNames : DEFAULT_TOOLS),
    disabledGroups,
    allowPatterns,
    rules: [
      ...compileCustomRules(raw.rules, warn).filter((rule) => !disabledRules.has(rule.id)),
      ...BUILTIN_RULES.filter((rule) => !disabledRules.has(rule.id)),
    ],
  }
}

export function commandFrom(toolName: string, args: unknown): string | undefined {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return undefined
  const value = (args as Record<string, unknown>)[toolName === 'terminal_send' ? 'text' : 'command']
  return typeof value === 'string' ? value : undefined
}

const SNIPPET_LIMIT = 80

// Blocking on a job hides a long-running server behind a call that never returns.
const BUILTIN_TOOL_RULES: ToolRule[] = [
  {
    id: 'job.wait',
    group: 'jobWait',
    tools: ['job_output'],
    title: {
      en: '`job_output` is called with `wait: true`',
      zh: '`job_output` 传 `wait: true` 阻塞等待',
    },
    hint: {
      en: 'Do not wait on a job inside the call. For a long-running service, poll its port (`Test-NetConnection -Port`, `curl`) until ready; otherwise read `job_output` again without `wait`.',
      zh: '不要在调用内阻塞等待: 常驻服务用端口探测 (`Test-NetConnection -Port` 或 `curl`) 确认就绪; 其它任务稍后不带 `wait` 重读 `job_output`.',
    },
    when: (args) => args.wait === true,
  },
]

/** One rule as the configuration page lists it. */
export interface RuleCatalogEntry {
  id: string
  group: string
  title: LocalizedText
}

/** Every built-in rule, in declaration order; the browser half mirrors this list. */
export const RULE_CATALOG: RuleCatalogEntry[] = [...BUILTIN_RULES, ...BUILTIN_TOOL_RULES].map((rule) => ({
  id: rule.id,
  group: rule.group,
  title: typeof rule.title === 'string' ? { en: rule.title, zh: rule.title } : rule.title,
}))

const MESSAGE = {
  zh: {
    headline: (title: string) => `[pwsh-guard] 已拦截: ${title}`,
    matched: (snippet: string) => `命中片段: ${snippet}`,
    tool: '工具',
    note: (id: string) => `(规则 ${id}; 不要改用等价写法绕过; 确需放行由用户调整 pwsh-guard 的 config)`,
  },
  en: {
    headline: (title: string) => `[pwsh-guard] Blocked: ${title}`,
    matched: (snippet: string) => `Matched: ${snippet}`,
    tool: 'Tool',
    note: (id: string) =>
      `(rule ${id}; do not work around it with an equivalent construct; the user changes the pwsh-guard config if it must be allowed)`,
  },
}

function formatDenial(rule: Rule, hit: RuleHit, command: string, language: Language): string {
  const raw =
    typeof hit.index === 'number' ? command.slice(hit.index, hit.index + 120) : String(hit.matched)
  const snippet = raw.replace(/\s+/g, ' ').trim().slice(0, SNIPPET_LIMIT) || String(hit.matched)
  const text = MESSAGE[language]
  return [
    text.headline(pick(rule.title, language)),
    text.matched(snippet),
    pick(rule.hint, language),
    text.note(rule.id),
  ].join('\n')
}

export function inspectCommand(command: unknown, settings: Settings): string | undefined {
  if (typeof command !== 'string' || command.trim() === '') return undefined
  if (settings.allowPatterns.some((pattern) => pattern.test(command))) return undefined

  const views: Record<'raw' | 'code', string> = { raw: command, code: stripQuoted(command) }

  for (const rule of settings.rules) {
    if (settings.disabledGroups.has(rule.group)) continue
    let hit: RuleHit | null
    try {
      hit = rule.test(views[rule.scope === 'raw' ? 'raw' : 'code'])
    } catch {
      hit = null
    }
    if (hit) return formatDenial(rule, hit, command, settings.language)
  }
  return undefined
}

function formatToolDenial(rule: ToolRule, toolName: string, language: Language): string {
  const text = MESSAGE[language]
  return [
    text.headline(pick(rule.title, language)),
    `${text.tool}: ${toolName}`,
    pick(rule.hint, language),
    text.note(rule.id),
  ].join('\n')
}

/** Rules that judge a tool call by its arguments, independent of any shell command. */
export function inspectToolCall(
  toolName: unknown,
  args: unknown,
  settings: Settings,
): string | undefined {
  if (typeof toolName !== 'string' || toolName === '') return undefined
  if (!args || typeof args !== 'object' || Array.isArray(args)) return undefined
  const record = args as Record<string, unknown>

  for (const rule of BUILTIN_TOOL_RULES) {
    if (settings.disabledGroups.has(rule.group)) continue
    if (!rule.tools.includes(toolName)) continue
    let matched: boolean
    try {
      matched = rule.when(record)
    } catch {
      matched = false
    }
    if (matched) return formatToolDenial(rule, toolName, settings.language)
  }
  return undefined
}
