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
  /** Ships switched off; the row opts in with `enabledRules`. */
  defaultOff?: boolean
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
  /** Ids of `defaultOff` rules the user switched on. */
  enabledRules?: string[]
  allowPatterns?: string[]
  rules?: ExtraRule[]
}

const CMD_HEAD = '(?:(?:^|[;&|(){}\\x60]|\\$\\()|(?:\\r?\\n))'

// Same, minus `|`: a command after a pipe consumes stdin, so a reader there is a filter, not file I/O.
const CMD_HEAD_STMT = '(?:(?:^|[;&(){}\\x60]|\\$\\()|(?:\\r?\\n))'

// A command may be reached through a path: /bin/cat, ./bin/rg, C:\tools\cat.exe.
const COMMAND_PATH = '(?:[^"\'\\s;&|()]*[\\\\/])?'

export const DEFAULT_TOOLS = ['pwsh', 'bash', 'ops_bash']

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// Short aliases match in command position only, so `-Type` and `git gc` pass.
function atCommandHead(name: string): RegExp {
  return new RegExp(
    `${CMD_HEAD}[ \\t]*&?[ \\t]*["']?${COMMAND_PATH}${escapeRegExp(name)}(?:\\.exe)?(?=["'\\s;|)&]|$)`,
    'i',
  )
}

// Same as {@link atCommandHead}, but a pipe does not open a command position:
// `git log | head -5` filters output, while `head -5 a.txt` reads a file.
function atStatementHead(name: string): RegExp {
  return new RegExp(
    `${CMD_HEAD_STMT}[ \\t]*&?[ \\t]*["']?${COMMAND_PATH}${escapeRegExp(name)}(?:\\.exe)?(?=["'\\s;|)&]|$)`,
    'i',
  )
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

/** Hints shared by several rules, so one wording serves every alias. */
const HINT = {
  grep: {
    en: 'Use the `grep` tool (`pattern` + `path` + `include`).',
    zh: '改用 `grep` 工具 (`pattern` + `path` + `include`).',
  },
  read: {
    en: 'Use the `read` tool (`offset` / `limit`).',
    zh: '改用 `read` 工具 (`offset` / `limit`).',
  },
  readStructured: {
    en: 'Use the `read` tool, or parse the file in code; importing data inside the shell is still a file read.',
    zh: '改用 `read` 工具, 或在代码里解析; 在 shell 内导入数据同样是读文件.',
  },
  find: {
    en: 'Use the `glob` tool with a bounded `path`; enumerating files recursively inside the shell bypasses it.',
    zh: '改用 `glob` 工具, 用 `path` 限定范围; 在 shell 内递归枚举文件等于绕过它.',
  },
  write: {
    en: 'Use the `write` or `edit` tool; writing files from the shell bypasses them.',
    zh: '改用 `write` 或 `edit` 工具; 在 shell 内改文件等于绕过它们.',
  },
  invokeExpression: {
    en: 'Write the command directly. Evaluating a string hides what actually runs and slips past every rule.',
    zh: '直接写要跑的命令; 字符串求值会掩盖真正执行的内容, 并绕过所有规则.',
  },
  nestedShell: {
    en: 'Run the command in the current shell instead of nesting another one; a nested shell hides the command from every rule.',
    zh: '直接在当前 shell 里写, 不要再套一层 shell; 套壳会把命令对规则藏起来.',
  },
  spin: {
    en: 'Do not spin inside the shell. Poll a port or endpoint; for a long task register it and read the job later.',
    zh: '不要在 shell 里空转: 就绪用端口或接口探测; 长任务注册成 job, 过一会儿再读.',
  },
  inlineRuntime: {
    en: 'Read files with the `read` tool and search with the `grep` tool; file access does not belong in an inline runtime script.',
    zh: '读文件用 `read` 工具, 搜内容用 `grep` 工具; 文件读取不从内联运行时脚本发起.',
  },
  wait: {
    en: 'Waiting inside the shell is not allowed. A background job notifies on completion, so do not wait or poll it every time; for a one-shot task that ends, read `job_output` again without `wait`; for a server or watcher that never exits, probe its port (`Test-NetConnection -Port`, `curl`). Use `schedule_create` for timed runs.',
    zh: '禁止在 shell 内空等. 后台任务结束会通知, 不用 wait 也不用每次轮询; 会结束的一次性任务, 稍后不带 `wait` 重读 `job_output`; 常驻服务或 watcher 不会自己停, 用端口探测 (`Test-NetConnection -Port` 或 `curl`). 定时执行用 `schedule_create`.',
  },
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
    hint: HINT.grep,
    test: hitBy(atCommandHead('sls')),
  },
  {
    id: 'search.findstr',
    group: 'textSearch',
    title: { en: '`findstr` searches file contents inside the shell', zh: '`findstr` 在 shell 内检索文件内容' },
    hint: HINT.grep,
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
    test: hitBy(atStatementHead('grep')),
  },
  {
    id: 'search.rg',
    group: 'textSearch',
    title: { en: '`rg` runs a search inside the shell', zh: '`rg` 在 shell 内执行检索' },
    hint: {
      en: 'Use the `grep` tool and bound it with `path` and `include`.',
      zh: '改用 `grep` 工具, 用 `path` 与 `include` 限定范围.',
    },
    test: hitBy(atStatementHead('rg')),
  },

  // fileSearch: recursive enumeration belongs to the glob tool.
  {
    id: 'search.recursive-enum',
    group: 'fileSearch',
    defaultOff: true,
    title: {
      en: 'A recursive file enumeration runs inside the shell',
      zh: '在 shell 内递归枚举文件',
    },
    hint: HINT.find,
    test: hitBy(/(?<![\w-])(?:Get-ChildItem|gci|ls|dir)(?![\w-])[^|;&\r\n]*\s(?:-(?:Recurse|R)\b|\/s\b)/i),
  },
  {
    id: 'search.find',
    group: 'fileSearch',
    defaultOff: true,
    title: {
      en: '`find` / `tree` walks the filesystem inside the shell',
      zh: '`find` / `tree` 在 shell 内遍历文件系统',
    },
    hint: HINT.find,
    test: hitBy(new RegExp(`${atStatementHead('find').source}|${atStatementHead('tree').source}`, 'i')),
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
    hint: HINT.read,
    test: hitBy(atCommandHead('gc')),
  },
  {
    id: 'read.cat',
    group: 'textRead',
    title: { en: '`cat` (Get-Content alias) reads a file inside the shell', zh: '`cat` (Get-Content 别名) 在 shell 内读取文件' },
    hint: HINT.read,
    test: hitBy(atStatementHead('cat')),
  },
  {
    id: 'read.type',
    group: 'textRead',
    title: { en: '`type` (Get-Content alias) reads a file inside the shell', zh: '`type` (Get-Content 别名) 在 shell 内读取文件' },
    hint: HINT.read,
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
    test: hitBy(atStatementHead('more')),
  },
  {
    id: 'read.head',
    group: 'textRead',
    title: { en: '`head` slices a file inside the shell', zh: '`head` 在 shell 内截取文件头部' },
    hint: { en: 'Use the `read` tool with `offset: 1` and `limit`.', zh: '改用 `read` 工具 (`offset: 1` + `limit`).' },
    test: hitBy(atStatementHead('head')),
  },
  {
    id: 'read.tail',
    group: 'textRead',
    title: { en: '`tail` slices a file inside the shell', zh: '`tail` 在 shell 内截取文件尾部' },
    hint: {
      en: 'Use the `read` tool: read the total line count first, then request the tail with `offset`. For logs use the MCP `tail`.',
      zh: '改用 `read` 工具: 先取总行数, 再用 `offset` 读尾部; 日志用 MCP 的 `tail`.',
    },
    test: hitBy(atStatementHead('tail')),
  },
  {
    id: 'read.less',
    group: 'textRead',
    defaultOff: true,
    title: { en: '`less` pages through a file inside the shell', zh: '`less` 在 shell 内分页读取文件' },
    hint: HINT.read,
    test: hitBy(atStatementHead('less')),
  },
  {
    id: 'read.most',
    group: 'textRead',
    defaultOff: true,
    title: { en: '`most` pages through a file inside the shell', zh: '`most` 在 shell 内分页读取文件' },
    hint: HINT.read,
    test: hitBy(atStatementHead('most')),
  },
  {
    id: 'read.Import-Csv',
    group: 'textRead',
    defaultOff: true,
    title: { en: '`Import-Csv` reads a file inside the shell', zh: '`Import-Csv` 在 shell 内读取文件' },
    hint: HINT.readStructured,
    test: hitBy(anywhere('Import-Csv')),
  },
  {
    id: 'read.Import-Clixml',
    group: 'textRead',
    defaultOff: true,
    title: { en: '`Import-Clixml` reads a file inside the shell', zh: '`Import-Clixml` 在 shell 内读取文件' },
    hint: HINT.readStructured,
    test: hitBy(anywhere('Import-Clixml')),
  },
  {
    id: 'read.Import-PowerShellDataFile',
    group: 'textRead',
    defaultOff: true,
    title: {
      en: '`Import-PowerShellDataFile` reads a file inside the shell',
      zh: '`Import-PowerShellDataFile` 在 shell 内读取文件',
    },
    hint: HINT.readStructured,
    test: hitBy(anywhere('Import-PowerShellDataFile')),
  },

  // fileWrite: the write / edit tools own file changes.
  {
    id: 'write.cmdlet',
    group: 'fileWrite',
    defaultOff: true,
    title: {
      en: '`Set-Content` / `Add-Content` / `Out-File` / `Tee-Object` writes a file inside the shell',
      zh: '`Set-Content` / `Add-Content` / `Out-File` / `Tee-Object` 在 shell 内改文件',
    },
    hint: HINT.write,
    test: hitBy(/(?<![\w-])(?:Set-Content|Add-Content|Out-File|Tee-Object)(?![\w-])/i),
  },
  {
    id: 'write.tee',
    group: 'fileWrite',
    defaultOff: true,
    title: { en: '`tee` / `sed -i` writes a file inside the shell', zh: '`tee` / `sed -i` 在 shell 内改文件' },
    hint: HINT.write,
    test: hitBy(
      new RegExp(`${atStatementHead('tee').source}|(?<![\\w-])sed[ \\t]+-[A-Za-z]*i[A-Za-z]*\\b`, 'i'),
    ),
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
    hint: HINT.inlineRuntime,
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
    hint: HINT.inlineRuntime,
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
    hint: HINT.inlineRuntime,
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
  {
    id: 'bypass.invoke-expression',
    group: 'runtimeBypass',
    defaultOff: true,
    title: {
      en: '`Invoke-Expression` / `Add-Type` executes code from a string',
      zh: '`Invoke-Expression` / `Add-Type` 从字符串执行代码',
    },
    hint: HINT.invokeExpression,
    test: hitBy(
      new RegExp(
        `${CMD_HEAD}[ \\t]*&?[ \\t]*["']?iex(?=["'\\s;|)&]|$)|(?<![\\w-])Invoke-Expression(?![\\w-])|(?<![\\w-])Add-Type(?![\\w-])|-(?:EncodedCommand|enc)\\b`,
        'i',
      ),
    ),
  },
  {
    id: 'bypass.nested-shell',
    group: 'runtimeBypass',
    defaultOff: true,
    title: {
      en: '`cmd /c` or `powershell -Command` nests another shell',
      zh: '`cmd /c` 或 `powershell -Command` 又套了一层 shell',
    },
    hint: HINT.nestedShell,
    test: hitBy(
      new RegExp(
        `${CMD_HEAD}[ \\t]*&?[ \\t]*["']?cmd(?:\\.exe)?[ \\t]+\\/[cC]\\b|${CMD_HEAD}[ \\t]*&?[ \\t]*["']?(?:pwsh|powershell)(?:\\.exe)?[ \\t]+-(?:Command|c)\\b`,
        'i',
      ),
    ),
  },

  // sleep
  {
    id: 'wait.Start-Sleep',
    group: 'sleep',
    title: { en: '`Start-Sleep` waits inside the shell', zh: '`Start-Sleep` 在 shell 内等待' },
    hint: HINT.wait,
    test: hitBy(anywhere('Start-Sleep')),
  },
  {
    id: 'wait.sleep',
    group: 'sleep',
    title: { en: '`sleep` (Start-Sleep alias) waits inside the shell', zh: '`sleep` (Start-Sleep 别名) 在 shell 内等待' },
    hint: HINT.wait,
    test: hitBy(atCommandHead('sleep')),
  },
  {
    id: 'wait.blocking-api',
    group: 'sleep',
    title: {
      en: 'A .NET blocking wait (`.Wait()`, `Task.Delay`, `Thread.Sleep`) runs inside the shell',
      zh: '在 shell 内用 .NET 阻塞等待 (`.Wait()`, `Task.Delay`, `Thread.Sleep`)',
    },
    hint: HINT.wait,
    test: hitBy(
      /\[(?:System\.)?Threading\.(?:Thread|Tasks\.Task|Tasks\.TaskFactory)\]::(?:Sleep|Delay|Wait|WaitAll|WaitAny)\b|\.\s*Wait\s*\(|\.\s*GetAwaiter\s*\(\s*\)\s*\.\s*GetResult\s*\(/i,
    ),
  },
  {
    id: 'wait.cmdlet',
    group: 'sleep',
    title: {
      en: '`Wait-Process` / `Wait-Job` / `Wait-Event` / `timeout /t` blocks inside the shell',
      zh: '`Wait-Process` / `Wait-Job` / `Wait-Event` / `timeout /t` 在 shell 内阻塞等待',
    },
    hint: HINT.wait,
    test: hitBy(
      new RegExp(
        `${CMD_HEAD}[ \\t]*&?[ \\t]*["']?(?:Wait-Process|Wait-Job|Wait-Event)(?=["'\\s;|)&]|$)|${CMD_HEAD}[ \\t]*timeout(?:\\.exe)?[ \\t]+\\/t\\b`,
        'i',
      ),
    ),
  },

  {
    id: 'wait.spin-loop',
    group: 'sleep',
    defaultOff: true,
    title: {
      en: 'The shell spins (`while ($true)`, `for (;;)`) or waits for input (`Read-Host`)',
      zh: '在 shell 内空转 (`while ($true)`, `for (;;)`) 或等输入 (`Read-Host`)',
    },
    hint: HINT.spin,
    test: hitBy(/(?<![\w-])while\s*\(\s*\$true\s*\)|(?<![\w-])for\s*\(\s*;\s*;\s*\)|(?<![\w-])Read-Host(?![\w-])/i),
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
  {
    id: 'output.exitcode-only',
    group: 'stderrMerge',
    scope: 'raw',
    title: {
      en: 'Output is discarded or truncated and only `$LASTEXITCODE` is kept',
      zh: '输出被丢弃或截断, 只看 `$LASTEXITCODE`',
    },
    hint: {
      en: 'Run the command once without discarding or truncating its output: the tool result already carries stdout and stderr. If a log must be kept, redirect it (`> out.txt`, `2>err.txt`) and `read` that file; do not re-run just to fetch logs.',
      zh: '不要丢弃或截断输出后再看退出码: 工具结果本身就带完整 stdout/stderr, 跑一次就够; 要留日志就重定向到文件 (`> out.txt`、`2>err.txt`) 再用 `read` 看, 不要为了拿日志重跑.',
    },
    test: hitWhen(
      /\$LASTEXITCODE/i,
      /\|\s*Select-Object\b[^|;&\r\n]*-+(?:First|Last)\b|\|\s*(?:head|tail)\b|\|\s*Out-Null\b|[12*]?\s*>\s*\$null\b|2>NUL/i,
      (api) => `$LASTEXITCODE after ${api.trim()}`,
    ),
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
  const enabledRules = new Set(
    Array.isArray(raw.enabledRules)
      ? raw.enabledRules.filter((entry) => typeof entry === 'string')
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
      ...BUILTIN_RULES.filter(
        (rule) => !disabledRules.has(rule.id) && (!rule.defaultOff || enabledRules.has(rule.id)),
      ),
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
      en: 'Do not block on `job_output`: a job notifies when it finishes, so no `wait` is needed. Read it again later only for a one-shot task that ends; for a server or watcher that never exits, probe the port (`Test-NetConnection -Port`, `curl`) instead.',
      zh: '不要阻塞读 `job_output`: 任务结束会通知, 不需要 `wait`; 只有会结束的一次性任务才稍后重读; 常驻服务或 watcher 不会自己停, 改用端口探测 (`Test-NetConnection -Port` 或 `curl`).',
    },
    when: (args) => args.wait === true,
  },
]

/** One rule as the configuration page lists it. */
export interface RuleCatalogEntry {
  id: string
  group: string
  title: LocalizedText
  defaultOff?: boolean
}

/** Every built-in rule, in declaration order; the browser half mirrors this list. */
export const RULE_CATALOG: RuleCatalogEntry[] = [...BUILTIN_RULES, ...BUILTIN_TOOL_RULES].map((rule) => ({
  id: rule.id,
  group: rule.group,
  title: typeof rule.title === 'string' ? { en: rule.title, zh: rule.title } : rule.title,
  defaultOff: 'defaultOff' in rule && rule.defaultOff === true,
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
