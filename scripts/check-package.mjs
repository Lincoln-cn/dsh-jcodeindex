#!/usr/bin/env node
// Validates the publishable contents of the plugin. Runs before `npm pack` / `npm publish`
// through the "prepack" script, and can be run directly: `node scripts/check-package.mjs`.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
let passed = 0

function check(label, condition, detail = '') {
  if (condition) {
    passed += 1
  } else {
    failures.push(detail ? `${label} — ${detail}` : label)
  }
}

function readText(relativePath) {
  return readFileSync(join(ROOT, relativePath), 'utf8')
}

function patternMatches(pattern, file) {
  const regex = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]+')}$`)
  return regex.test(file)
}

let pkg
try {
  pkg = JSON.parse(readText('package.json'))
  check('package.json 是合法 JSON', true)
} catch (error) {
  console.error(`✗ 无法读取 package.json：${error.message}`)
  process.exit(1)
}

// ---- manifest ----
check('name 为合法的 npm 包名', pkg.name === 'dsh-jcodeindex')
check('version 为 semver', typeof pkg.version === 'string' && /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(pkg.version))
check('type 为 module', pkg.type === 'module')
check('main 指向构建好的宿主插件入口', pkg.main === './lib/index.js')
check('exports 导出宿主入口与 package.json', pkg.exports?.['.'] === './lib/index.js' && pkg.exports?.['./package.json'] === './package.json')
check('exports 导出 locale 和 icon', pkg.exports?.['./locale/*.json'] === './locale/*.json' && pkg.exports?.['./icon'] === './icon.svg')
check('exports 导出浏览器端设置卡片 ./client', pkg.exports?.['./client'] === './client.js')
check('engines.node 存在', typeof pkg.engines?.node === 'string' && pkg.engines.node.length > 0)
check('engines.dsh 声明版本下限', typeof pkg.engines?.dsh === 'string' && pkg.engines.dsh.includes('0.3.0'))
check('dsh.manifestVersion 为 1', pkg.dsh?.manifestVersion === 1)
check('dsh.bundle.patch 指向 cordis.patch.yml', pkg.dsh?.bundle?.patch === './cordis.patch.yml')
const clientDeps = ['@deepseek-ai/dsh-client-ui-settings', '@deepseek-ai/dsh-client-ui-plugin-manager', '@deepseek-ai/dsh-client-ui-context-menu']
check('dsh.client 声明 web 平台、立即加载并注入设置、插件管理与右键菜单 UI', pkg.dsh?.client?.platform === 'web' && pkg.dsh.client.immediately === true && Array.isArray(pkg.dsh.client.inject) && clientDeps.every((dep) => pkg.dsh.client.inject.includes(dep)))
check('dsh.client.inject 不包含 React 或插件自身包名（由宿主保证加载顺序）', Array.isArray(pkg.dsh?.client?.inject) && !pkg.dsh.client.inject.includes('react') && !pkg.dsh.client.inject.includes(pkg.name))
check('license 为 MIT', pkg.license === 'MIT')
check('keywords 含 dsh-plugin', Array.isArray(pkg.keywords) && pkg.keywords.includes('dsh-plugin'))
check('dependencies 为空或不存在（无第三方运行时依赖）', !pkg.dependencies || Object.keys(pkg.dependencies).length === 0)
check('peerDependencies 仅可选依赖 schemastery', !pkg.peerDependencies || (Object.keys(pkg.peerDependencies).join(',') === '@deepseek-ai/schemastery' && pkg.peerDependenciesMeta?.['@deepseek-ai/schemastery']?.optional === true))

// ---- files list: every packed pattern must exist and the required set must be covered ----
const filesList = Array.isArray(pkg.files) ? pkg.files : []
check('files 列表非空', filesList.length >= 10)
const packed = new Set()
for (const pattern of filesList) {
  if (pattern.includes('*')) {
    const dir = dirname(pattern)
    const base = join(ROOT, dir)
    if (!existsSync(base)) {
      check(`files 模式 ${pattern} 的目录存在`, false, base)
      continue
    }
    const matches = readdirSync(base).map((name) => `${dir}/${name}`).filter((file) => patternMatches(pattern, file))
    check(`files 模式 ${pattern} 至少匹配一个文件`, matches.length > 0)
    for (const file of matches) packed.add(file)
  } else {
    const absolute = join(ROOT, pattern)
    const exists = existsSync(absolute) && statSync(absolute).isFile()
    check(`files 中的 ${pattern} 存在`, exists, absolute)
    if (exists) packed.add(pattern)
  }
}
const required = [
  'lib/index.js',
  'lib/runtime.js',
  'lib/core-client.js',
  'client.js',
  'cordis.patch.yml',
  'skills/jcodeindex/SKILL.md',
  'vendor/java-code-indexer-2.9.0.jar',
  'locale/en.json',
  'locale/zh.json',
  'icon.svg',
  'README.md',
  'README.zh.md',
  'CHANGELOG.md',
  'LICENSE',
]
for (const file of required) {
  check(`发布清单包含 ${file}`, packed.has(file))
}
check('发布清单不包含测试、脚本或 node_modules', ![...packed].some((file) => file.startsWith('test/') || file.startsWith('scripts/') || file.includes('node_modules')))

// ---- bundled jar ----
const JAR = 'vendor/java-code-indexer-2.9.0.jar'
const EXPECTED_JAR_SHA256 = '820ddb0a6f0147fbd8bacf69c3aa370b302541ad184f8036a64f158d300a5279'
const EXPECTED_JAR_BYTES = 25650396
if (existsSync(join(ROOT, JAR))) {
  const jarBytes = readFileSync(join(ROOT, JAR))
  check('内置 jar 的 SHA-256 与已验证的 2.9.0 官方 Release 资产一致', createHash('sha256').update(jarBytes).digest('hex') === EXPECTED_JAR_SHA256)
  check('内置 jar 大小与验证构建一致', jarBytes.length === EXPECTED_JAR_BYTES, `实际 ${jarBytes.length} 字节`)
  check('内置 jar 是 zip 文件（PK 魔数）', jarBytes[0] === 0x50 && jarBytes[1] === 0x4b)
}
const jarNameMatch = /java-code-indexer-([0-9][0-9A-Za-z.+-]*)\.jar$/.exec(pkg.files?.find((f) => f.endsWith('.jar')) ?? '')
check('内置 jar 文件名带版本号', Boolean(jarNameMatch))
const skillText = existsSync(join(ROOT, 'skills/jcodeindex/SKILL.md')) ? readText('skills/jcodeindex/SKILL.md') : ''

// ---- cordis patch ----
const patch = existsSync(join(ROOT, 'cordis.patch.yml')) ? readText('cordis.patch.yml') : ''
const patchBody = patch.split(/\r?\n/).filter((line) => !line.trimStart().startsWith('#')).join('\n')
check('cordis.patch.yml 有非注释的 insert 行', /^\s*-?\s*insert:\s*$/m.test(patchBody))
check('cordis.patch.yml 插入 dsh-jcodeindex 宿主行', /-\s+id:\s*dsh-jcodeindex\b/.test(patchBody) && /^\s+name:\s*dsh-jcodeindex\s*$/m.test(patchBody))
check('cordis.patch.yml 不包含动态 JS 表达式', !patch.includes('!!js'))
check('宿主入口 export apply 与 inject', /export function apply\s*\(/.test(readText('lib/index.js')) && /export const inject = \['mcpManager'\]/.test(readText('lib/index.js')))
check('宿主入口引入内置运行时模块', /from\s+['"]\.\/runtime\.js['"]/.test(readText('lib/index.js')))
const runtimeSource = packed.has('lib/runtime.js') && existsSync(join(ROOT, 'lib/runtime.js')) ? readText('lib/runtime.js') : ''
check('运行时模块固定内置 2.9.0、最低兼容 2.2.0，未接入已校验原生下载时不保留假目录', runtimeSource.includes("JCODEINDEX_VERSION = '2.9.0'") && runtimeSource.includes("CORE_MIN_VERSION = '2.2.0'") && runtimeSource.includes('export const NATIVE_TARGETS = Object.freeze({})') && runtimeSource.includes('export const NATIVE_PUBLISHED = false') && runtimeSource.includes('createHash(') && runtimeSource.includes('verify-checksum: false') === false)
check('原生运行时校验 >=2.2.0 且下载地址仅指向官方 GitHub Releases v2.9.0', runtimeSource.includes('isCompatibleCoreVersion(result.version)') && runtimeSource.includes('https://github.com/Lincoln-cn/JCodeIndexer/releases/download/v2.9.0') && runtimeSource.includes('signal: aborted') === false && runtimeSource.includes('if (running) return running'))
const hostSource = readText('lib/index.js')
check('Host 集成 2.9.0 自带核心并通过回环客户端读取控制面', pkg.files.includes('lib/core-client.js') && hostSource.includes('java-code-indexer-2.9.0.jar') && hostSource.includes("from './core-client.js'") && hostSource.includes('createCoreControlClient(') && hostSource.includes("'--no-auto-index-on-start'"))
check('Host 控制中心透传 2.5.0 新鲜度/范围/存储/维护并支持空闲项目合并 WAL', hostSource.includes('export function deriveProjectState') && hostSource.includes("if (action === 'overview')") && hostSource.includes('await coreClient.overview(plan.dataDir)') && hostSource.includes('normalizeCoreMaintenance') && hostSource.includes('currentScopeFingerprint') && hostSource.includes("action === 'checkpointWal'") && hostSource.includes("action: 'checkpoint_truncate'"))
check('Host 控制中心透传 2.7.0 工作区脏摘要、脏文件计数与核心提交行', ['indexWorktreeDigest', 'currentWorktreeDigest', 'indexedWorktreeDirtyFiles', 'currentWorktreeDirtyFiles', 'commitLine', 'index_commit_line'].every((token) => hostSource.includes(token)))
check('Host 运行时技能注册同时提供 DSH 必需的正文与 source', /scope\.skills\.register\(\{[^}]*content:\s*skill\.content[^}]*source:\s*['"]runtime['"]/.test(hostSource))

// ---- browser settings card (classic ModuleLoader module, no build step) ----
if (packed.has('client.js') && existsSync(join(ROOT, 'client.js'))) {
  const client = readText('client.js')
  check('client.js 是 classic ModuleLoader 模块而非 ESM', client.includes('window.__ModuleLoader__.load({') && !/^\s*(import|export)\s/m.test(client))
  check('client.js 的模块 id 等于包名', /id:\s*['"]dsh-jcodeindex['"]/.test(client))
  check('client.js 只 require react，不加载其他 DSH 客户端包或内置外部库', [...client.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].every((m) => m[1] === 'react'))
  check('client.js 注册 plugins.bundle.config 卡片并以包名为 key', client.includes("name: 'plugins.bundle.config'") && /key:\s*ENTRY_ID/.test(client) && /ENTRY_ID\s*=\s*['"]dsh-jcodeindex['"]/.test(client))
  check('client.js 通过 configForms.whileServed 自绑定并转发表单提交', client.includes('configForms.get(ENTRY_ID)') && client.includes('configForms.whileServed([ENTRY_ID]') && client.includes('form.mutate('))
  check('client.js 注册工作区目录右键菜单', client.includes("target: 'workspace'") && client.includes('contextMenus.register(') && client.includes("action: 'addWorkspace'") && client.includes("action: 'reindex'"))
  check('client.js 注册 contextMenu.icon 品牌图标并用于右键菜单项', client.includes("ctx.slots.inject('contextMenu.icon'") && client.includes("name: 'contextMenu.icon'") && client.includes('icon: MENU_ICON') && client.includes('data:image/svg+xml;base64,'))
  check('client.js 使用同源本地控制接口而非新端口', client.includes("const CONTROL_PATH = '/api/jcodeindex/rpc'") && client.includes('credentials: \'same-origin\'') && !/localhost:\d+|127\.0\.0\.1:\d+/.test(client))
  check('client.js 不直接操作 DOM 或写死颜色', !/\b(document\.|querySelector|appendChild|createElement$)/.test(client.replace(/h\s*=\s*React\.createElement|React\.createElement\(/g, '')) && !/(#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\()/.test(client))
  check('client.js 注册独立 left-sidebar 代码索引面板并支持打开插件设置', client.includes("PANEL_ID = 'jcodeindex'") && client.includes("slots.inject('sidebar.panellist'") && client.includes("slots.inject('main'") && client.includes('JCodeIndexPanelIcon') && client.includes('JCodeIndexPanelPage') && client.includes("selectPanel('plugins')"))
  check('client.js 展示核心新鲜度/真实阶段且不把过期/未知当作就绪', ['staleNotice', 'unavailableNotice', 'unknownNotice', 'formatJobProgress', 'phaseLabel', 'canScheduleIndex', 'overviewPollInterval'].every((token) => client.includes(token)) && client.includes("state === 'ready' && stats.available"))
  check('client.js 展示核心 2.5.0 存储明细、WAL 维护回执并按真实维护/重试状态刷新', ['formatDurationMs', 'freshnessNotice', 'maintenanceStatusLabel', 'autoMaintenanceNotice', 'canCheckpointWal', 'checkpointing', 'checkpointWal', 'panel.storage.wal', 'panel.maintenance.cleanupDone'].every((token) => client.includes(token)) && client.includes('autoMaintenanceNotice(job && job.maintenance, t)') && client.includes('action: \'checkpointWal\''))
  check('client.js 展示 2.7.0 工作区脏摘要不一致提示、脏文件计数与核心提交行', ['worktree_changed', 'worktreeChanged', 'indexedWorktreeDirtyFiles', 'currentWorktreeDirtyFiles', 'commitLine', 'panel.commitLine'].every((token) => client.includes(token)) && client.includes('panel.fresh.worktreeIndexed') && client.includes('panel.fresh.worktreeCurrent') && client.includes('jci-index-commit'))
  check('代码索引主页面的根容器自身可纵向滚动', /\.jci-index-page \{[^}]*height: 100%[^}]*overflow-y: auto/.test(client))
}

// ---- locales ----
for (const locale of ['en', 'zh']) {
  try {
    const data = JSON.parse(readText(`locale/${locale}.json`))
    const title = data?.meta?.title
    const description = data?.meta?.description
    check(`locale/${locale}.json 的 meta.title 为 JCodeIndex`, title === 'JCodeIndex')
    check(`locale/${locale}.json 的 meta.description 说明功能与使用限制`, typeof description === 'string' && description.includes('Java 21+') && description.includes('projectRoot') && description.includes('projects') && description.includes('GraalVM') && description.length >= 120 && description.length <= 600, `长度 ${description?.length}`)
  } catch (error) {
    check(`locale/${locale}.json 是合法 JSON`, false, error.message)
  }
}

// ---- icon ----
const iconPath = join(ROOT, 'icon.svg')
if (existsSync(iconPath)) {
  const icon = readFileSync(iconPath)
  const iconText = icon.toString('utf8')
  check('icon.svg 大小不超过 256 KiB', icon.length <= 256 * 1024 && icon.length > 0, `${icon.length} 字节`)
  check('icon.svg 根元素是 36×36 的 svg 且 viewBox 正确', /<svg\b[^>]*\bwidth="36"[^>]*\bheight="36"[^>]*\bviewBox="0 0 36 36"/.test(iconText))
  check('icon.svg 是自包含矢量（无 text/script/style/image/foreignObject/filter/动画）', !/<(text|tspan|script|style|image|foreignObject|filter|animate|animateTransform|animateMotion|set|font)\b/i.test(iconText))
  check('icon.svg 不引用外部资源或字体', !/\b(href|xlink:href|url\()\s*=?/i.test(iconText) && !/font-family/i.test(iconText) && !/data:/i.test(iconText))
  check('icon.svg 包含实际图形元素', /<(path|circle|rect|ellipse|polygon|polyline)\b/i.test(iconText))
  check('icon.svg 不画背景方块（无背景 rect/透明底）', !/<rect\b/i.test(iconText))
}

// ---- skill ----
if (skillText) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(skillText)
  if (!match) {
    check('SKILL.md 含 YAML frontmatter', false)
  } else {
    const meta = match[1]
    const body = match[2]
    check('SKILL.md frontmatter name 为 jcodeindex', /^name:\s*jcodeindex\s*$/m.test(meta))
    const desc = /^description:\s*(.+)$/m.exec(meta)
    check('SKILL.md description 非空且为单行', Boolean(desc && desc[1].trim().length >= 40))
    check('SKILL.md 正文非空且足够详细', body.trim().length >= 1000, `${body.trim().length} 字符`)
    check('SKILL.md 说明了按需加载入口', body.includes('mcp__jcodeindex__load_tools'))
  check('SKILL.md 说明了核心工具与工作流', ['index_status', 'reindex', 'find_symbol', 'get_call_graph', 'find_related_tests'].every((tool) => body.includes(tool)))
  check('SKILL.md 说明 Java/原生运行时、工作区与 2.7.0/2.8.0/2.9.0 新鲜度、输出整形、证据和 WAL 契约', ['runtimeMode', 'GraalVM', '工作区', '32', '34', 'find_conditional_beans', 'trace_config_key', 'job_id', 'index_notice', '2.7.0', '2.8.0', '2.9.0', 'resolution', 'ambiguous', 'include_uncertain', 'detail:"full"', 'next_offset', 'index_format_version', 'scope_changed', 'config_error', 'walBytes'].every((token) => body.includes(token)))
    check('SKILL.md 包含真实项目的结果边界、按需加载与本地降噪护栏', body.includes('只生成待核查候选') && body.includes('没有明确假设和 overrides') && body.includes('通常 4–8 个') && body.includes('exclude_patterns'))
    check('SKILL.md 包含 0.7.5 专项审计漏斗、读写不对称与四类反查护栏', ['专项审计', 'summary.usage_evidence_complete', 'used_only_by_tests', '读写不对称', 'git grep -n -F', '框架/反射入口', '历史处置', 'find_implementations', 'prod_refs/test_refs'].every((token) => body.includes(token)))
    check('SKILL.md 包含 2.7.0 新增的 audit_config_tree、框架用法/读写不对称/export 证据字段与默认扫描范围', ['audit_config_tree', 'framework_usage', 'read_write_asymmetry', 'index_commit_line', 'index_worktree_digest', 'worktree_changed', 'index_non_java_sources', 'confidence_reason', 'verify_commands', 'prod_refs', 'test_refs', 'last_test', 'export'].every((token) => body.includes(token)))
    check('SKILL.md 包含 2.8.0 的依赖/配置查询修复行为与边界（直接依赖、Gradle 作用域、字面量分页、顶层 JSON-RPC 错误、严格布尔）', ['直接依赖', 'dependencyManagement', 'exclusions', 'runtimeOnly', 'gradle.properties', '字面量', 'COUNT(*)', 'JSON-RPC', 'error.message', '整份文件', '严格', 'next_offset'].every((token) => body.includes(token)))
    check('SKILL.md 包含 2.9.0 的 Ant/Ivy 静态依赖与配置解析修复说明', ['dep_type', 'IVY', 'ivy.xml', 'build.xml', 'notice', 'conf=', '.properties', '.env', 'BOM', 'export ', 'include_patterns', '不执行 Ant', '严格布尔'].every((token) => body.includes(token)))
    check('SKILL.md 不含待办占位符', !/\b(TODO|FIXME|TBD)\b/.test(skillText))
  }
}

// ---- license / changelog / readme ----
const license = existsSync(join(ROOT, 'LICENSE')) ? readText('LICENSE') : ''
check('LICENSE 为 MIT 且保留版权行', license.includes('MIT License') && license.includes('Copyright (c) 2026 Lincoln-cn'))
check('LICENSE 注明内置 2.9.0 jar 的第三方许可来源', license.includes('java-code-indexer-2.9.0.jar') && license.includes('https://github.com/Lincoln-cn/JCodeIndexer'))
const changelog = existsSync(join(ROOT, 'CHANGELOG.md')) ? readText('CHANGELOG.md') : ''
check('CHANGELOG 记录了当前包版本', changelog.includes(pkg.version))
for (const readme of ['README.md', 'README.zh.md']) {
  if (existsSync(join(ROOT, readme))) {
    const text = readText(readme)
    check(`${readme} 非空并包含安装与配置说明、0.8.0、2.9.0 与 2.8.0/2.7.0 契约`, text.length > 2000 && text.includes('projectRoot') && text.includes('projects') && text.includes('Java 21') && text.includes('GraalVM') && text.includes('runtimeMode') && text.includes('0.8.0') && text.includes('2.9.0') && text.includes('2.8.0') && text.includes('2.7.0') && text.includes('index_format_version') && text.includes('pagination.') && text.includes('include_uncertain') && text.includes('stale') && text.includes('scope_changed') && text.includes('config_error') && text.includes('walBytes') && text.includes('audit') && text.includes(pkg.version) && ['audit_config_tree', 'framework_usage', 'read_write_asymmetry', 'index_non_java_sources', 'index_commit_line', 'worktree_changed', 'confidence_reason', 'verify_commands'].every((token) => text.includes(token)))
    const literalWord = readme === 'README.md' ? 'literal' : '字面量'
    check(`${readme} 说明 2.8.0 依赖/配置查询修复的行为边界（直接依赖、Gradle 作用域、字面量分页、顶层 JSON-RPC 错误、严格布尔、整文件 content）`, ['find_dependencies', 'search_config', 'dependencyManagement', 'exclusions', 'runtimeOnly', 'gradle.properties', literalWord, 'COUNT(*)', 'next_offset', 'JSON-RPC', 'error.message', 'config_error', 'content', 'unquoted', '1/0'].every((token) => text.includes(token)))
    check(`${readme} 说明 2.9.0 的 Ant/Ivy 静态依赖与配置解析修复`, ['dep_type', 'IVY', 'ivy.xml', 'build.xml', 'notice', 'conf=', '.properties', '.env', 'BOM', 'export ', 'include_patterns', '不执行 Ant'].every((token) => text.includes(token)))
  }
}

if (failures.length > 0) {
  console.error(`✗ 插件包检查未通过：${failures.length} 项失败，${passed} 项通过`)
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}
console.log(`✓ 插件包检查通过：${passed} 项全部通过（${pkg.name}@${pkg.version}，打包 ${packed.size} 个文件，内置 jar 2.9.0；本版未接入已校验的 2.9.0 原生下载，明确禁用托管下载）`)
