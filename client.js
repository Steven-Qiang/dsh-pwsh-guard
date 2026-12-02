/**
 * Browser half of dsh-pwsh-guard: the row's configuration form on the Plugins
 * page. Values are read from and written to the Host settings service through
 * `ctx.configForms`; the Host half re-reads the volatile Config on every guard
 * call, so a saved change applies without a reload.
 *
 * The page edits every switch the guard exposes: the global toggle, the message
 * language, the inspected tools, each built-in rule, extra rules, and the
 * allow-list patterns. Invalid regexes are reported inline and block the save,
 * because the Host would otherwise drop them silently.
 *
 * Loaded by the DSH client module loader, not by Node.
 */
window.__ModuleLoader__.load({
  id: 'dsh-pwsh-guard',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const h = React.createElement
    const PKG = 'dsh-pwsh-guard'
    const ENTRY = 'pwsh-guard'
    const ROW_KEY = PKG + '#' + ENTRY
    const STYLE_ID = 'dsh-pwsh-guard-settings-styles'

    const BUILTIN_TOOLS = ['pwsh', 'bash', 'ops_bash']
    const GROUPS = [
      { id: 'textSearch', en: 'Text-search commands', zh: '文本搜索命令' },
      { id: 'fileSearch', en: 'File-enumeration commands', zh: '文件枚举命令' },
      { id: 'textRead', en: 'File-reading commands', zh: '读文件命令' },
      { id: 'fileWrite', en: 'File-write commands', zh: '写文件命令' },
      { id: 'runtimeBypass', en: 'Interpreter bypass', zh: '脚本绕过' },
      { id: 'sleep', en: 'Sleep commands', zh: '空等 (sleep)' },
      { id: 'stderrMerge', en: 'stderr merge (2>&1)', zh: 'stderr 合并 (2>&1)' },
      { id: 'jobWait', en: 'Blocking job wait', zh: '阻塞等任务' },
    ]
    // Mirrors RULE_CATALOG in src/rules.ts; test/client-render.mjs fails when the two drift.
    const RULE_CATALOG = [
      { id: 'search.Select-String', group: 'textSearch', en: '`Select-String` searches file contents inside the shell', zh: '`Select-String` 在 shell 内检索文件内容' },
      { id: 'search.sls', group: 'textSearch', en: '`sls` (Select-String alias) searches file contents inside the shell', zh: '`sls` (Select-String 别名) 在 shell 内检索文件内容' },
      { id: 'search.findstr', group: 'textSearch', en: '`findstr` searches file contents inside the shell', zh: '`findstr` 在 shell 内检索文件内容' },
      { id: 'search.grep', group: 'textSearch', en: '`grep` runs a search inside the shell', zh: '`grep` 在 shell 内执行检索' },
      { id: 'search.rg', group: 'textSearch', en: '`rg` runs a search inside the shell', zh: '`rg` 在 shell 内执行检索' },
      { id: 'search.recursive-enum', group: 'fileSearch', defaultOff: true, en: 'A recursive file enumeration runs inside the shell', zh: '在 shell 内递归枚举文件' },
      { id: 'search.find', group: 'fileSearch', defaultOff: true, en: '`find` / `tree` walks the filesystem inside the shell', zh: '`find` / `tree` 在 shell 内遍历文件系统' },
      { id: 'read.Get-Content', group: 'textRead', en: '`Get-Content` reads a file inside the shell', zh: '`Get-Content` 在 shell 内读取文件' },
      { id: 'read.gc', group: 'textRead', en: '`gc` (Get-Content alias) reads a file inside the shell', zh: '`gc` (Get-Content 别名) 在 shell 内读取文件' },
      { id: 'read.cat', group: 'textRead', en: '`cat` (Get-Content alias) reads a file inside the shell', zh: '`cat` (Get-Content 别名) 在 shell 内读取文件' },
      { id: 'read.type', group: 'textRead', en: '`type` (Get-Content alias) reads a file inside the shell', zh: '`type` (Get-Content 别名) 在 shell 内读取文件' },
      { id: 'read.more', group: 'textRead', en: '`more` pages through a file inside the shell', zh: '`more` 在 shell 内分页读取文件' },
      { id: 'read.head', group: 'textRead', en: '`head` slices a file inside the shell', zh: '`head` 在 shell 内截取文件头部' },
      { id: 'read.tail', group: 'textRead', en: '`tail` slices a file inside the shell', zh: '`tail` 在 shell 内截取文件尾部' },
      { id: 'read.less', group: 'textRead', defaultOff: true, en: '`less` pages through a file inside the shell', zh: '`less` 在 shell 内分页读取文件' },
      { id: 'read.most', group: 'textRead', defaultOff: true, en: '`most` pages through a file inside the shell', zh: '`most` 在 shell 内分页读取文件' },
      { id: 'read.Import-Csv', group: 'textRead', defaultOff: true, en: '`Import-Csv` reads a file inside the shell', zh: '`Import-Csv` 在 shell 内读取文件' },
      { id: 'read.Import-Clixml', group: 'textRead', defaultOff: true, en: '`Import-Clixml` reads a file inside the shell', zh: '`Import-Clixml` 在 shell 内读取文件' },
      { id: 'read.Import-PowerShellDataFile', group: 'textRead', defaultOff: true, en: '`Import-PowerShellDataFile` reads a file inside the shell', zh: '`Import-PowerShellDataFile` 在 shell 内读取文件' },
      { id: 'write.cmdlet', group: 'fileWrite', defaultOff: true, en: '`Set-Content` / `Add-Content` / `Out-File` / `Tee-Object` writes a file inside the shell', zh: '`Set-Content` / `Add-Content` / `Out-File` / `Tee-Object` 在 shell 内改文件' },
      { id: 'write.tee', group: 'fileWrite', defaultOff: true, en: '`tee` / `sed -i` writes a file inside the shell', zh: '`tee` / `sed -i` 在 shell 内改文件' },
      { id: 'bypass.node-eval', group: 'runtimeBypass', en: '`node -e` / `node --eval` reads a file from a script body', zh: '`node -e` / `node --eval` 通过脚本体读取文件' },
      { id: 'bypass.python-c', group: 'runtimeBypass', en: '`python -c` reads a file from a script body', zh: '`python -c` 通过脚本体读取文件' },
      { id: 'bypass.php-r', group: 'runtimeBypass', en: '`php -r` reads a file from a script body', zh: '`php -r` 通过脚本体读取文件' },
      { id: 'bypass.dotnet-io', group: 'runtimeBypass', en: '.NET file API (`[IO.File]::...`) reads a file inside the shell', zh: '.NET 文件 API (`[IO.File]::...`) 在 shell 内读取文件' },
      { id: 'bypass.invoke-expression', group: 'runtimeBypass', defaultOff: true, en: '`Invoke-Expression` / `Add-Type` executes code from a string', zh: '`Invoke-Expression` / `Add-Type` 从字符串执行代码' },
      { id: 'bypass.nested-shell', group: 'runtimeBypass', defaultOff: true, en: '`cmd /c` or `powershell -Command` nests another shell', zh: '`cmd /c` 或 `powershell -Command` 又套了一层 shell' },
      { id: 'wait.Start-Sleep', group: 'sleep', en: '`Start-Sleep` waits inside the shell', zh: '`Start-Sleep` 在 shell 内等待' },
      { id: 'wait.sleep', group: 'sleep', en: '`sleep` (Start-Sleep alias) waits inside the shell', zh: '`sleep` (Start-Sleep 别名) 在 shell 内等待' },
      { id: 'wait.blocking-api', group: 'sleep', en: 'A .NET blocking wait (`.Wait()`, `Task.Delay`, `Thread.Sleep`) runs inside the shell', zh: '在 shell 内用 .NET 阻塞等待 (`.Wait()`, `Task.Delay`, `Thread.Sleep`)' },
      { id: 'wait.cmdlet', group: 'sleep', en: '`Wait-Process` / `Wait-Job` / `Wait-Event` / `timeout /t` blocks inside the shell', zh: '`Wait-Process` / `Wait-Job` / `Wait-Event` / `timeout /t` 在 shell 内阻塞等待' },
      { id: 'wait.spin-loop', group: 'sleep', defaultOff: true, en: 'The shell spins (`while ($true)`, `for (;;)`) or waits for input (`Read-Host`)', zh: '在 shell 内空转 (`while ($true)`, `for (;;)`) 或等输入 (`Read-Host`)' },
      { id: 'pipeline.stderr-merge', group: 'stderrMerge', en: 'stderr is merged with `2>&1` and then piped', zh: '命令把 stderr 用 `2>&1` 合并后又接入管道' },
      { id: 'output.exitcode-only', group: 'stderrMerge', en: 'Output is discarded or truncated and only `$LASTEXITCODE` is kept', zh: '输出被丢弃或截断, 只看 `$LASTEXITCODE`' },
      { id: 'job.wait', group: 'jobWait', en: '`job_output` is called with `wait: true`', zh: '`job_output` 传 `wait: true` 阻塞等待' },
    ]

    const en = {
      enabled: 'Block matching commands at all',
      language: 'Message language',
      tools: 'Tools to inspect',
      addTool: 'Tool name',
      add: 'Add',
      remove: 'Remove',
      rules: 'Rules',
      rulesHint: 'Uncheck a rule to stop blocking it; the rule id stays visible as the tooltip',
      filterRules: 'Filter rules',
      allOn: 'All on',
      allOff: 'All off',
      groupOn: 'on',
      groupOff: 'off',
      customRules: 'Extra rules',
      customRulesHint: 'A command matching any pattern here is blocked; patterns are case-insensitive unless flags say otherwise',
      pattern: 'Regex',
      ruleTitle: 'Title (optional)',
      ruleFlags: 'Flags (optional)',
      addRule: 'Add rule',
      noRules: 'No extra rule',
      patterns: 'Allow patterns (regex)',
      patternsHint: 'A command matching any pattern passes; case-insensitive',
      addPattern: 'Regex, for example ^git commit',
      reset: 'Reset',
      save: 'Save',
      saving: 'Saving...',
      saved: 'Saved',
      unsaved: 'Unsaved changes',
      loading: 'Loading...',
      unavailable: 'Configuration is not writable in this deployment.',
      failed: 'Save failed',
      invalidRegex: 'Invalid regex',
      patternRequired: 'Regex is required',
      toolsRequired: 'At least one tool must be inspected',
      summary: 'Reject shell text I/O and blocking waits, and point the agent at read / grep / glob.',
    }
    const zh = {
      enabled: '启用拦截',
      language: '提示语言',
      tools: '受管工具',
      addTool: '工具名',
      add: '添加',
      remove: '移除',
      rules: '规则开关',
      rulesHint: '取消勾选即关闭该条拦截; 鼠标悬停可看规则 id',
      filterRules: '过滤规则',
      allOn: '全部开启',
      allOff: '全部关闭',
      groupOn: '全开',
      groupOff: '全关',
      customRules: '追加规则',
      customRulesHint: '命中任一正则即拦截; 除非单独指定 flags, 否则不区分大小写',
      pattern: '正则',
      ruleTitle: '标题 (可选)',
      ruleFlags: 'flags (可选)',
      addRule: '添加规则',
      noRules: '暂无追加规则',
      patterns: '放行正则',
      patternsHint: '命令命中任一正则就整体放行, 不区分大小写',
      addPattern: '正则, 例如 ^git commit',
      reset: '恢复默认',
      save: '保存',
      saving: '保存中...',
      saved: '已保存',
      unsaved: '有未保存的改动',
      loading: '载入中...',
      unavailable: '当前部署不允许改这项配置.',
      failed: '保存失败',
      invalidRegex: '正则无效',
      patternRequired: '正则不能为空',
      toolsRequired: '至少要保留一个受管工具',
      summary: '拦截 shell 里的文本读写与空等, 提示模型改用 read / grep / glob.',
    }

    const LANGUAGE_OPTIONS = [
      { value: 'auto', en: 'Follow the host locale', zh: '跟随宿主语言' },
      { value: 'zh', en: 'Chinese', zh: '中文' },
      { value: 'en', en: 'English', zh: '英文' },
    ]

    const dict = () => {
      const lang = String((typeof navigator !== 'undefined' && navigator.language) || 'en').toLowerCase()
      return lang.startsWith('zh') ? zh : en
    }

    const DEFAULTS = {
      enabled: true,
      language: 'auto',
      tools: [...BUILTIN_TOOLS],
      rulesOff: [],
      rulesOn: [],
      groupsOff: [],
      patterns: [],
      customRules: [],
    }

    const CSS = `
.pwg-form { display: flex; flex-direction: column; gap: 12px; padding: 12px 0; }
.pwg-field { display: flex; flex-direction: column; gap: 6px; }
.pwg-field > label { font-size: 13px; color: var(--dsw-alias-label-secondary); }
.pwg-checks { display: flex; flex-wrap: wrap; gap: 8px 18px; padding: 2px 0; }
.pwg-check { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--dsw-alias-label-primary); }
.pwg-input { height: 34px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-3); color: var(--dsw-alias-label-primary); border-radius: 8px; padding: 0 12px; font-size: 13px; outline: none; }
.pwg-input:focus { border-color: var(--dsw-alias-brand-primary); }
.pwg-select { height: 34px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-3); color: var(--dsw-alias-label-primary); border-radius: 8px; padding: 0 10px; font-size: 13px; }
.pwg-chips { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 4px; }
.pwg-chip { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; padding: 2px 4px 2px 10px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-primary); }
.pwg-chip-x { appearance: none; border: 0; background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer; font-size: 13px; line-height: 1; padding: 0 4px; }
.pwg-chip-x:hover:not(:disabled) { color: var(--dsw-alias-state-error-primary); }
.pwg-add { display: flex; align-items: center; gap: 8px; padding-top: 4px; }
.pwg-add .pwg-input { flex: 1; }
.pwg-btn { appearance: none; font: inherit; cursor: pointer; border: 0; border-radius: 8px; padding: 6px 16px; font-size: 13px; font-weight: 500; background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-label-primary-inverted, var(--dsw-alias-bg-layer-3)); }
.pwg-btn:disabled { opacity: 0.5; cursor: default; }
.pwg-btn-ghost { appearance: none; font: inherit; cursor: pointer; border: 1px solid var(--dsw-alias-border-l2); background: transparent; color: var(--dsw-alias-label-secondary); border-radius: 6px; padding: 2px 10px; font-size: 12px; }
.pwg-actions { display: flex; align-items: center; gap: 12px; padding-top: 4px; }
.pwg-status { font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.pwg-status-error { color: var(--dsw-alias-state-error-primary); }
.pwg-hint { font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.pwg-group { display: flex; flex-direction: column; gap: 4px; padding: 6px 0; border-top: 1px solid var(--dsw-alias-border-l2); }
.pwg-group-head { display: flex; align-items: center; gap: 8px; }
.pwg-group-title { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.pwg-group-actions { display: flex; gap: 6px; margin-left: auto; }
.pwg-rule-row { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 2fr) 90px auto; gap: 8px; align-items: center; }
.pwg-errors { display: flex; flex-direction: column; gap: 4px; }
.pwg-error { font-size: 12px; color: var(--dsw-alias-state-error-primary); }
`

    if (typeof document !== 'undefined' && !document.getElementById(STYLE_ID)) {
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.setAttribute('data-dsh-plugin', PKG)
      style.textContent = CSS
      document.head.appendChild(style)
    }

    function snapshotValues(snap) {
      if (!snap || typeof snap !== 'object') return null
      if (snap.status === 'loading' || snap.status === 'unavailable') return null
      const value = snap.value !== undefined ? snap.value : snap.values !== undefined ? snap.values : snap
      return value && typeof value === 'object' ? value : null
    }

    function listFrom(value, fallback) {
      if (Array.isArray(value)) return value.map((entry) => String(entry).trim()).filter((entry) => entry.length > 0)
      if (typeof value === 'string') return value.split(',').map((entry) => entry.trim()).filter((entry) => entry.length > 0)
      return [...fallback]
    }

    function textOf(value) {
      if (typeof value === 'string') return value
      if (value && typeof value === 'object') {
        if (typeof value.en === 'string') return value.en
        if (typeof value.zh === 'string') return value.zh
      }
      return ''
    }

    function customRulesFrom(value) {
      if (!Array.isArray(value)) return []
      return value
        .filter((entry) => entry && typeof entry === 'object' && typeof entry.pattern === 'string')
        .map((entry) => ({
          pattern: entry.pattern,
          title: textOf(entry.title),
          flags: typeof entry.flags === 'string' ? entry.flags : '',
          id: typeof entry.id === 'string' ? entry.id : '',
          group: typeof entry.group === 'string' ? entry.group : '',
        }))
    }

    function draftFrom(value) {
      const next = {
        enabled: DEFAULTS.enabled,
        language: DEFAULTS.language,
        tools: [...DEFAULTS.tools],
        rulesOff: [],
        rulesOn: [],
        groupsOff: [],
        patterns: [],
        customRules: [],
      }
      if (!value) return next
      if (typeof value.enabled === 'boolean') next.enabled = value.enabled
      if (value.language === 'auto' || value.language === 'zh' || value.language === 'en') next.language = value.language
      next.tools = listFrom(value.tools, BUILTIN_TOOLS)
      next.rulesOff = listFrom(value.disabledRules, [])
      next.rulesOn = listFrom(value.enabledRules, [])
      next.groupsOff = listFrom(value.disabledGroups, [])
      next.patterns = listFrom(value.allowPatterns, [])
      next.customRules = customRulesFrom(value.rules)
      return next
    }

    /** A rule is off when its switch is off, its group is off, or it ships off and was never opted in. */
    function ruleIsOff(draft, rule) {
      if (draft.rulesOff.includes(rule.id) || draft.groupsOff.includes(rule.group)) return true
      return Boolean(rule.defaultOff) && !draft.rulesOn.includes(rule.id)
    }

    function customRulePayload(rule) {
      const entry = { pattern: rule.pattern.trim() }
      if (rule.title.trim().length > 0) entry.title = rule.title.trim()
      if (rule.flags.trim().length > 0) entry.flags = rule.flags.trim()
      if (rule.id) entry.id = rule.id
      if (rule.group) entry.group = rule.group
      return entry
    }

    function payloadFrom(draft) {
      // A default-on rule that is off is recorded in `disabledRules`; a default-off
      // rule is simply absent from `enabledRules` until the user switches it on.
      const disabledRules = RULE_CATALOG.filter((rule) => !rule.defaultOff && ruleIsOff(draft, rule)).map(
        (rule) => rule.id,
      )
      const enabledRules = RULE_CATALOG.filter((rule) => rule.defaultOff && draft.rulesOn.includes(rule.id)).map(
        (rule) => rule.id,
      )
      return {
        enabled: draft.enabled !== false,
        language: draft.language,
        tools: draft.tools.length > 0 ? [...draft.tools] : [...BUILTIN_TOOLS],
        disabledRules,
        enabledRules,
        disabledGroups: [],
        rules: draft.customRules.filter((rule) => rule.pattern.trim().length > 0).map(customRulePayload),
        allowPatterns: [...draft.patterns],
      }
    }

    function regexProblem(pattern, flags, t) {
      if (pattern.trim().length === 0) return t.patternRequired
      try {
        new RegExp(pattern, flags || 'i')
        return ''
      } catch (error) {
        return t.invalidRegex + ': ' + pattern
      }
    }

    function problemsOf(draft, t) {
      const problems = []
      if (draft.tools.length === 0) problems.push(t.toolsRequired)
      for (const rule of draft.customRules) {
        // An empty row is a row the user is still filling in; it is not saved.
        if (rule.pattern.trim().length === 0) continue
        const problem = regexProblem(rule.pattern, rule.flags, t)
        if (problem) problems.push(problem)
      }
      for (const pattern of draft.patterns) {
        if (pattern.trim().length === 0) continue
        const problem = regexProblem(pattern, 'i', t)
        if (problem) problems.push(problem)
      }
      return [...new Set(problems)]
    }

    /** The settings scope for this row: the entry id, with package-name fallbacks. */
    function resolveScope(ctx) {
      if (!ctx || !ctx.configForms) return null
      for (const candidate of [ENTRY, PKG, 'include:' + ENTRY]) {
        try {
          const candidateScope = ctx.configForms.get(candidate)
          if (candidateScope) return candidateScope
        } catch (error) {
          // Try the next candidate.
        }
      }
      return null
    }

    function Form({ ctx, view, form: ownerForm }) {
      const t = dict()
      const isZh = t === zh
      const labelOf = (entry) => (isZh ? entry.zh : entry.en)
      const scopeRef = React.useRef(resolveScope(ctx))
      const scope = scopeRef.current
      const seeded = ownerForm && ownerForm.state && ownerForm.state.value ? ownerForm.state.value : null
      const [draft, setDraft] = React.useState(() => draftFrom(seeded))
      const [baseline, setBaseline] = React.useState(() => JSON.stringify(payloadFrom(draftFrom(seeded))))
      const [status, setStatus] = React.useState('loading')
      const [message, setMessage] = React.useState('')
      const [saving, setSaving] = React.useState(false)
      const [newTool, setNewTool] = React.useState('')
      const [newPattern, setNewPattern] = React.useState('')
      const [filter, setFilter] = React.useState('')

      React.useEffect(() => {
        if (!scope) {
          setStatus(seeded ? 'ready' : 'unavailable')
          return undefined
        }
        let cancelled = false
        const sync = (snap) => {
          const value = snapshotValues(snap)
          if (!value || cancelled) return
          const next = draftFrom(value)
          setDraft(next)
          setBaseline(JSON.stringify(payloadFrom(next)))
          setStatus('ready')
        }
        try {
          if (typeof scope.getSnapshot === 'function') sync(scope.getSnapshot())
          else if (typeof scope.get === 'function') {
            Promise.resolve(scope.get()).then(sync).catch(() => {
              if (!cancelled) setStatus('unavailable')
            })
          } else setStatus('unavailable')
        } catch (error) {
          setStatus('unavailable')
        }
        const unsubscribe = typeof scope.subscribe === 'function'
          ? scope.subscribe(() => {
              if (cancelled || typeof scope.getSnapshot !== 'function') return
              try {
                sync(scope.getSnapshot())
              } catch (error) {
                // A stale snapshot keeps the last good draft.
              }
            })
          : null
        return () => {
          cancelled = true
          if (typeof unsubscribe === 'function') unsubscribe()
        }
      }, [scope])

      if (view === 'summary') {
        return h('div', { className: 'pwg-hint' }, t.summary)
      }

      const locked = status !== 'ready' || saving
      const problems = problemsOf(draft, t)
      const dirty = JSON.stringify(payloadFrom(draft)) !== baseline
      const canSave = Boolean(scope) && !saving && status === 'ready' && dirty && problems.length === 0

      /** A removable tag row, shared by the extra tools and the allow patterns. */
      const chips = (items, onRemove) => (items.length === 0 ? null : h('div', { className: 'pwg-chips' }, items.map((item) =>
        h('span', { key: item, className: 'pwg-chip' }, item,
          h('button', {
            type: 'button',
            className: 'pwg-chip-x',
            title: t.remove,
            'aria-label': t.remove + ' ' + item,
            disabled: locked,
            onClick: () => onRemove(item),
          }, '×')))))

      /** The "type a value, press Enter or Add" row, shared by three sections. */
      const addRow = (placeholder, value, onChange, onAdd) => h('div', { className: 'pwg-add' },
        h('input', {
          className: 'pwg-input',
          placeholder,
          value,
          disabled: locked,
          onChange: (event) => onChange(event.target.value),
          onKeyDown: (event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            onAdd()
          },
        }),
        h('button', {
          className: 'pwg-btn',
          type: 'button',
          disabled: locked || value.trim().length === 0,
          onClick: onAdd,
        }, t.add))

      /** One labelled section of the form. */
      const section = (key, label, ...children) =>
        h('div', { className: 'pwg-field', key }, h('label', null, label), ...children)

      const toggleTool = (tool) => setDraft((previous) => ({
        ...previous,
        tools: previous.tools.includes(tool) ? previous.tools.filter((entry) => entry !== tool) : [...previous.tools, tool],
      }))
      const removeFrom = (key, entry) => setDraft((previous) => ({ ...previous, [key]: previous[key].filter((item) => item !== entry) }))
      const pushUnique = (key, field, setField) => {
        const value = field.trim()
        if (value.length === 0) return
        setDraft((previous) => (previous[key].includes(value) ? previous : { ...previous, [key]: [...previous[key], value] }))
        setField('')
      }

      const toggleRule = (rule, on) => setDraft((previous) => {
        let rulesOff = previous.rulesOff
        if (on) rulesOff = rulesOff.filter((id) => id !== rule.id)
        else if (!rulesOff.includes(rule.id)) rulesOff = [...rulesOff, rule.id]
        let rulesOn = previous.rulesOn
        if (rule.defaultOff) {
          rulesOn = on
            ? (rulesOn.includes(rule.id) ? rulesOn : [...rulesOn, rule.id])
            : rulesOn.filter((id) => id !== rule.id)
        }
        // Turning a rule back on also lifts the group-wide switch that held it off.
        const groupsOff = on ? previous.groupsOff.filter((id) => id !== rule.group) : previous.groupsOff
        return { ...previous, rulesOff, rulesOn, groupsOff }
      })

      const setGroup = (group, on) => setDraft((previous) => {
        const rules = RULE_CATALOG.filter((rule) => rule.group === group)
        const ids = rules.map((rule) => rule.id)
        const rulesOff = on
          ? previous.rulesOff.filter((id) => !ids.includes(id))
          : [...new Set([...previous.rulesOff, ...ids])]
        const defaultOffIds = rules.filter((rule) => rule.defaultOff).map((rule) => rule.id)
        const rulesOn = on
          ? [...new Set([...previous.rulesOn, ...defaultOffIds])]
          : previous.rulesOn.filter((id) => !defaultOffIds.includes(id))
        const groupsOff = on ? previous.groupsOff.filter((id) => id !== group) : previous.groupsOff
        return { ...previous, rulesOff, rulesOn, groupsOff }
      })

      const setAll = (on) => setDraft((previous) => ({
        ...previous,
        rulesOff: on ? [] : RULE_CATALOG.map((rule) => rule.id),
        rulesOn: on ? RULE_CATALOG.filter((rule) => rule.defaultOff).map((rule) => rule.id) : [],
        groupsOff: [],
      }))

      const patchCustomRule = (index, field, value) => setDraft((previous) => ({
        ...previous,
        customRules: previous.customRules.map((rule, position) => (position === index ? { ...rule, [field]: value } : rule)),
      }))
      const removeCustomRule = (index) => setDraft((previous) => ({
        ...previous,
        customRules: previous.customRules.filter((_rule, position) => position !== index),
      }))
      const addCustomRule = () => setDraft((previous) => ({
        ...previous,
        customRules: [...previous.customRules, { pattern: '', title: '', flags: '', id: '', group: '' }],
      }))

      const reset = () => {
        setDraft(draftFrom(null))
        setFilter('')
        setMessage('')
      }

      async function save() {
        if (!scope) {
          setMessage(t.unavailable)
          return
        }
        if (problems.length > 0) return
        setSaving(true)
        setMessage('')
        const payload = payloadFrom(draft)
        const failures = []
        for (const [key, value] of Object.entries(payload)) {
          try {
            if (typeof scope.set === 'function') await scope.set(key, value)
          } catch (error) {
            failures.push(key + ': ' + ((error && error.message) || String(error)))
          }
        }
        setSaving(false)
        if (failures.length > 0) {
          setMessage(t.failed + ' — ' + failures.join('; '))
          return
        }
        const next = draftFrom(payload)
        setDraft(next)
        setBaseline(JSON.stringify(payloadFrom(next)))
        setMessage(t.saved)
      }

      const extraTools = draft.tools.filter((tool) => !BUILTIN_TOOLS.includes(tool))
      const needle = filter.trim().toLowerCase()
      const matchesFilter = (rule) => needle.length === 0
        || rule.id.toLowerCase().includes(needle)
        || rule.group.toLowerCase().includes(needle)
        || labelOf(rule).toLowerCase().includes(needle)

      const toolsField = section('tools', t.tools,
        h('div', { className: 'pwg-checks' }, BUILTIN_TOOLS.map((tool) =>
          h('label', { key: tool, className: 'pwg-check' },
            h('input', {
              type: 'checkbox',
              checked: draft.tools.includes(tool),
              disabled: locked,
              onChange: () => toggleTool(tool),
            }),
            tool))),
        chips(extraTools, (tool) => removeFrom('tools', tool)),
        addRow(t.addTool, newTool, setNewTool, () => pushUnique('tools', newTool, setNewTool)),
      )

      const rulesField = section('rules', t.rules,
        h('div', { className: 'pwg-add' },
          h('input', {
            className: 'pwg-input',
            placeholder: t.filterRules,
            value: filter,
            onChange: (event) => setFilter(event.target.value),
          }),
          h('button', { className: 'pwg-btn-ghost', type: 'button', disabled: locked, onClick: () => setAll(true) }, t.allOn),
          h('button', { className: 'pwg-btn-ghost', type: 'button', disabled: locked, onClick: () => setAll(false) }, t.allOff),
        ),
        GROUPS.map((group) => {
          const rules = RULE_CATALOG.filter((rule) => rule.group === group.id && matchesFilter(rule))
          if (rules.length === 0) return null
          return h('div', { className: 'pwg-group', key: group.id },
            h('div', { className: 'pwg-group-head' },
              h('span', { className: 'pwg-group-title' }, labelOf(group)),
              h('span', { className: 'pwg-group-actions' },
                h('button', { className: 'pwg-btn-ghost', type: 'button', disabled: locked, onClick: () => setGroup(group.id, true) }, t.groupOn),
                h('button', { className: 'pwg-btn-ghost', type: 'button', disabled: locked, onClick: () => setGroup(group.id, false) }, t.groupOff),
              ),
            ),
            h('div', { className: 'pwg-checks' }, rules.map((rule) => {
              const id = 'pwg-rule-' + rule.id
              return h('label', { key: rule.id, className: 'pwg-check', htmlFor: id, title: rule.id },
                h('input', {
                  id,
                  type: 'checkbox',
                  checked: !ruleIsOff(draft, rule),
                  disabled: locked,
                  onChange: (event) => toggleRule(rule, event.target.checked),
                }),
                labelOf(rule))
            })),
          )
        }),
        h('span', { className: 'pwg-hint' }, t.rulesHint),
      )

      const customRulesField = section('custom-rules', t.customRules,
        draft.customRules.length === 0
          ? h('span', { className: 'pwg-hint' }, t.noRules)
          : draft.customRules.map((rule, index) => h('div', { className: 'pwg-rule-row', key: index },
            h('input', {
              className: 'pwg-input',
              placeholder: t.pattern,
              value: rule.pattern,
              disabled: locked,
              onChange: (event) => patchCustomRule(index, 'pattern', event.target.value),
            }),
            h('input', {
              className: 'pwg-input',
              placeholder: t.ruleTitle,
              value: rule.title,
              disabled: locked,
              onChange: (event) => patchCustomRule(index, 'title', event.target.value),
            }),
            h('input', {
              className: 'pwg-input',
              placeholder: t.ruleFlags,
              value: rule.flags,
              disabled: locked,
              onChange: (event) => patchCustomRule(index, 'flags', event.target.value),
            }),
            h('button', {
              className: 'pwg-chip-x',
              type: 'button',
              title: t.remove,
              'aria-label': t.remove,
              disabled: locked,
              onClick: () => removeCustomRule(index),
            }, '×'))),
        h('button', { className: 'pwg-btn-ghost', type: 'button', disabled: locked, onClick: addCustomRule }, t.addRule),
        h('span', { className: 'pwg-hint' }, t.customRulesHint),
      )

      const patternsField = section('patterns', t.patterns,
        chips(draft.patterns, (pattern) => removeFrom('patterns', pattern)),
        addRow(t.addPattern, newPattern, setNewPattern, () => pushUnique('patterns', newPattern, setNewPattern)),
        h('span', { className: 'pwg-hint' }, t.patternsHint),
      )

      const statusLine = status === 'loading'
        ? t.loading
        : status === 'unavailable'
          ? t.unavailable
          : dirty ? t.unsaved : message

      return h('div', { className: 'pwg-form' },
        h('div', { className: 'pwg-check' },
          h('input', {
            id: 'pwg-enabled',
            type: 'checkbox',
            checked: draft.enabled !== false,
            disabled: locked,
            onChange: (event) => setDraft((previous) => ({ ...previous, enabled: event.target.checked })),
          }),
          h('label', { htmlFor: 'pwg-enabled' }, t.enabled),
        ),
        h('div', { className: 'pwg-field' },
          h('label', { htmlFor: 'pwg-language' }, t.language),
          h('select', {
            id: 'pwg-language',
            className: 'pwg-select',
            value: draft.language,
            disabled: locked,
            onChange: (event) => setDraft((previous) => ({ ...previous, language: event.target.value })),
          }, LANGUAGE_OPTIONS.map((option) =>
            h('option', { key: option.value, value: option.value }, labelOf(option)))),
        ),
        toolsField,
        rulesField,
        customRulesField,
        patternsField,
        problems.length > 0 && h('div', { className: 'pwg-errors' },
          problems.map((problem) => h('span', { key: problem, className: 'pwg-error' }, problem))),
        h('div', { className: 'pwg-actions' },
          h('button', { className: 'pwg-btn', type: 'button', disabled: !canSave, onClick: save },
            saving ? t.saving : t.save),
          h('button', { className: 'pwg-btn-ghost', type: 'button', disabled: locked, onClick: reset }, t.reset),
          h('span', { className: message.startsWith(t.failed) ? 'pwg-status pwg-status-error' : 'pwg-status', role: 'status', 'aria-live': 'polite' }, statusLine),
        ),
      )
    }

    exports.inject = ['slots', 'configForms']
    exports.RULE_CATALOG = RULE_CATALOG
    exports.apply = function apply(ctx) {
      function registerSlotWhenReady(name, register) {
        if (!ctx.slots) return
        if (typeof ctx.slots.inject === 'function') {
          try {
            ctx.slots.inject(name, () => register())
            return
          } catch (error) {
            console.warn('[' + PKG + '] slot inject failed for ' + name + ':', error)
          }
        }
        if (typeof ctx.slots.register === 'function') {
          try {
            register()
          } catch (error) {
            console.warn('[' + PKG + '] slot register failed for ' + name + ':', error)
          }
        }
      }

      registerSlotWhenReady('plugins.row.config', () =>
        ctx.slots.register(
          { name: 'plugins.row.config', key: ROW_KEY, order: 10, inject: () => ({ ctx }) },
          (props) => h(Form, { ...props, ctx: (props && props.ctx) || ctx }),
        ),
      )
    }

    return module.exports
  },
})
