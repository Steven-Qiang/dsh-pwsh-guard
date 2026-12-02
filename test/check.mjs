import { Config, plainConfig, resolveConfig } from '../dist/index.js'
import { RULE_CATALOG, inspectCommand, inspectToolCall, normalizeSettings, stripQuoted } from '../dist/rules.js'

/**
 * 引擎自测：直接跑规则，不依赖 DSH 运行时。
 * 用法：node test/check.mjs
 */

const defaults = normalizeSettings({})

/** @type {{ command: string, expect: 'blocked' | 'allowed', note?: string }[]} */
const cases = [
  // ── 必须拦下的写法 ────────────────────────────────────────────────
  { command: 'Select-String -Path .\\a.txt -Pattern foo', expect: 'blocked' },
  { command: 'Select-String foo', expect: 'blocked' },
  { command: 'Get-ChildItem -Recurse | Select-String foo', expect: 'blocked' },
  { command: 'sls foo', expect: 'blocked' },
  { command: 'Get-Content .\\AGENTS.md -TotalCount 5', expect: 'blocked' },
  { command: 'Get-Content a.txt -Tail 5', expect: 'blocked' },
  { command: 'gc .\\a.txt', expect: 'blocked' },
  { command: 'cat .\\a.txt', expect: 'blocked' },
  { command: 'type .\\a.txt', expect: 'blocked' },
  { command: 'findstr /s /n foo *.*', expect: 'blocked' },
  { command: 'rg -n "foo" D:\\project\\kjz-vip', expect: 'blocked' },
  { command: 'grep -rn foo src/', expect: 'blocked' },
  { command: 'head -5 a.txt', expect: 'blocked', note: '语句开头的 head 是读文件' },
  { command: 'cat a.txt', expect: 'blocked' },
  { command: 'cd D:\\x; head -5 a.txt', expect: 'blocked', note: '分号后是语句开头' },
  {
    command: 'node -e "const fs=require(\'fs\');console.log(fs.readFileSync(\'a.txt\',\'utf8\'))"',
    expect: 'blocked',
  },
  { command: 'python -c "print(open(\'a.txt\').read())"', expect: 'blocked' },
  { command: 'php -r "echo file_get_contents(\'a.txt\');"', expect: 'blocked' },
  { command: "[IO.File]::ReadAllText('D:\\x.txt')", expect: 'blocked' },
  { command: 'git status 2>&1 | Out-String', expect: 'blocked' },
  { command: 'go build ./... 2>$null; "build=$LASTEXITCODE"', expect: 'blocked', note: '丢弃输出只看退出码' },
  { command: 'npm test | Select-Object -Last 5; "exit=$LASTEXITCODE"', expect: 'blocked', note: '截断日志只看退出码' },
  { command: 'Write-Output hi | Out-Null; "x=$LASTEXITCODE"', expect: 'blocked' },
  { command: 'Start-Sleep -Seconds 5', expect: 'blocked' },
  { command: 'sleep 3', expect: 'blocked' },
  { command: '[System.Threading.Tasks.Task]::Delay(20000).Wait()', expect: 'blocked' },
  { command: '[Threading.Thread]::Sleep(5000)', expect: 'blocked' },
  { command: '$job | Wait-Job', expect: 'blocked', note: 'Wait-Job 也是阻塞等待' },
  { command: 'timeout /t 5', expect: 'blocked', note: 'Windows 的 timeout 就是 sleep' },
  { command: '/bin/cat /etc/hosts', expect: 'blocked', note: '绝对路径也是 cat' },
  { command: './rg -n foo .', expect: 'blocked', note: '相对路径也是 rg' },
  { command: 'C:\\tools\\cat.exe a.txt', expect: 'blocked', note: 'Windows 绝对路径也是 cat' },

  // ── 必须放行的写法（防误伤）──────────────────────────────────────
  { command: 'git status', expect: 'allowed' },
  { command: 'git log --oneline -5', expect: 'allowed' },
  { command: 'Write-Output ok', expect: 'allowed' },
  { command: 'npm run build', expect: 'allowed' },
  { command: 'Get-ChildItem D:\\project -Force', expect: 'allowed' },
  { command: 'Get-ChildItem -Path . -Type f', expect: 'allowed', note: '-Type 是参数，不是 type 命令' },
  { command: 'Get-ChildItem D:\\project -Force | Select-Object -First 3', expect: 'allowed' },
  { command: 'git gc --prune=now', expect: 'allowed', note: 'git gc 不是 Get-Content 别名 gc' },
  { command: 'git grep -n foo', expect: 'allowed', note: 'git 自己的子命令' },
  { command: 'git log --grep=会员中心 -5', expect: 'allowed' },
  { command: 'node -e "console.log(1+1)"', expect: 'allowed', note: '不读文件就不拦' },
  { command: 'git commit -m "禁止 Select-String 这类写法"', expect: 'allowed', note: '引号里只是提到' },
  { command: 'git log --oneline sleep', expect: 'allowed', note: 'sleep 不是命令位置' },
  { command: 'Start-Process notepad -Wait', expect: 'allowed', note: '-Wait 参数不是 .Wait() 调用' },
  { command: '$Timeout = 5', expect: 'allowed', note: '变量名里带 timeout 不算等待命令' },
  { command: 'git log --oneline --grep=timeout', expect: 'allowed' },
  { command: 'node scripts/cat.js', expect: 'allowed', note: 'cat.js 是文件参数，不是 cat 命令' },
  { command: 'Get-ChildItem | head -5', expect: 'allowed', note: '管道右侧 head 只截断输出' },
  { command: 'Get-ChildItem | tail -5', expect: 'allowed' },
  { command: 'git log --oneline | head -5', expect: 'allowed' },
  { command: 'git diff | tail -3', expect: 'allowed' },
  { command: 'echo hi | cat', expect: 'allowed', note: '管道里的 cat 消费 stdin' },
  { command: 'git status | grep modified', expect: 'allowed' },
  { command: 'git log | rg WIP', expect: 'allowed' },
  { command: 'git log --format="%h %s" | Select-Object -First 5', expect: 'allowed' },
  { command: 'Get-ChildItem | Where-Object { $_.Name -match "cat" }', expect: 'allowed' },
  { command: 'go build ./...; "build=$LASTEXITCODE"', expect: 'allowed', note: '不丢输出时看退出码可以' },
  { command: 'New-Item -ItemType Directory -Force -Path $d | Out-Null', expect: 'allowed', note: 'Out-Null 不看退出码' },

  // ── 已知缺口（引号包住命令名后拦不到）────────────────────────────
  { command: 'powershell -Command "Get-Content D:\\a.txt"', expect: 'allowed', note: '已知缺口：脚本内容在引号里' },
  { command: '& "Select-String" -Path a.txt', expect: 'allowed', note: '已知缺口：命令名在引号里' },
]

let failed = 0

for (const item of cases) {
  const verdict = inspectCommand(item.command, defaults) ? 'blocked' : 'allowed'
  if (verdict !== item.expect) {
    failed += 1
    console.log(`✗ 期望 ${item.expect} 实际 ${verdict} :: ${item.command}`)
  }
}

// ── 配置项自测 ────────────────────────────────────────────────────────
const assertions = [
  ['关掉整组后放行', () => {
    const settings = normalizeSettings({ disabledGroups: ['textRead'] })
    return inspectCommand('Get-Content a.txt', settings) === undefined
  }],
  ['关掉整组不影响别的组', () => {
    const settings = normalizeSettings({ disabledGroups: ['textRead'] })
    return inspectCommand('Select-String foo', settings) !== undefined
  }],
  ['allowPatterns 放行指定命令', () => {
    const settings = normalizeSettings({ allowPatterns: ['^git commit'] })
    return inspectCommand('git commit 2>&1 | Out-String', settings) === undefined
  }],
  ['自定义规则生效', () => {
    const settings = normalizeSettings({
      rules: [{ id: 'no-force-push', pattern: 'git\\s+push\\s+--force', title: '禁止强推', hint: '用 --force-with-lease' }],
    })
    return inspectCommand('git push --force origin master', settings) !== undefined
  }],
  ['非法自定义正则被忽略', () => {
    const settings = normalizeSettings({ rules: [{ pattern: '(' }] })
    return inspectCommand('git status', settings) === undefined
  }],
  ['tools 白名单外的工具不参与', () => {
    const settings = normalizeSettings({ tools: ['bash'] })
    return settings.tools.has('pwsh') === false && settings.tools.has('bash') === true
  }],
  ['默认名单覆盖 ops_bash', () => normalizeSettings({}).tools.has('ops_bash') === true],
  ['引号抹除不改变长度', () => {
    const raw = 'a "b c" d'
    return stripQuoted(raw).length === raw.length
  }],
  ['language zh 输出中文', () => {
    const message = inspectCommand('Get-Content a.txt', normalizeSettings({ language: 'zh' })) ?? ''
    return message.startsWith('[pwsh-guard] 已拦截: ')
  }],
  ['language en 输出英文', () => {
    const message = inspectCommand('Get-Content a.txt', normalizeSettings({ language: 'en' })) ?? ''
    return message.startsWith('[pwsh-guard] Blocked:')
  }],
  ['language auto 落到 zh 或 en', () => {
    const { language } = normalizeSettings({})
    return language === 'zh' || language === 'en'
  }],
  ['job_output 传 wait:true 被拦', () => {
    const message = inspectToolCall('job_output', { job_id: 'x', wait: true, timeout_ms: 20000 }, defaults)
    return typeof message === 'string' && message.includes('wait')
  }],
  ['job_output 不传 wait 放行', () => {
    return inspectToolCall('job_output', { job_id: 'x' }, defaults) === undefined
  }],
  ['job_output wait:false 放行', () => {
    return inspectToolCall('job_output', { job_id: 'x', wait: false }, defaults) === undefined
  }],
  ['别的工具传 wait 不受影响', () => {
    return inspectToolCall('bcdp_wait_for_selector', { wait: true }, defaults) === undefined
  }],
  ['jobWait 组可整组关闭', () => {
    const settings = normalizeSettings({ disabledGroups: ['jobWait'] })
    return inspectToolCall('job_output', { job_id: 'x', wait: true }, settings) === undefined
  }],
  ['Config schema 填默认值', () => {
    const resolved = resolveConfig({})
    return resolved.enabled === true
      && resolved.language === 'auto'
      && Array.isArray(resolved.tools) && resolved.tools.join(',') === 'pwsh,bash,ops_bash'
      && Array.isArray(resolved.disabledGroups) && resolved.disabledGroups.length === 0
      && Array.isArray(resolved.allowPatterns) && resolved.allowPatterns.length === 0
  }],
  ['Config schema 保留自定义规则', () => {
    const resolved = resolveConfig({ rules: [{ pattern: 'x', title: { en: 'a', zh: 'b' } }] })
    return Array.isArray(resolved.rules)
      && resolved.rules.length === 1
      && resolved.rules[0].pattern === 'x'
  }],
  ['非法 language 回落默认值', () => resolveConfig({ language: 'fr' }).language === 'auto'],
  ['plainConfig 解包 volatile 引用', () => plainConfig({ a: { get: () => 5 }, b: [{ get: () => 'x' }] }).a === 5],
  ['单条规则可单独关闭', () => {
    const settings = normalizeSettings({ disabledRules: ['read.Get-Content'] })
    return inspectCommand('Get-Content a.txt', settings) === undefined
      && inspectCommand('Select-String foo', settings) !== undefined
  }],
  ['规则目录覆盖全部内置规则', () => {
    const ids = RULE_CATALOG.map((rule) => rule.id)
    return ids.length >= 30
      && ids.includes('read.Get-Content')
      && ids.includes('job.wait')
      && RULE_CATALOG.filter((rule) => rule.defaultOff).length === 12
      && new Set(ids).size === ids.length
  }],
  ['默认关闭的规则不生效', () => {
    const active = new Set(defaults.rules.map((rule) => rule.id))
    return RULE_CATALOG.filter((rule) => rule.defaultOff).every((rule) => !active.has(rule.id))
  }],
  ['Config schema 默认 enabledRules 为空', () => {
    const resolved = resolveConfig({})
    return Array.isArray(resolved.enabledRules) && resolved.enabledRules.length === 0
  }],
  ['enabledRules 可逐条打开', () => {
    const samples = [
      ['Get-ChildItem -Recurse .', 'search.recursive-enum'],
      ["find . -name '*.ts'", 'search.find'],
      ['less a.txt', 'read.less'],
      ['most a.txt', 'read.most'],
      ['Import-Csv users.csv', 'read.Import-Csv'],
      ['Import-Clixml data.xml', 'read.Import-Clixml'],
      ['Import-PowerShellDataFile x.psd1', 'read.Import-PowerShellDataFile'],
      ['Set-Content -LiteralPath a.txt -Value x', 'write.cmdlet'],
      ["sed -i 's/a/b/' a.txt", 'write.tee'],
      ["iex 'Get-ChildItem'", 'bypass.invoke-expression'],
      ['cmd /c "git status"', 'bypass.nested-shell'],
      ['while ($true) { }', 'wait.spin-loop'],
    ]
    return samples.every(([command, id]) => {
      const off = inspectCommand(command, defaults) === undefined
      const on = inspectCommand(command, normalizeSettings({ enabledRules: [id] })) !== undefined
      return off && on
    })
  }],
]

for (const [label, check] of assertions) {
  let ok = false
  try {
    ok = check() === true
  } catch {
    ok = false
  }
  if (!ok) {
    failed += 1
    console.log(`✗ 断言失败 :: ${label}`)
  }
}

if (failed === 0) {
  console.log(`✓ 全部通过：${cases.length} 条命令用例 + ${assertions.length} 条配置断言`)
  process.exit(0)
}
console.log(`✗ ${failed} 项失败`)
process.exit(1)
