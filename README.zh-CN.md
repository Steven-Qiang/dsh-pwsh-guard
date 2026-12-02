# dsh-pwsh-guard

[![npm](https://img.shields.io/npm/v/dsh-pwsh-guard.svg)](https://www.npmjs.com/package/dsh-pwsh-guard)
[![release](https://github.com/Steven-Qiang/dsh-pwsh-guard/actions/workflows/release.yml/badge.svg)](https://github.com/Steven-Qiang/dsh-pwsh-guard/actions/workflows/release.yml)
[![license](https://img.shields.io/npm/l/dsh-pwsh-guard.svg)](LICENSE)

[English](README.md) | **简体中文**

DeepSeek Harness 插件，把一条约定变成硬约束：**读文件用 `read`，搜内容用 `grep`，找文件用 `glob`**，
不要用 shell 文本命令。

插件用 `ctx.tools.guard` 注册全局守卫，覆盖 `pwsh`、`bash`、`ops_bash`。命令一旦在用 shell 做文件
文本 I/O，就会在执行前被拒绝，拒绝原因里写明该换哪个工具。拒绝文案跟随宿主语言，中文或英文。

## 模型看到什么

```
[pwsh-guard] 已拦截: `Get-Content` 在 shell 内读取文件
命中片段: Get-Content README.md
改用 `read` 工具 (`offset` / `limit`); 服务器日志用只读 MCP 的 `cat` / `tail` / `grep`.
(规则 read.Get-Content; 不要改用等价写法绕过; 确需放行由用户调整 pwsh-guard 的 config)
```

拒绝会替换掉工具结果，模型重试前就能看到替代写法——目的是改变下一次调用，而不是优雅地失败。

## 规则

每条规则、会被拦的样板命令、为什么拦。规则 id 同时是配置页上的开关名与 `disabledRules` 里的取值。
标「默认关闭」的规则默认不生效，配置页逐条打开后记在 `enabledRules` 里。

| 规则 | 会被拦的样板命令 | 为什么拦 |
| --- | --- | --- |
| `search.Select-String` | `Select-String -Path .\a.txt -Pattern foo` | 搜内容该用 `grep` 工具；在 shell 里扫没有路径范围，也没有时间预算。 |
| `search.sls` | `sls foo` | `sls` 是 `Select-String` 的别名，同样是搜内容。 |
| `search.findstr` | `findstr /s /n foo *.*` | Windows 自带的 grep，一样在 shell 里搜内容。 |
| `search.grep` | `grep -rn foo src/` | GNU grep 在 shell 里搜；`grep` 工具有预算与路径限定。 |
| `search.rg` | `rg -n foo .` | 从 shell 跑 ripgrep，绕开 `grep` 工具和它的超时预算。 |
| `search.recursive-enum` **（默认关闭）** | `Get-ChildItem -Recurse .` | 递归枚举属于 `glob` 工具。 |
| `search.find` **（默认关闭）** | `find . -name "*.ts"` | `find` / `tree` 做的是同一件事。 |
| `read.Get-Content` | `Get-Content .\README.md -TotalCount 5` | 在 shell 里读文件，绕开 `read` 工具的 `offset` / `limit`。 |
| `read.gc` | `gc .\a.txt` | `gc` 是 `Get-Content` 的别名。 |
| `read.cat` | `cat .\a.txt` | Windows 上 `cat` 是 `Get-Content` 的别名。 |
| `read.type` | `type .\a.txt` | `type` 是 cmd 的叫法，PowerShell 解析成 `Get-Content`。 |
| `read.more` | `more .\a.txt` | 在 shell 内分页读文件。 |
| `read.head` | `head -5 .\a.txt` | 用外部工具截取文件开头。 |
| `read.tail` | `tail -5 .\a.txt` | 同上，截取结尾。 |
| `read.less` **（默认关闭）** | `less README.md` | 在 shell 内分页读文件。 |
| `read.most` **（默认关闭）** | `most README.md` | 换 `most` 做同一件事。 |
| `read.Import-Csv` **（默认关闭）** | `Import-Csv users.csv` | 在 shell 内读取并解析文件。 |
| `read.Import-Clixml` **（默认关闭）** | `Import-Clixml data.xml` | 同样是读文件，换 XML。 |
| `read.Import-PowerShellDataFile` **（默认关闭）** | `Import-PowerShellDataFile x.psd1` | 同样是读数据文件。 |
| `write.cmdlet` **（默认关闭）** | `Set-Content -LiteralPath a.txt -Value x` | 写文件属于 `write` / `edit` 工具。 |
| `write.tee` **（默认关闭）** | `sed -i 's/a/b/' a.txt` | 换 `tee` / `sed -i` 做同一件事。 |
| `bypass.node-eval` | `node -e "const fs=require('fs');fs.readFileSync('a.txt')"` | 从脚本体里读文件，文件名对规则不可见。 |
| `bypass.python-c` | `python -c "print(open('a.txt').read())"` | 同样的读文件，换 Python。 |
| `bypass.php-r` | `php -r "echo file_get_contents('a.txt');"` | 同样的读文件，换 PHP。 |
| `bypass.dotnet-io` | `[IO.File]::ReadAllText('a.txt')` | 用 .NET 文件 API 读，一个 shell 命令都没出现。 |
| `bypass.invoke-expression` **（默认关闭）** | `iex 'Get-ChildItem'` | 字符串求值把真正的命令藏起来，所有规则都看不到。 |
| `bypass.nested-shell` **（默认关闭）** | `cmd /c "git status"` | 套一层 shell，命令对规则不可见。 |
| `wait.Start-Sleep` | `Start-Sleep -Seconds 5` | 阻塞工具调用；要等就探测端口，或过一会儿再读任务。 |
| `wait.sleep` | `sleep 3` | `sleep` 是 `Start-Sleep` 的别名。 |
| `wait.blocking-api` | `[System.Threading.Tasks.Task]::Delay(20000).Wait()` | .NET 的等待，是换种写法继续空等。 |
| `wait.cmdlet` | `Wait-Job -Id 1` 或 `timeout /t 5` | 都是在 shell 里等到别的事情结束。 |
| `wait.spin-loop` **（默认关闭）** | `while ($true) { }` | 在 shell 里空转；改为探测端口或注册成 job。 |
| `pipeline.stderr-merge` | `go build ./... 2>&1 \| Select-Object -First 30` | PowerShell 5.1 一合并 stderr 就把原生命令报错变终止错误，管道再只留一截输出。 |
| `output.exitcode-only` | `go build ./... 2>$null; "build=$LASTEXITCODE"` | 把报错输出丢掉只看退出码，日志只能靠重跑再拿。 |
| `job.wait` | `job_output` 传 `wait: true` | 阻塞调用；任务结束会通知，稍后重读或探测端口即可。 |

两条判定规则用来压低误报：

- **短别名只在命令位置判定**（`^`、`;`、`&`、`(`、`{`、`$(`），所以 `Get-ChildItem -Type f`、
  `git gc`、`git log --grep=x` 都会放行。
- **管道不构成命令位置**（`head`、`tail`、`cat`、`more`、`grep`、`rg`）：`git log | head -5` 只是过滤
  输出，会放行；`head -5 a.txt` 仍然拦。
- **引号内的文字不参与判定**，所以 `git commit -m "stop using Select-String"` 会放行；检查脚本内容的
  规则（`node -e ...`）看原文。

## 配置

所有字段都可省略。

```yaml
- id: pwsh-guard
  name: 'dsh-pwsh-guard'
  config:
    enabled: true
    language: auto          # zh | en | auto
    tools: [pwsh, bash, ops_bash]
    disabledGroups: []      # textSearch | textRead | runtimeBypass | sleep | stderrMerge | jobWait
    disabledRules: []       # 按规则 id 逐条关闭，配置页保存的就是这一项
    enabledRules: []        # （默认关闭）规则被打开时记在这里
    allowPatterns: []       # 不区分大小写的正则，跑在原始命令上，命中则整体放行
    rules: []               # 追加自定义规则，排在内置规则之前
```

`language: auto` 依次看 `DSH_LOCALE`、宿主 locale、`LANG` / `LC_ALL`。

一条追加规则由正则和可选元信息组成：

```yaml
    rules:
      - id: no-force-push
        pattern: 'git\s+push\s+--force'
        title: '禁止强推'
        hint: '改用 --force-with-lease'
```

配置页通过宿主设置服务保存；`cordis.patch.yml` 仍是这一行在仓库里的版本记录。

### 在界面里改

本插件带配置页。打开 **Plugins**，选 `dsh-pwsh-guard`，在 `pwsh-guard` 那一行点 **Configure**：

- 总开关与提示语言；
- 受管工具勾选内置项，其它填名字变成标签；
- 按分组逐条开关规则，带过滤框、分组「全开/全关」和全局「全部开启/全部关闭」；**恢复默认**只改
  表单草稿，保存后才生效；
- 直接追加规则——正则 + 可选标题 + 可选 flags；
- 放行正则，回车变成标签。

正则写错会在表单下方报出来并挡住保存，否则宿主会静默丢弃。保存走宿主设置服务，下一次工具调用就
生效，不用重载或重启。保存时还会把先前 `disabledGroups` 里的分组展开成等价的 `disabledRules`，所以
第一次保存之后，逐条开关就是唯一来源。

配置页里加的规则，中英文共用同一个标题；需要两种语言分别写，用 `cordis.patch.yml`。

## 安装

在 DSH 里打开 **Plugins → Add plugin**，按手里有什么填：

| 手里有什么 | 填什么 |
| --- | --- |
| npm 包 | `dsh-pwsh-guard` |
| GitHub 仓库 | `https://github.com/Steven-Qiang/dsh-pwsh-guard` |
| 本地 checkout | 那个目录的绝对路径 |

有 plugin manager 工具的 agent 走同样的安装：

```
plugin_manager action: install_bundle target: dsh-pwsh-guard
```

依赖带 `ctx.tools.guard` 的 DSH（`@deepseek-ai/cordis` 4）；配置页还需要设置服务
（`@deepseek-ai/dsh-settings`）。

改完代码或配置，重载即可，不用重启：

```
plugin_manager action: set_plugin target: include:pwsh-guard enabled: false
plugin_manager action: set_plugin target: include:pwsh-guard enabled: true
```

卸载：`plugin_manager action: remove_bundle target: dsh-pwsh-guard`。

## 已知缺口

- 引号包住的命令名（`& "Select-String"`、`powershell -Command "Get-Content x"`）检测不到。
- `-EncodedCommand` 不解码。
- `ops_bash --script_path` 只看路径，不看脚本体。
- 目录列举（`Get-ChildItem`、`ls`、`dir`）不在管辖范围。
- 不是沙箱：防破坏性命令与密钥读取是另一件事。

## 开发

```
npm test
```

先用 tsdown 构建，再跑 62 条命令用例、25 条配置断言和 17 条配置页渲染断言。`npm run typecheck`
跑 `tsc --noEmit`。

## 参与

提交遵循 [Conventional Commits](https://www.conventionalcommits.org/)。发版流水线据此推导版本号，并把
版本与 `CHANGELOG.md` 一起提交，所以不要手改 `package.json` 里的 `version`。欢迎提 issue 与 PR。

## 许可证

MIT
