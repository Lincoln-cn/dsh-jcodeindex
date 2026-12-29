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
  'lib/proactive.js',
  'lib/metrics.js',
  'client.js',
  'cordis.patch.yml',
  'skills/jcodeindex/SKILL.md',
  'docs/SKILL-REFERENCE.md',
  'docs/benchmark-report.md',
  'docs/benchmark-results.json',
  'vendor/java-code-indexer-3.9.0.jar',
  'docs/ai-adoption-analysis.md',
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
const JAR = 'vendor/java-code-indexer-3.9.0.jar'
const EXPECTED_JAR_SHA256 = '4763a514e19c17f4ccb447e742af639ba343ebed6518c5830efa0f32215fa255'
const EXPECTED_JAR_BYTES = 25851635
if (existsSync(join(ROOT, JAR))) {
  const jarBytes = readFileSync(join(ROOT, JAR))
  check('内置 jar 的 SHA-256 与已验证的核心 3.9.0 构建产物一致', createHash('sha256').update(jarBytes).digest('hex') === EXPECTED_JAR_SHA256)
  check('内置 jar 大小与已验证的核心 3.9.0 构建产物一致', jarBytes.length === EXPECTED_JAR_BYTES, `实际 ${jarBytes.length} 字节`)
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
check('运行时模块内置核心 3.9.0、原生运行时锁定 3.2.0、最低兼容 2.2.0，并开启三平台已校验原生下载', runtimeSource.includes("JCODEINDEX_VERSION = '3.9.0'") && runtimeSource.includes("NATIVE_VERSION = '3.2.0'") && runtimeSource.includes("CORE_MIN_VERSION = '2.2.0'") && runtimeSource.includes('export const NATIVE_TARGETS = Object.freeze({') && runtimeSource.includes('export const NATIVE_PUBLISHED = true') && ['win32-x64', 'linux-x64', 'darwin-arm64', '60ea845c6574e0a2c5d5bee5f722a8795dfc80b4b84b3eb0523496d4fb7af49b', '217643512dd02d55ef85a70b769513c4f09f4b5df2853092ecd2eb89c29cee1f', 'a0d3b44dee4a944f7be90e981b012ee2370905adcae2aa20a5fe947e2ab1e767'].every((token) => runtimeSource.includes(token)) && runtimeSource.includes('createHash(') && runtimeSource.includes('verify-checksum: false') === false)
check('原生运行时只从官方 GitHub Releases v3.2.0 下载，且内置核心与原生版本解耦', runtimeSource.includes('https://github.com/Lincoln-cn/JCodeIndexer/releases/download/v3.2.0') && runtimeSource.includes('signal: aborted') === false && runtimeSource.includes('if (running) return running') && runtimeSource.includes('java-code-indexer-3.2.0-windows-amd64.zip'))
const hostSource = readText('lib/index.js')
check('Host 集成自带核心并通过回环客户端读取控制面，启动策略归核心', pkg.files.includes('lib/core-client.js') && hostSource.includes("from './core-client.js'") && hostSource.includes('createCoreControlClient(') && !hostSource.includes('--no-auto-index-on-start') && pkg.files.includes('vendor/java-code-indexer-3.9.0.jar'))
check('Host 1.0.0 默认 core 档 + eager 加载，保留 full 覆盖并按 toolProfile 注入 JINDEX_TOOL_PROFILE', [
  "toolProfile: z.union(['core', 'full']).default('core')",
  "const toolProfile = input.toolProfile === undefined ? 'core' : input.toolProfile",
  "(toolProfile === 'core' ? 'eager' : 'on-demand')",
  'export function resolveLaunchEnv(config)',
  'return { ...config.env, JINDEX_TOOL_PROFILE: config.toolProfile }',
  'env: launchEnv,',
  'toolLoading: config.toolLoading,',
].every((token) => hostSource.includes(token)))
check('Host 控制中心透传 2.5.0 新鲜度/范围/存储/维护并支持空闲项目合并 WAL', hostSource.includes('export function deriveProjectState') && hostSource.includes("if (action === 'overview')") && hostSource.includes('await coreClient.overview(plan.dataDir)') && hostSource.includes('normalizeCoreMaintenance') && hostSource.includes('currentScopeFingerprint') && hostSource.includes("action === 'checkpointWal'") && hostSource.includes("action: 'checkpoint_truncate'"))
check('Host 控制中心透传 2.7.0 工作区脏摘要、脏文件计数与核心提交行', ['indexWorktreeDigest', 'currentWorktreeDigest', 'indexedWorktreeDirtyFiles', 'currentWorktreeDirtyFiles', 'commitLine', 'index_commit_line'].every((token) => hostSource.includes(token)))
check('Host 1.0.0 提供 M2 主动能力配置与钩子（自动预热、路由规则、后置提示、冷却）', ['autoIndex', 'proactiveHints', 'promptGuidance', 'reportsDir', 'hintCooldownTurns', 'agent/created', 'agent/disposed', 'tools/post-execute', 'systemPrompt.section', 'agent.inject', 'buildHintMessage', 'createHintTracker', 'buildRoutingGuidance', 'ensureIndexed'].every((token) => hostSource.includes(token)))
check('Host 1.0.0 提供后台审计任务、可读错误与报告读取动作并打包 proactive.js', pkg.files.includes('lib/proactive.js') && ['auditJobs', "action === 'audit'", 'readReport', "action === 'readReport'", 'auditCliArgs', 'ensureReportsIgnored', 'safeReportName'].every((token) => hostSource.includes(token)))
check('Host 1.1.0 提供本地离线度量（可关、有界、快照/清空动作、提示展示与审计报告计数），并打包 metrics.js', pkg.files.includes('lib/metrics.js') && hostSource.includes("from './metrics.js'") && ['metricsEnabled', 'createMetricsStore', 'recordHintShown', 'recordAuditGenerated', 'recordReportOpened', "action === 'metrics'", 'metrics.clear()', 'metrics.snapshot()', 'setEnabled(config.metricsEnabled !== false)'].every((token) => hostSource.includes(token)))
check('Host 1.3.0 度量 jcode 文本字节、summary_only、原生后续对比与证据安全/新鲜度指标（不存代码内容）', ['jcodeBytes', 'jcodeBytesByTool', 'summaryOnlyCalls', 'nativeFollowup', 'resultTextOf', 'argumentFlag'].every((token) => hostSource.includes(token) || (pkg.files.includes('lib/metrics.js') && readText('lib/metrics.js').includes(token))))
check('Host 1.8.0 接入自适应冷却、高置信提示与结构化度量分面', ['hintAdaptiveCooldown', 'hintCooldownStep', 'hintMaxCooldownTurns'].every((token) => hostSource.includes(token)) && ['hintsByType', 'byTrigger', 'byFacade', 'byReason', 'facadeCalls', 'facadeErrors', 'facadeNoEvidenceCalls'].every((token) => readText('lib/metrics.js').includes(token)) && ['hintsByType', 'byTrigger', 'byFacade', 'byReason', 'facadeNoEvidenceCalls'].every((token) => readText('client.js').includes(token)))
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
  check('设置卡片展示 toolProfile（core 推荐 / full）并随档位推导 toolLoading 默认值', ['toolProfile.legend', 'toolProfile.core.title', 'toolProfile.full.title', 'toolProfile.full.desc', 'defaultToolLoading', 'normalizeToolLoading', 'error.toolProfile'].every((token) => client.includes(token)) && client.includes('toolProfile: value, toolLoading: defaultToolLoading(value)'))
  check('client.js 为 6 个 core 档 facade 注册 tool.call.toolview 专用结果卡片', client.includes("name: 'tool.call.toolview'") && client.includes('FACADE_WIRE_NAMES') && ['jcode_impact', 'jcode_routes', 'jcode_beans', 'jcode_config', 'jcode_audit', 'jcode_index'].every((name) => client.includes(`'${name}'`)) && client.includes('JCodeIndexFacadeView'))
  check('facade 结果解析层消费 brief 信封（answer/evidence/next.cursor/truncated/index/report）并兼容 verbose 与 JSON-RPC error', ['facadeTextFromContent', 'facadeRawText', 'parseFacadePayload', 'facadeErrorHintKey', 'summarizeFacadeReport', 'next.cursor', 'truncated', 'verboseNote', 'tool_not_available_in_core_profile', 'tool_not_available_in_full_profile', 'invalid_fields'].every((token) => client.includes(token)))
  check('client.js 1.0.0 提供 M2 设置与一键审计面板（按钮、进度、报告列表、MD/JSON 打开）', ['autoIndex', 'proactiveHints', 'promptGuidance', 'reportsDir', 'runAudit', 'openReport', 'reportDialog', 'auditNode', 'auditKinds', 'readReport', 'audit.title', 'audit.kind.dead-code', 'audit.kind.half-wired', 'audit.kind.config', 'audit.kind.all'].every((token) => client.includes(token)))
  check('client.js 渲染 3.1.0 的 index_notice/refreshing 提示并保留 brief 字段', ['index_notice', 'indexNotice', 'view.indexNoticeStale', 'view.indexNoticeEmpty', 'view.indexRefreshing', 'idx.refreshing'].every((token) => client.includes(token)))
  check('client.js 1.1.0 提供设置页本地度量统计面板、禁用提示与离线 JSON 导出', ['metricsEnabled', 'metrics.title', 'metrics.localBadge', 'metrics.export', 'metrics.disabled', 'metricsExportLink', 'jcodeindex-metrics-', 'application/json', 'download: metricsLink.fileName'].every((token) => client.includes(token)) && client.includes("'metrics.jcodeCalls'") && client.includes("'metrics.adoptionSub'"))
  check('client.js 1.3.0 渲染 3.3.0 brief 的 counts/verify[]、index.fresh/negative_claim_safe 与 1.3.0 度量字段', ['summary_only', 'negative_claim_safe', 'negativeClaimSafe', 'negativeUnsafe', 'verify', 'countsNode', 'verifyNode', 'nativeFollowup', 'jcodeBytes', 'summaryOnlyCalls'].every((token) => client.includes(token)))
}

// ---- locales ----
for (const locale of ['en', 'zh']) {
  try {
    const data = JSON.parse(readText(`locale/${locale}.json`))
    const title = data?.meta?.title
    const description = data?.meta?.description
    check(`locale/${locale}.json 的 meta.title 为 JCodeIndex`, title === 'JCodeIndex')
    check(`locale/${locale}.json 的 meta.description 说明功能、工具档位与 3.9.0/1.13.0 契约（含配置到行为链路 chain、paths、tests、证据边界、审计分档与本地度量分面）`, typeof description === 'string' && ['Java 21+','projectRoot','projects','toolProfile','toolLoading','3.9.0','1.13.0','PROJECT_REQUIRED','-32602','paths','direction','depth','tests','selector','bucket','confidence','covers','trace_config_chain','config_entries','bindings','chains','conditional_usages','gaps','value_reads','getter_refs','field_reads','environment_reads','summary_only','auto_refresh','index_notice','next.cursor','{cursor}','verify','negative_claim_safe','snapshot_kind','commit_verified','degraded','review_bucket','jcodeBytes','nativeFollowup','hintsByType','facadeParamErrors'].every((token) => description.includes(token)) && (locale === 'en' ? ['audit', 'low-noise hints', 'local metrics', 'Bounded'].every((token) => description.includes(token)) : ['审计', '低噪提示', '本地度量', '有界'].every((token) => description.includes(token))) && description.length >= 120 && description.length <= 600, `长度 ${description?.length}`)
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
    check('SKILL.md 整文件 <=4000 字符（1.0.0 精简技能）', [...skillText].length <= 4000, `实际 ${[...skillText].length} 字符（JS length ${skillText.length}）`)
    check('SKILL.md 说明了 full 档按需加载入口与 core/full 切换', body.includes('mcp__jcodeindex__load_tools') && body.includes('toolProfile') && body.includes('tool_profile=core'))
    check('SKILL.md 说明了 6 个 core 档任务型 facade 与选择流程', ['jcode_impact', 'jcode_routes', 'jcode_beans', 'jcode_config', 'jcode_audit', 'jcode_index'].every((tool) => body.includes(tool)) && body.includes('jcode_index') && body.includes('reindex'))
    check('SKILL.md 说明 brief 信封、next.cursor 翻页、verbose 与结果边界', ['answer', 'evidence', 'next.cursor', 'truncated', 'report', 'verbose', 'uncertain', 'error.message', 'project'].every((token) => body.includes(token)))
    check('SKILL.md 指向完整参考手册 docs/SKILL-REFERENCE.md', body.includes('docs/SKILL-REFERENCE.md'))
    check('SKILL.md 说明 3.1.0 的 auto_refresh/index.refreshing/index_notice 语义', ['auto_refresh', 'index.refreshing', 'index_notice'].every((token) => body.includes(token)))
    check('SKILL.md 说明 3.2.0 / 1.1.0 本地离线度量可关且不存源码，并指向基准报告', ['metricsEnabled', '不存源码', '3 轮', 'docs/benchmark-report.md'].every((token) => body.includes(token)))
    check('SKILL.md 说明 3.6.1 / 1.8.1 的父键承接、brief evidence 省略披露与审计零匹配游标边界，保留 3.6.0 工作区路由、证据与 cursor 投影契约，并新增 3.7.1 / 1.9.1 paths 传递链指引', ['PROJECT_REQUIRED', 'precheck', 'changes', '别名', '唯一后缀', 'hintAdaptiveCooldown', 'hintMaxCooldownTurns', 'auto_refresh', '/v1/refresh', 'summary_only', 'counts', 'verify[]', 'index.fresh', 'negative_claim_safe', 'job.status', 'docs/ai-adoption-analysis.md', 'match_type', 'field_path', 'parent_prefix_only', 'reason_code', 'reason_label', 'review_bucket', 'min_confidence', 'java_method', 'handler', 'evidence_truncated', 'evidence_total', 'evidence_omitted', 'evidence_note', 'has_more:false', 'next:null', 'truncated:false', 'paths', 'direction', 'depth', 'direct_call', 'interface_impl', 'override', 'name_only', 'entry_points', 'cycles', 'unresolved', 'boundary_nodes', 'truncated_reason'].every((token) => body.includes(token)))
    check('SKILL.md 已更新为 3.8.1 / 1.11.0 并覆盖 tests 最小测试选择、弱候选、建议命令与 3.8.1 修复边界', ['核心 3.8.1', '插件 1.11.0', 'tests', 'selector', 'bucket', 'confidence', 'covers', 'weak_candidates', 'name_only_path', 'name_pattern', 'suggested_commands', 'executed:false', 'direct', 'transitive', 'covered', 'weak_only', 'no_test_found', 'changes_analyzed', 'Outer$Inner', '{cursor}'].every((token) => body.includes(token)))
    check('SKILL.md 已更新为 3.8.2 / 1.12.0 并覆盖快照来源/负面结论、控制面降级、增量等待提示、-32602 与提示去重/度量细分边界', ['核心 3.8.2', '插件 1.12.0', 'snapshot_kind', 'commit_verified', 'negative_claim_safe', 'degraded', 'waited_ms', 'stale_reason', 'next_retry_after_ms', '-32602', 'facadeParamErrors', 'facadeServerErrors', 'facadeTimeouts'].every((token) => body.includes(token)))
    check('SKILL.md 已更新为 3.9.0 / 1.13.0 并覆盖配置到行为链路 chain（config_entries/bindings/chains/conditional_usages/gaps 与四类静态读取计数）', ['核心 3.9.0', '插件 1.13.0', 'trace_config_chain', 'config_entries', 'bindings', 'chains', 'conditional_usages', 'gaps', 'value_reads', 'getter_refs', 'field_reads', 'environment_reads', 'parent_prefix'].every((token) => body.includes(token)))
    check('SKILL.md 不含待办占位符', !/\b(TODO|FIXME|TBD)\b/.test(skillText))
  }
}
const referencePath = 'docs/SKILL-REFERENCE.md'
const referenceText = existsSync(join(ROOT, referencePath)) ? readText(referencePath) : ''
if (referenceText) {
  check('docs/SKILL-REFERENCE.md 已随包提供且保留完整底层工具手册', packed.has(referencePath) && referenceText.length > 20000, `实际 ${referenceText.length} 字符`)
  check('docs/SKILL-REFERENCE.md 覆盖底层工具、审计流程与 core facade 游标/verbose 说明', ['index_status', 'reindex', 'find_symbol', 'get_call_graph', 'find_api_routes', 'find_config_bindings', 'find_related_tests', 'detect_dead_code', 'audit_config_tree', 'framework_usage', 'read_write_asymmetry', 'jcode_impact', 'next.cursor', 'verbose', 'tool_profile'].every((token) => referenceText.includes(token)))
  check('docs/SKILL-REFERENCE.md 覆盖 3.1.0 自动刷新、CLI 审计、报告 schema、gitignore 与插件 1.0.0 主动能力', ['auto_refresh', 'index_notice', 'report_schema_version=1', 'dead-code|config|half-wired|all', 'reportsDir', 'autoIndex', 'promptGuidance', 'proactiveHints'].every((token) => referenceText.includes(token)))
  check('docs/SKILL-REFERENCE.md 已更新为插件 1.1.0 / 核心 3.2.0 并覆盖本地度量、benchmark 与默认值定稿', ['插件 1.1.0', '核心 3.2.0', '## 二·十', 'metricsEnabled', 'metrics.json', 'benchmark-report.md', 'hintCooldownTurns', '不保存代码内容'].every((token) => referenceText.includes(token)))
  check('docs/SKILL-REFERENCE.md 已更新为插件 1.6.0 / 核心 3.4.2 并覆盖 /v1/refresh、#11/#12、1.5.2 热重载、1.6.0 工作区路由/precheck/自适应提示与度量分面', ['插件 1.6.0', '核心 3.4.2', '## 二·十一', '## 二·十二', '## 二·十三', '## 二·十四', '## 二·十五', '/v1/refresh', '#11', '#12', 'job.status', '等待数据库写锁重试', 'summary_only', 'negative_claim_safe', 'jcodeBytes', 'nativeFollowup', 'verify[]', 'summaryOnlyCalls', 'hintsByType', 'hintAdaptiveCooldown', 'facadeNoEvidenceCalls'].every((token) => referenceText.includes(token)))
  check('docs/SKILL-REFERENCE.md 已更新为插件 1.8.0 / 核心 3.6.0 并覆盖配置/审计/路由证据、否定结论、summary_only 总账与 cursor 投影切换', ['插件 1.8.0', '核心 3.6.0', '## 二·十六', '## 二·十七', '别名', '唯一后缀', 'mode:"changes"', 'precheck', 'PROJECT_REQUIRED', 'hintAdaptiveCooldown', 'hintCooldownStep', 'hintsByType', 'byTrigger', 'byFacade', 'byReason', 'facadeErrors', 'facadeNoEvidenceCalls', 'facadeCalls', 'docs/ai-adoption-analysis.md', 'parent_prefix', 'child_binding', 'field_path', 'value_reads_note', 'environment_reads', 'reason_code', 'reason_label', 'review_priority', 'review_bucket', 'likely_safe_to_delete', 'needs_review', 'probably_still_used', 'invalid_min_confidence', 'dead_code_by_reason', 'uncertain_top_reasons', 'http_method', 'full_path', 'java_method', 'handler_resolved', 'negative_claim_safe', 'evidence_note', 'expanded', 'has_more', 'truncated', 'index_commit_line'].every((token) => referenceText.includes(token)))
  check('docs/SKILL-REFERENCE.md 已更新为插件 1.8.1 / 核心 3.6.1 并覆盖父键承接措辞、evidence 省略披露与审计零匹配游标边界', ['插件 1.8.1', '核心 3.6.1', '## 二·十八', 'parent_prefix_only', 'evidence_truncated', 'evidence_total', 'evidence_omitted', 'evidence_note', 'has_more:false', 'next:null', 'truncated:false', '辅助诊断'].every((token) => referenceText.includes(token)))
  check('docs/SKILL-REFERENCE.md 已更新为插件 1.9.1 / 核心 3.7.1 并覆盖 paths 多跳调用链、边类型/置信度、环与未解析边界', ['插件 1.9.1', '核心 3.7.1', '插件 1.9.0', '核心 3.7.0', '## 二·十九', 'paths', 'direction', 'depth', 'direct_call', 'interface_impl', 'override', 'name_only', 'exact', 'inferred', 'entry_points', 'cycles', 'unresolved', 'boundary_nodes', 'truncated_reason'].every((token) => referenceText.includes(token)))
  check('docs/SKILL-REFERENCE.md 已更新为插件 1.10.0 / 核心 3.8.0 并覆盖 tests 最小测试选择、弱候选、建议命令与置信度/边界', ['插件 1.10.0', '核心 3.8.0', '## 二·二十', 'tests', 'selector', 'bucket', 'weak_candidates', 'name_only_path', 'name_pattern', 'suggested_commands', 'covers', 'confidence', 'max_changes', 'executed:false', 'direct', 'transitive', 'covered', 'weak_only', 'no_test_found', 'boundary_nodes', 'truncated_reason'].every((token) => referenceText.includes(token)))
  check('docs/SKILL-REFERENCE.md 已更新为插件 1.11.0 / 核心 3.8.1 并覆盖 #38–#42 修复、索引格式 5、changes_analyzed、生命周期与 Outer$Inner', ['插件 1.11.0', '核心 3.8.1', '## 二·二十一', 'changes_analyzed', 'lifecycle', 'Outer$Inner', '{cursor}', 'INDEX_FORMAT_VERSION', '772', 'selector', 'weak_candidates', 'suggested_commands', 'covered', 'weak_only', 'no_test_found'].every((token) => referenceText.includes(token)))
  check('docs/SKILL-REFERENCE.md 已更新为插件 1.12.0 / 核心 3.8.2 并覆盖 #43–#46 与插件 #6–#8（overview 降级与超时、快照来源、增量等待、-32602、提示去重与度量细分）', ['插件 1.12.0', '核心 3.8.2', '## 二·二十二', 'snapshot_kind', 'commit_verified', 'refresh_incremental', 'watcher_incremental', 'degraded', 'degraded_message', 'degraded_reason', 'control_timeout', 'waited_ms', 'stale_reason', 'next_retry_after_ms', 'refresh_blocked_reason', 'facadeParamErrors', 'facadeServerErrors', 'facadeTimeouts', '-32602', 'INVALID_PARAMS', 'available_projects'].every((token) => referenceText.includes(token)))
  check('docs/SKILL-REFERENCE.md 已更新为插件 1.13.0 / 核心 3.9.0 并覆盖配置到行为链路 chain（contract、legacy trace/bindings、conditional_usages 与不承诺运行时生效边界）', ['插件 1.13.0', '核心 3.9.0', '## 二·二十三', 'trace_config_chain', 'mode:"chain"', 'config_entries', 'bindings', 'chains', 'conditional_usages', 'gaps', 'value_reads', 'getter_refs', 'field_reads', 'environment_reads', 'parent_prefix'].every((token) => referenceText.includes(token)))
}

// ---- license / changelog / readme ----
const license = existsSync(join(ROOT, 'LICENSE')) ? readText('LICENSE') : ''
check('LICENSE 为 MIT 且保留版权行', license.includes('MIT License') && license.includes('Copyright (c) 2026 Lincoln-cn'))
check('LICENSE 注明内置 3.9.0 jar 的第三方许可来源', license.includes('java-code-indexer-3.9.0.jar') && license.includes('https://github.com/Lincoln-cn/JCodeIndexer/releases/tag/v3.9.0'))
const changelog = existsSync(join(ROOT, 'CHANGELOG.md')) ? readText('CHANGELOG.md') : ''
check('CHANGELOG 记录了当前包版本', changelog.includes(pkg.version))
const resultsPath = 'docs/benchmark-results.json'
let benchmark = null
try {
  benchmark = JSON.parse(readText(resultsPath))
  check('docs/benchmark-results.json 是合法 JSON（schema_version=1）', benchmark.schema_version === 1)
} catch (error) {
  check('docs/benchmark-results.json 是合法 JSON（schema_version=1）', false, error.message)
}
if (benchmark) {
  check('benchmark 覆盖 10 个代表性任务并保留 core+eager vs full+on-demand 对比', benchmark.task_suite?.count === 10 && Array.isArray(benchmark.task_suite?.tasks) && benchmark.task_suite.tasks.length === 10 && Boolean(benchmark.scripted_plan?.core_eager) && Boolean(benchmark.scripted_plan?.full_on_demand))
  check('benchmark 区分真实 MCP schema 实测、模拟回放与未测项（不编造真实效果）', benchmark.schema_overhead?.measured === true && benchmark.simulated_replay?.caveat && benchmark.real_local_metrics?.measured === false && Array.isArray(benchmark.not_measured) && benchmark.not_measured.length >= 4 && benchmark.schema_overhead?.core_eager?.toolCount === 6 && benchmark.schema_overhead?.full_on_demand?.toolCount === 33 && benchmark.schema_overhead?.core_eager?.schemaBytes < benchmark.schema_overhead?.full_on_demand?.schemaBytes)
  check('benchmark 结论维持默认值（core+eager、提示冷却 3 轮、SKILL ≤4000）', Array.isArray(benchmark.conclusions) && benchmark.conclusions.length >= 3 && benchmark.simulated_replay?.default_thresholds?.hint_tracker_cooldown_turns === 3 && benchmark.conclusions.some((line) => line.includes('SKILL')) && benchmark.conclusions.some((line) => line.includes('core+eager')) && benchmark.schema_overhead?.core_eager?.schemaBytes > 0)
  if (existsSync(join(ROOT, JAR))) {
    const supportedBytes = readFileSync(join(ROOT, JAR))
    check('benchmark-results.json 的环境 JAR（SHA-256/字节）与随包 3.9.0 构建产物实测一致', benchmark.environment?.jar?.sha256 === createHash('sha256').update(supportedBytes).digest('hex') && benchmark.environment?.jar?.bytes === supportedBytes.length && benchmark.environment?.routing_guidance?.estimated_tokens > 0 && benchmark.environment?.routing_guidance?.estimated_tokens <= 250)
    check('benchmark-results.json 记录 3.9.0/1.13.0 的 schema、低噪提示分面、回放文本字节、后续原生调用与 summary_only 字段', benchmark.schema_overhead?.core_eager?.schemaBytes === 16351 && benchmark.schema_overhead?.core_eager?.schemaTokenEstimate === 4735 && benchmark.schema_overhead?.core_eager?.tools?.find((t) => t.name === 'jcode_impact')?.bytes === 5663 && benchmark.schema_overhead?.full_on_demand?.schemaBytes === 50428 && benchmark.schema_overhead?.full_on_demand?.schemaTokenEstimate === 14718 && benchmark.simulated_replay?.core_eager?.totals?.jcodeBytes === 1817 && benchmark.simulated_replay?.core_eager?.totals?.summaryOnlyCalls === 0 && benchmark.simulated_replay?.core_eager?.totals?.nativeFollowup?.grep === 4 && benchmark.simulated_replay?.core_eager?.totals?.hintsShown === 2 && benchmark.simulated_replay?.core_eager?.totals?.hintsConverted === 2 && benchmark.simulated_replay?.core_eager?.totals?.hintsByType?.['unknown:jcode_impact:unknown']?.shown === 1 && benchmark.simulated_replay?.core_eager?.totals?.facadeCalls === 10 && benchmark.simulated_replay?.core_eager?.totals?.facadeNoEvidenceCalls === 2 && benchmark.simulated_replay?.full_on_demand?.totals?.jcodeBytes === 646 && benchmark.simulated_replay?.full_on_demand?.totals?.nativeFollowup?.read === 5 && benchmark.simulated_replay?.full_on_demand?.totals?.hintsShown === 0 && benchmark.environment?.routing_guidance?.estimated_tokens === 208)
  }
}
const reportPath = 'docs/benchmark-report.md'
if (existsSync(join(ROOT, reportPath))) {
  const report = readText(reportPath)
  check('docs/benchmark-report.md 记录方法、模拟口径、未测项、默认值定稿与复现命令', ['core+eager', 'full+on-demand', '模拟', '未测', '不编造', 'hintCooldownTurns=3', '≤4000', 'benchmark-results.json', 'scripts/benchmark/run.mjs'].every((token) => report.includes(token)))
  check('docs/benchmark-report.md 已按 3.9.0 / 插件 1.13.0 口径重测、记录 3.9.0 构建产物哈希、schema 重测数字、证据边界并写明默认值依据', ['插件 1.13.0','内置 JCodeIndex 3.9.0','java-code-indexer-3.9.0.jar','25,851,635','4763a514e19c17f4ccb447e742af639ba343ebed6518c5830efa0f32215fa255','16,351','4,735','5,663','50,428','14,718','1/3.08','208 tokens','1,817','646','summaryOnlyCalls','negative_claim_safe','hintsShown','hintsConverted','hintsByType','facadeCalls','facadeNoEvidenceCalls','changes_analyzed','Outer$Inner','lifecycle','未测','snapshot_kind','commit_verified','facadeParamErrors','facadeServerErrors','facadeTimeouts','waited_ms','control_timeout','trace_config_chain','chains','config_entries','conditional_usages'].every((token) => report.includes(token)))
}
const DOC_SCREENSHOTS = ['overview.png', 'settings.png', 'workspace-menu.png']
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
for (const name of DOC_SCREENSHOTS) {
  const relative = `docs/screenshots/${name}`
  const absolute = join(ROOT, relative)
  const bytes = existsSync(absolute) && statSync(absolute).isFile() ? readFileSync(absolute) : Buffer.alloc(0)
  check(`${relative} 已随包提供且是有效 PNG（10–300 KB）`, bytes.length >= 10 * 1024 && bytes.length <= 300 * 1024 && bytes.subarray(0, 8).equals(PNG_MAGIC) && packed.has(relative))
}
for (const readme of ['README.md', 'README.zh.md']) {
  if (existsSync(join(ROOT, readme))) {
    const text = readText(readme)
    check(`${readme} 保持精简（3–12 KB），避免把逐版契约堆回首页`, text.length >= 3000 && text.length <= 12000, `实际 ${text.length} 字符`)
    check(`${readme} 覆盖安装、快速开始、核心 3.9.0、core/full 档位与 brief 信封`, ['dsh-jcodeindex', pkg.version, '3.9.0', 'Java 21', 'projectRoot', 'projects', 'runtimeMode', 'toolProfile', 'toolLoading', 'jcode_index', 'jcode_impact', 'next.cursor', 'verbose', 'mcp__jcodeindex__load_tools', 'detect_dead_code', 'CHANGELOG.md', 'skills/jcodeindex/SKILL.md', 'docs/SKILL-REFERENCE.md'].every((token) => text.includes(token)))
    check(`${readme} 说明 1.0.0 的自动刷新、主动引导/提示、一键审计与报告路径/新配置`, ['3.2.0', 'auto_refresh', 'index_notice', 'autoIndex', 'proactiveHints', 'promptGuidance', 'reportsDir', 'audit', 'dead-code', 'half-wired', '.jindexer/reports', 'gitignore'].every((token) => text.includes(token)))
    check(`${readme} 说明 1.1.0 的本地离线度量（可关/有界/不存源码）、10 任务 benchmark 与默认值定稿/未测声明`, ['metricsEnabled', 'metrics.json', '200', 'benchmark', 'docs/benchmark-report.md', 'hintCooldownTurns', 'eager', ...(readme === 'README.md' ? ['≤3 turns', 'calls (core/full)', 'not measured', 'never source'] : ['3 轮', 'core facade 与 full', '未测', '不存源码'])].every((token) => text.includes(token)))
    check(`${readme} 说明当前 ${pkg.version} / 核心 3.9.0 的配置到行为链路 chain（config_entries/bindings/chains/conditional_usages/gaps 与 value_reads/getter_refs/field_reads/environment_reads）、快照来源/降级/等待提示/度量细分、别名/唯一后缀、changes/precheck/paths、tests 最小测试选择、路由与冷却、度量分面及配置/审计/路由证据契约`, [pkg.version, '3.9.0', 'trace_config_chain', 'config_entries', 'bindings', 'chains', 'conditional_usages', 'gaps', 'value_reads', 'getter_refs', 'field_reads', 'environment_reads', 'snapshot_kind', 'commit_verified', 'degraded', 'waited_ms', 'stale_reason', 'next_retry_after_ms', '-32602', 'facadeParamErrors', 'facadeServerErrors', 'facadeTimeouts', 'PROJECT_REQUIRED', 'precheck', 'changes', 'paths', 'direction', 'depth', 'cycles[]', 'unresolved[]', 'boundary_nodes[]', 'entry_points[]', 'truncated_reason', ...(readme === 'README.md' ? ['aliases', 'unique relative suffix'] : ['别名', '唯一后缀']), 'hintCooldownStep', 'hintMaxCooldownTurns', 'hintsByType', 'byFacade', '/v1/refresh', '3.2.0', 'summary_only', 'verify', 'negative_claim_safe', 'counts', 'match_type', 'field_path', 'reason_code', 'reason_label', 'review_bucket', 'min_confidence', 'java_method', 'handler', 'jcodeBytes', 'nativeFollowup', 'facadeErrors', 'facadeNoEvidenceCalls', 'tests', 'selector', 'bucket', 'weak_candidates', 'name_only_path', 'name_pattern', 'suggested_commands', 'covers', 'confidence', 'executed:false', 'max_changes', 'covered', 'weak_only', 'no_test_found', 'changes_analyzed', 'lifecycle', 'Outer$Inner', '{cursor}'].every((token) => text.includes(token)))
    const localImages = [...text.matchAll(/!\[[^\]]*\]\((docs\/screenshots\/[^)]+)\)/g)].map((match) => match[1])
    check(`${readme} 引用全部三张脱敏截图且所有相对图片均存在`, DOC_SCREENSHOTS.every((name) => localImages.includes(`docs/screenshots/${name}`)) && localImages.every((relative) => existsSync(join(ROOT, relative))))
  }
}

if (failures.length > 0) {
  console.error(`✗ 插件包检查未通过：${failures.length} 项失败，${passed} 项通过`)
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}
console.log(`✓ 插件包检查通过：${passed} 项全部通过（${pkg.name}@${pkg.version}，打包 ${packed.size} 个文件，内置核心 3.9.0；原生下载仍锁定已验证的 3.2.0，覆盖 win32-x64 / linux-x64 / darwin-arm64 三平台）`)
