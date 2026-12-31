/**
 * dsh-jcodeindex — DeepSeek Harness host plugin.
 *
 * Registers the bundled JCodeIndex MCP server (a Java 21 stdio process) through
 * the official `mcpManager` service and contributes a usage skill through
 * `skills`. The plugin owns no MCP client code: DSH's mcp-manager / mcp-client
 * packages handle transport, tool naming, timeouts, reconnect and lifecycle.
 *
 * Every registration is tied to this plugin's Cordis scope, so disabling the
 * plugin or editing its configuration disposes the server and re-registers it.
 */
import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createRuntimeManager, JCODEINDEX_VERSION, PLUGIN_VERSION, managedNativeInfo, probeNative, resolveDshHome, resolveNative,
} from './runtime.js'
import {
  CONTROL_FILE, createCoreControlClient, isControlBusyError, isControlFallbackError, isControlOverloadedError,
  readControlMeta, waitForCoreOverview,
} from './core-client.js'
import {
  DEFAULT_REPORTS_DIR, ROUTING_SECTION_NAME, ROUTING_ORDER, STATUS_SOURCE_KIND,
  AUDIT_KIND_LABELS, auditCliArgs, buildHintMessage, buildRoutingGuidance, buildStatusMessage, createHintTracker,
  ensureReportsIgnored, isJavaWorkspace, listReports, normalizeAuditFormat, normalizeAuditKind,
  readReportText, resolveReportsDir, safeReportName,
} from './proactive.js'
import { createMetricsStore } from './metrics.js'

export const name = 'dsh-jcodeindex'
export const inject = ['mcpManager']

export const SERVER_NAME = 'jcodeindex'
export const SKILL_NAME = 'jcodeindex'
export const MIN_JAVA_MAJOR = 21
export const CONTROL_PATH = '/api/jcodeindex/rpc'
export const CONTROL_HEADER = 'x-dsh-jcodeindex'

const TAG = '[dsh-jcodeindex]'

const HERE = dirname(fileURLToPath(import.meta.url))
export const PACKAGE_ROOT = resolve(HERE, '..')
export const BUNDLED_JAR = join(PACKAGE_ROOT, 'vendor', 'java-code-indexer-3.9.1.jar')
const BUNDLED_SKILL = join(PACKAGE_ROOT, 'skills', SKILL_NAME, 'SKILL.md')

/** @deepseek-ai/schemastery is resolved from the DSH host; a plain Node process without it still loads this module. */
let z = null
try {
  z = (await import('@deepseek-ai/schemastery')).default
} catch (error) {
  z = null
  console.warn(`${TAG} @deepseek-ai/schemastery 不可解析，将跳过配置 schema：${messageOf(error)}`)
}

/** Configuration schema of the dsh-jcodeindex host row. */
export function buildConfigSchema(z) {
  return z.object({
    projectRoot: z.string().default('').description(
      '单项目模式：要索引的 Java 项目根目录（绝对路径，或相对 DSH 进程工作目录）。留空时依次读取环境变量 JCODEINDEX_PROJECT_ROOT 和 $DSH_HOME/jcodeindex/config.json；都没有则本插件不启动 MCP（技能仍可用）。配置了 projects 时忽略此项。',
    ).volatile(),
    projects: z.array(z.object({
      name: z.string().required().description('多项目模式下的项目名，必须非空且唯一；调用工具时作为 project 参数。'),
      root: z.string().required().description('该项目的根目录路径；每个项目使用自己的 <root>/.jindexer 存放索引。'),
    })).default([]).description(
      '多项目模式：[{ name: "order-service", root: "D:\\\\work\\\\order-service" }]。非空时优先于 projectRoot（即使只有一项也按多项目模式运行，工具带 project 参数）。',
    ).volatile(),
    runtimeMode: z.union(['auto', 'java', 'native']).default('auto').description(
      '运行时偏好。auto（默认）：优先使用可用的 Java 21+，没有时尝试 GraalVM 原生版；java：只使用 Java 21+；native：只使用 GraalVM 原生版（nativePath 或插件托管版本），不探测 Java。',
    ).volatile(),
    nativePath: z.string().default('').description(
      'GraalVM 原生版 jindexer 可执行文件路径。留空时使用本插件在 DSH_HOME/jcodeindex/runtimes 下托管安装的官方原生版（可在设置页由用户确认后下载）。runtimeMode 为 auto 时仅在未找到可用 Java 后才使用它。',
    ).volatile(),
    javaPath: z.string().default('').description(
      'Java 21+ 可执行文件路径（如 D:\\\\Java\\\\jdk-21\\\\bin\\\\java.exe）。仅在使用 Java 运行时（runtimeMode 为 java，或 auto 选了 Java）时生效。此字段优先；一旦填写即为严格的唯一候选，不合格（含主版本低于 21）不回退到环境变量。留空时：若设置了环境变量 JCODEINDEX_JAVA，则只使用它；两者都留空时才依次尝试 JAVA_HOME/bin/java 与 PATH 中的 java（JAVA_HOME 低于 21 会跳过并回退到 PATH）。不能运行 Java 时可在设置页改用或下载原生版。',
    ).volatile(),
    jarPath: z.string().default('').description(
      '自定义 JCodeIndex MCP 可执行 jar 路径；留空使用插件内置的 java-code-indexer-3.9.1.jar。自定义 jar 建议使用随包 3.9.1（须兼容 tool_profile 档位、auto_refresh/index_notice、audit CLI；最低兼容 2.2.0，完整证据契约需要 2.6.3+；2.7.0 新增 audit_config_tree、framework_usage、read_write_asymmetry、index_commit_line 与工作区摘要字段；2.8.0/2.9.0 为依赖、分页与配置解析修复；3.0.0 新增 core/full 档位与 6 个任务型 facade；3.1.0 新增 auto_refresh 默认自动刷新、index_notice 与 audit 报告 CLI，索引格式仍为 4；3.2.0 为可信度与度量增强；3.3.0 新增默认 limit 5、12KB brief 字节预算、summary_only、verify[] 与 index.fresh/negative_claim_safe；3.4.0 新增控制面 /v1/refresh；3.4.1 修复并发 SQLite 忙锁与刷新收尾窗口；3.4.2 多项目 facade 强制显式 project 并新增 precheck；3.5.0 支持工作区根路径/唯一相对后缀与 jcode_impact mode=changes；3.6.1 将 config trace 命中绑定放入 brief evidence 并标注 exact/parent_prefix/child_binding 与 value_reads 边界，audit 增加 reason_code/review_bucket/min_confidence/reason 与原因分布，routes evidence 带 HTTP 方法、完整路径和 handler 方法，零结果就地说明能否作否定证据，summary_only 的 counts 改为可展开总账语义，cursor 支持摘要/verbose 投影切换；3.7.1 新增 jcode_impact mode=paths 传递影响与调用链；3.8.0 原地升级 jcode_impact mode=tests：selector/weak_candidates/suggested_commands，name_pattern 只进弱候选，旧 related_tests 与旧参数移除；3.8.1 修复 next 恢复为 {cursor} 对象、summary_only 不再指向未返回明细、截断时以 changes_analyzed 区分已分析数，生命周期方法强关联测试类，@Nested 测试用可运行 Outer$Inner 名并解析外层字段；3.9.1 修复 #43–#46：控制面只读超时有界与 /v1/overview 写入期内存降级快照，索引记录 snapshot_kind/commit_verified 并收紧 negative_claim_safe，增量等待不再限 8 个变更文件并给出 stale_reason/waited_ms/next_retry_after_ms，参数错误改 -32602 Invalid params（PROJECT_REQUIRED 带 error.data）；tests 入参含 files/base/head/max_changes，建议命令仅建议不执行）。',
    ).volatile(),
    toolProfile: z.union(['core', 'full']).default('core').description(
      '内置核心的 MCP 工具档位。core（默认）：只暴露 6 个任务型 facade（jcode_impact / jcode_routes / jcode_beans / jcode_config / jcode_audit / jcode_index），返回 answer-first 的 brief 信封，适合直接 eager 加载且最省上下文；full：暴露 2.9.0 的全部底层工具（单项目 32、多项目 34），适合需要原始字段或 verbose 全量结果的场景。插件通过 JINDEX_TOOL_PROFILE 环境变量传给内置核心，优先于 env 中同名的自定义值。',
    ).volatile(),
    toolLoading: z.union(['on-demand', 'eager']).description(
      '工具加载方式。留空（推荐）时按 toolProfile 取默认：core → eager（6 个 facade 直接进入工具列表，无需 load_tools）；full → on-demand（模型先调用 mcp__jcodeindex__load_tools 按需加载）。显式填 on-demand 或 eager 可覆盖对应档位的默认。',
    ).volatile(),
    startupTimeoutMs: z.number().min(1000).max(300000).step(1).default(60000).description(
      '运行时进程启动并完成 initialize 的等待上限（毫秒），默认 60000。',
    ).volatile(),
    toolCallTimeoutMs: z.number().min(1000).max(3600000).step(1).default(600000).description(
      '单次 MCP 工具调用超时（毫秒），默认 600000（10 分钟）；大项目首次 reindex 可能较久。',
    ).volatile(),
    autoIndex: z.boolean().default(true).description(
      '检测到 Java/Spring 工作区的 agent 会话时，在后台自动确保索引就绪，并用一行状态提示告知完成/重建/失败；非 Java 工作区不触发。关闭后仍可手动重建。',
    ).volatile(),
    proactiveHints: z.boolean().default(true).description(
      '仅在结果呈现高置信结构信号时追加一行 JCodeIndex 提示：跨类 Java grep、Controller 路由、接口/Bean/配置绑定读取、具体配置键或 pom 构建结构；普通 DTO/局部读取、任意词或零命中 grep 不提示。提示带当前 project 与 summary_only:true，未转化时自适应延长冷却并封顶，不改写原结果。',
    ).volatile(),
    promptGuidance: z.boolean().default(true).description(
      'Java/Spring 工作区使用 core 工具档位时，向 agent 的系统提示注入一段简短路由规则（仅 Java 任务；覆盖计划/改动前 precheck、评审、实现依赖、配置/路由/Bean/审计；先索引状态再结构查询最后按需核验；约 300 tokens 上限）。',
    ).volatile(),
    reportsDir: z.string().default(DEFAULT_REPORTS_DIR).description(
      '一键审计报告输出目录（相对项目根目录，默认 .jindexer/reports）；插件会确保该目录写入项目 .gitignore，避免报告被索引提交。',
    ).volatile(),
    hintCooldownTurns: z.number().min(1).max(50).step(1).default(3).description(
      '主动提示的基础冷却（默认 3 轮）。提示在归因窗内未转化为对应 facade 时按 1 轮递增，最高为基础值的 4 倍（默认 12 轮）；转化成功或恢复采用 facade 后回到基础冷却。',
    ).volatile(),
    hintAdaptiveCooldown: z.boolean().default(true).description(
      '是否对未转化的主动提示自适应延长冷却；关闭后始终使用 hintCooldownTurns 基础冷却。',
    ).volatile(),
    hintCooldownStep: z.number().min(0).max(10).step(1).default(1).description(
      '每次归因窗结束仍未转化时冷却增加的轮数（默认 1 轮）；仅在 hintAdaptiveCooldown=true 时生效，设为 0 等价于固定冷却。',
    ).volatile(),
    hintMaxCooldownTurns: z.number().min(0).max(200).step(1).default(0).description(
      '自适应冷却的上限（轮）。0（默认）表示自动使用 hintCooldownTurns 的 4 倍；显式上限小于基础冷却时按基础值处理。',
    ).volatile(),
    metricsEnabled: z.boolean().default(true).description(
      '本地离线度量（默认开启）：只在本机 $DSH_HOME/jcodeindex/metrics.json 统计会话标识哈希、工具名、调用/提示转化/同文件采纳/审计报告计数与时间，不存代码内容、不联网；关闭后停止采集且不再写入。',
    ).volatile(),
    env: z.dict(String).default({}).description(
      '传给 JCodeIndex 子进程的额外环境变量，例如 { "INDEXER_THREADS": "4", "INDEXER_LOG_LEVEL": "INFO" }。',
    ).volatile(),
  })
}

export const Config = z === null ? undefined : buildConfigSchema(z)

/** Thrown when neither the plugin config, nor the environment, nor the fallback file names a project. */
export class MissingProjectConfigError extends Error {
  constructor() {
    super(
      `${TAG} 尚未配置要索引的 Java 项目：请在 DSH 插件设置中填写 projectRoot（单项目根目录）或 projects（多项目列表），`
      + '也可以设置环境变量 JCODEINDEX_PROJECT_ROOT，或写入 $DSH_HOME/jcodeindex/config.json（如 {"projectRoot":"D:\\\\work\\\\demo"}）。'
      + '配置完成前不会启动 JCodeIndex 的 MCP 服务器；修改配置并保存后会热应用并启动，也可启用/停用插件来重试。',
    )
    this.name = 'MissingProjectConfigError'
  }
}

function messageOf(error) {
  return error && typeof error.message === 'string' ? error.message : String(error)
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function invalid(message) {
  throw new Error(`${TAG} 配置错误：${message}`)
}

/**
 * Validate and fill defaults for the plugin config. Accepts undefined / a
 * schema-resolved object / a hand-written object; never throws for omitted
 * optional fields, always throws a descriptive error for invalid values.
 */
export function normalizeConfig(raw) {
  const source = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  // Volatile Cordis config fields arrive as Refs; their value must be read
  // through get(). Plain objects (tests, direct callers) pass through.
  const input = Object.fromEntries(
    Object.keys(source).map((key) => {
      const value = source[key]
      return [key, value !== null && value !== undefined && typeof value.get === 'function' ? value.get() : value]
    }),
  )

  const projectRoot = text(input.projectRoot)
  const javaPath = text(input.javaPath)
  const jarPath = text(input.jarPath)
  const nativePath = text(input.nativePath)

  const runtimeMode = input.runtimeMode === undefined ? 'auto' : input.runtimeMode
  if (runtimeMode !== 'auto' && runtimeMode !== 'java' && runtimeMode !== 'native') {
    invalid(`runtimeMode 只能是 "auto"、"java" 或 "native"，收到 ${JSON.stringify(runtimeMode)}`)
  }

  const toolProfile = input.toolProfile === undefined ? 'core' : input.toolProfile
  if (toolProfile !== 'core' && toolProfile !== 'full') {
    invalid(`toolProfile 只能是 "core" 或 "full"，收到 ${JSON.stringify(toolProfile)}`)
  }

  const toolLoading = input.toolLoading === undefined
    ? (toolProfile === 'core' ? 'eager' : 'on-demand')
    : input.toolLoading
  if (toolLoading !== 'on-demand' && toolLoading !== 'eager') {
    invalid(`toolLoading 只能是 "on-demand" 或 "eager"，收到 ${JSON.stringify(toolLoading)}`)
  }

  const startupTimeoutMs = input.startupTimeoutMs === undefined ? 60_000 : input.startupTimeoutMs
  if (typeof startupTimeoutMs !== 'number' || !Number.isFinite(startupTimeoutMs) || startupTimeoutMs < 1_000 || startupTimeoutMs > 300_000) {
    invalid('startupTimeoutMs 必须是 1000 到 300000 之间的数字（毫秒）')
  }

  const toolCallTimeoutMs = input.toolCallTimeoutMs === undefined ? 600_000 : input.toolCallTimeoutMs
  if (typeof toolCallTimeoutMs !== 'number' || !Number.isFinite(toolCallTimeoutMs) || toolCallTimeoutMs < 1_000 || toolCallTimeoutMs > 3_600_000) {
    invalid('toolCallTimeoutMs 必须是 1000 到 3600000 之间的数字（毫秒）')
  }

  const readBoolean = (key, fallback) => {
    if (input[key] === undefined) return fallback
    if (typeof input[key] !== 'boolean') invalid(`${key} 必须是 true 或 false，收到 ${JSON.stringify(input[key])}`)
    return input[key]
  }
  const autoIndex = readBoolean('autoIndex', true)
  const proactiveHints = readBoolean('proactiveHints', true)
  const promptGuidance = readBoolean('promptGuidance', true)
  const metricsEnabled = readBoolean('metricsEnabled', true)
  const reportsDir = input.reportsDir === undefined ? DEFAULT_REPORTS_DIR : text(input.reportsDir)
  if (!reportsDir) invalid('reportsDir 不能为空；留空请直接删除该配置项以使用默认值 .jindexer/reports')
  const hintCooldownTurns = input.hintCooldownTurns === undefined ? 3 : input.hintCooldownTurns
  if (!Number.isInteger(hintCooldownTurns) || hintCooldownTurns < 1 || hintCooldownTurns > 50) {
    invalid('hintCooldownTurns 必须是 1 到 50 之间的整数（轮）')
  }
  const hintAdaptiveCooldown = readBoolean('hintAdaptiveCooldown', true)
  const hintCooldownStep = input.hintCooldownStep === undefined ? 1 : input.hintCooldownStep
  if (!Number.isInteger(hintCooldownStep) || hintCooldownStep < 0 || hintCooldownStep > 10) {
    invalid('hintCooldownStep 必须是 0 到 10 之间的整数（轮）')
  }
  const hintMaxCooldownTurns = input.hintMaxCooldownTurns === undefined ? 0 : input.hintMaxCooldownTurns
  if (!Number.isInteger(hintMaxCooldownTurns) || hintMaxCooldownTurns < 0 || hintMaxCooldownTurns > 200) {
    invalid('hintMaxCooldownTurns 必须是 0 到 200 之间的整数（轮）；0 表示自动取基础冷却的 4 倍')
  }

  let projects = []
  if (input.projects !== undefined) {
    if (!Array.isArray(input.projects)) {
      invalid('projects 必须是形如 [{ name: "order-service", root: "D:\\\\work\\\\order-service" }] 的数组')
    }
    const seen = new Set()
    projects = input.projects.map((entry, index) => {
      if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
        invalid(`projects[${index}] 必须是包含 name 和 root 的对象`)
      }
      const name = text(entry.name)
      const root = text(entry.root)
      if (!name) invalid(`projects[${index}].name 不能为空`)
      if (!root) invalid(`projects[${index}].root 不能为空`)
      if (seen.has(name)) invalid(`projects 中存在重复的项目名 "${name}"，项目名必须唯一`)
      seen.add(name)
      return { name, root }
    })
  }

  let env = {}
  if (input.env !== undefined) {
    if (input.env === null || typeof input.env !== 'object' || Array.isArray(input.env)) {
      invalid('env 必须是字符串键值对象，例如 { "INDEXER_THREADS": "4" }')
    }
    for (const [key, value] of Object.entries(input.env)) {
      if (typeof value !== 'string') invalid(`env.${key} 必须是字符串`)
    }
    env = { ...input.env }
  }

  return {
    projectRoot, projects, javaPath, jarPath, runtimeMode, nativePath, toolProfile, toolLoading, startupTimeoutMs, toolCallTimeoutMs,
    autoIndex, proactiveHints, promptGuidance, reportsDir, hintCooldownTurns,
    hintAdaptiveCooldown, hintCooldownStep, hintMaxCooldownTurns, metricsEnabled, env,
  }
}

/**
 * Environment of the bundled MCP process: user extras plus the selected tool
 * profile. The plugin setting is authoritative so a stale JINDEX_TOOL_PROFILE
 * copied into env can never silently switch the tool surface away from the
 * profile the settings card and tests promise.
 */
export function resolveLaunchEnv(config) {
  return { ...config.env, JINDEX_TOOL_PROFILE: config.toolProfile }
}

/** Parse a `java -version` output into { version, major }. */
export function parseJavaVersion(output) {
  const match = /version\s+"([^"]+)"/i.exec(String(output ?? ''))
  if (!match) return { version: '', major: Number.NaN }
  const parts = match[1].split(/[._+-]/)
  let major = Number.parseInt(parts[0], 10)
  if (major === 1) major = Number.parseInt(parts[1] ?? '', 10)
  return { version: match[1], major: Number.isFinite(major) ? major : Number.NaN }
}

/** Run `java -version` with a short timeout and report what was found. */
export function probeJava(command) {
  const result = spawnSync(command, ['-version'], { encoding: 'utf8', timeout: 15_000, windowsHide: true })
  if (result.error) {
    return {
      ok: false,
      version: '',
      major: Number.NaN,
      reason: result.error.code === 'ENOENT' ? '找不到可执行文件' : messageOf(result.error),
    }
  }
  const output = `${result.stderr ?? ''}\n${result.stdout ?? ''}`
  const { version, major } = parseJavaVersion(output)
  if (!version) {
    return { ok: false, version: '', major: Number.NaN, reason: `无法识别 java -version 输出（退出码 ${result.status}）` }
  }
  if (result.status !== 0) {
    return { ok: false, version, major, reason: `java -version 退出码 ${result.status}` }
  }
  return { ok: true, version, major, reason: '' }
}

/**
 * Pick the Java executable: explicit javaPath / JCODEINDEX_JAVA first (strict),
 * otherwise JAVA_HOME/bin/java then PATH's `java`, skipping any candidate below
 * the minimum major version.
 */
export function resolveJava(config, options = {}) {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const probe = options.probe ?? probeJava
  const exe = platform === 'win32' ? 'java.exe' : 'java'

  const candidates = []
  const explicitPath = config.javaPath
  const envJava = text(env.JCODEINDEX_JAVA)
  if (explicitPath) candidates.push({ path: explicitPath, label: 'javaPath', explicit: true })
  else if (envJava) candidates.push({ path: envJava, label: 'JCODEINDEX_JAVA', explicit: true })
  else {
    const javaHome = text(env.JAVA_HOME)
    if (javaHome) candidates.push({ path: join(javaHome, 'bin', exe), label: 'JAVA_HOME', explicit: false })
    candidates.push({ path: 'java', label: 'PATH', explicit: false })
  }

  const attempts = []
  for (const candidate of candidates) {
    const result = probe(candidate.path)
    if (result.ok && result.major >= MIN_JAVA_MAJOR) {
      return { javaPath: candidate.path, version: result.version, major: result.major, source: candidate.label }
    }
    const reason = result.ok
      ? `Java ${result.version}（主版本 ${result.major}）低于要求的 ${MIN_JAVA_MAJOR}`
      : result.reason
    attempts.push(`${candidate.label} → ${candidate.path}：${reason}`)
    if (candidate.explicit) break
  }

  throw new Error(
    `${TAG} 未找到可用的 Java ${MIN_JAVA_MAJOR}+ 运行时。请安装 JDK/JRE 21 或更新版本，`
    + `并在插件配置 javaPath（或环境变量 JCODEINDEX_JAVA / JAVA_HOME）中指向它。尝试结果：${attempts.join('；')}`,
  )
}

function resolveJarPath(config) {
  if (config.jarPath) {
    const explicit = resolve(config.jarPath)
    if (!existsSync(explicit) || !safeIsFile(explicit)) {
      invalid(`jarPath 指向的文件不存在：${explicit}`)
    }
    return explicit
  }
  if (existsSync(BUNDLED_JAR) && safeIsFile(BUNDLED_JAR)) return BUNDLED_JAR
  // 自愈（1.3.1）：DSH 进程可能仍加载着旧版插件模块，其硬编码 jar 名会在升级后缺失。
  // vendor 目录下若存在其它版本的 java-code-indexer-*.jar，选择版本号最高的作为回退；
  // 下一次宿主重载后会优先使用当前版本的 BUNDLED_JAR。
  const vendorDir = join(PACKAGE_ROOT, 'vendor')
  let fallback = null
  try {
    const candidates = readdirSync(vendorDir)
      .map((name) => ({ name, match: /^java-code-indexer-(\d+(?:\.\d+)*)\.jar$/.exec(name) }))
      .filter((item) => item.match)
      .sort((a, b) => compareVersion(b.match[1], a.match[1]))
    for (const item of candidates) {
      const candidate = join(vendorDir, item.name)
      if (safeIsFile(candidate)) { fallback = candidate; break }
    }
  } catch {
    fallback = null
  }
  if (fallback) return fallback
  throw new Error(`${TAG} 插件内置的 JCodeIndex jar 缺失：${BUNDLED_JAR}。请重新安装插件，或在插件配置中用 jarPath 指定一个 JCodeIndex MCP 可执行 jar。`)
}

function compareVersion(a, b) {
  const left = String(a).split('.').map((part) => Number(part) || 0)
  const right = String(b).split('.').map((part) => Number(part) || 0)
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] || 0) - (right[i] || 0)
    if (diff !== 0) return diff
  }
  return 0
}

function safeIsFile(path) {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function assertDirectory(path, label) {
  if (!existsSync(path)) invalid(`${label}不存在：${path}`)
  let isDirectory = false
  try {
    isDirectory = statSync(path).isDirectory()
  } catch {
    isDirectory = false
  }
  if (!isDirectory) invalid(`${label}不是目录：${path}`)
}

/** Parse the SKILL.md frontmatter (name / description) and return the body as the model sees it. */
export function parseSkillMarkdown(markdown) {
  const source = String(markdown ?? '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  if (!source.startsWith('---\n')) return { meta: {}, content: source.trim() }
  const close = source.indexOf('\n---', 4)
  if (close === -1) return { meta: {}, content: source.trim() }
  const meta = {}
  for (const line of source.slice(4, close).split('\n')) {
    const match = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line)
    if (!match) continue
    let value = match[2].trim()
    if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1).replace(/''/g, "'")
    else if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1)
    meta[match[1]] = value
  }
  return { meta, content: source.slice(close + 4).replace(/^\s*\n/, '').trim() }
}

/** Read and validate the bundled skill definition. */
export function readBundledSkill() {
  const { meta, content } = parseSkillMarkdown(readFileSync(BUNDLED_SKILL, 'utf8'))
  const skillName = meta.name || SKILL_NAME
  const description = meta.description || ''
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skillName)) throw new Error(`${TAG} 内置 SKILL.md 的 name 不是 kebab-case：${skillName}`)
  if (!description) throw new Error(`${TAG} 内置 SKILL.md 缺少 description`)
  if (!content) throw new Error(`${TAG} 内置 SKILL.md 没有正文`)
  return { name: skillName, description, content }
}

function resolveProjectSource(config, env, dshHome) {
  if (config.projects.length > 0) return { mode: 'multi', projects: config.projects, origin: '插件配置 projects' }
  if (config.projectRoot) return { mode: 'single', projectRoot: config.projectRoot, origin: '插件配置 projectRoot' }

  const envRoot = text(env.JCODEINDEX_PROJECT_ROOT)
  if (envRoot) return { mode: 'single', projectRoot: envRoot, origin: '环境变量 JCODEINDEX_PROJECT_ROOT' }

  const file = join(dshHome, 'jcodeindex', 'config.json')
  if (existsSync(file)) {
    let parsed
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    } catch (error) {
      invalid(`无法解析 ${file}：${messageOf(error)}`)
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      invalid(`${file} 必须是 JSON 对象，例如 {"projectRoot": "D:\\\\work\\\\demo"}`)
    }
    let fromFile
    try {
      fromFile = normalizeConfig({ projectRoot: parsed.projectRoot ?? '', projects: parsed.projects ?? [] })
    } catch (error) {
      invalid(`${file} 中的项目配置无效：${messageOf(error)}`)
    }
    if (fromFile.projects.length > 0) return { mode: 'multi', projects: fromFile.projects, origin: file }
    if (fromFile.projectRoot) return { mode: 'single', projectRoot: fromFile.projectRoot, origin: file }
  }

  throw new MissingProjectConfigError()
}

/** Deterministic YAML read by JCodeIndex's ConfigLoader in multi-project mode. */
export function renderWorkspaceConfig(projects) {
  const lines = [
    '# Generated by dsh-jcodeindex. Do not edit by hand.',
    '# Change projects in the dsh-jcodeindex plugin configuration instead.',
    'projects:',
  ]
  for (const project of projects) {
    lines.push(`  - name: ${JSON.stringify(project.name)}`)
    lines.push(`    root: ${JSON.stringify(project.root)}`)
  }
  return `${lines.join('\n')}\n`
}

function ensureWorkspace(dataDir, configFile, content) {
  let current = null
  try {
    current = readFileSync(configFile, 'utf8')
  } catch {
    current = null
  }
  if (current === content) return
  try {
    mkdirSync(dataDir, { recursive: true })
    writeFileSync(configFile, content, 'utf8')
  } catch (error) {
    throw new Error(`${TAG} 无法写入多项目工作区配置 ${configFile}：${messageOf(error)}`, { cause: error })
  }
}

/**
 * Resolve the complete stdio launch plan for the MCP server.
 *
 * Single project: java -jar <jar> --project-root <root>, cwd = <root>.
 * Multi project:  java -jar <jar> --project-root <workspace>, where
 * <workspace>/.jindexer/config.yaml lists projects so JCodeIndex runs in its
 * own multi-project mode and keeps each project's index in <root>/.jindexer.
 */
/**
 * Pick the runtime honoring runtimeMode:
 *  - java:   Java 21+ only (strict; throws the detailed Java guidance on failure).
 *  - native: nativePath or the managed GraalVM build only; Java is never probed.
 *  - auto:   try Java 21+ first, then native; report both failures together.
 */
export function resolveRuntime(rawConfig, options = {}) {
  const config = normalizeConfig(rawConfig)
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const arch = options.arch ?? process.arch
  const cwd = options.cwd ?? process.cwd()
  const homeDir = options.homeDir ?? homedir()
  const dshHome = options.dshHome ?? resolveDshHome(env, cwd, homeDir)
  const nativeOptions = { cwd, env, platform, arch, dshHome, homeDir, probeNative: options.probeNative }
  const javaOptions = { env, platform, probe: options.probe }

  const javaRuntime = () => {
    const java = resolveJava(config, javaOptions)
    return {
      runtimeKind: 'java',
      command: java.javaPath,
      javaPath: java.javaPath,
      javaVersion: java.version,
      javaSource: java.source,
    }
  }
  const nativeRuntime = () => {
    const native = resolveNative(config, nativeOptions)
    return { runtimeKind: 'native', command: native.nativePath, ...native }
  }

  if (config.runtimeMode === 'java') return javaRuntime()
  if (config.runtimeMode === 'native') return nativeRuntime()
  let javaError = null
  try {
    return javaRuntime()
  } catch (error) {
    javaError = error
  }
  try {
    return nativeRuntime()
  } catch (nativeError) {
    throw new Error(
      `${TAG} 未找到可用的 JCodeIndex 运行时（runtimeMode=auto）。`
      + `Java 21+：${messageOf(javaError)} `
      + `原生版：${messageOf(nativeError)} `
      + '可以在插件设置中选择/填写 JDK 21+ 的 javaPath，或明确点击“下载原生版”后切换到 GraalVM 原生运行时。',
    )
  }
}

/** Non-throwing snapshot of every runtime option for the settings page. */
export function inspectRuntimes(rawConfig, options = {}) {
  const config = normalizeConfig(rawConfig)
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const arch = options.arch ?? process.arch
  const cwd = options.cwd ?? process.cwd()
  const homeDir = options.homeDir ?? homedir()
  const dshHome = options.dshHome ?? resolveDshHome(env, cwd, homeDir)
  const javaOptions = { env, platform, probe: options.probe }
  const nativeOptions = { cwd, env, platform, arch, dshHome, homeDir, probeNative: options.probeNative }

  let java
  try {
    const found = resolveJava(config, javaOptions)
    java = { ok: true, path: found.javaPath, version: found.version, major: found.major, source: found.source, error: '' }
  } catch (error) {
    java = { ok: false, path: '', version: '', major: Number.NaN, source: '', error: messageOf(error) }
  }
  let native
  try {
    const found = resolveNative(config, nativeOptions)
    native = { ok: true, path: found.nativePath, version: found.nativeVersion, source: found.nativeSource, error: '' }
  } catch (error) {
    native = { ok: false, path: '', version: '', source: '', error: messageOf(error) }
  }
  const managed = managedNativeInfo(dshHome, platform, arch)
  let active = null
  if (config.runtimeMode === 'java' && java.ok) active = { kind: 'java', path: java.path, version: java.version, source: java.source }
  if (config.runtimeMode === 'native' && native.ok) active = { kind: 'native', path: native.path, version: native.version, source: native.source }
  if (config.runtimeMode === 'auto') {
    if (java.ok) active = { kind: 'java', path: java.path, version: java.version, source: java.source }
    else if (native.ok) active = { kind: 'native', path: native.path, version: native.version, source: native.source }
  }
  const error = active ? '' : config.runtimeMode === 'java'
    ? java.error
    : config.runtimeMode === 'native' ? native.error : `${java.error} ${native.error}`.trim()
  return {
    mode: config.runtimeMode,
    platform,
    arch,
    java,
    native,
    managed: {
      supported: managed.supported,
      installed: managed.installed,
      path: managed.path ?? '',
      dir: managed.dir ?? '',
      version: managed.version,
      asset: managed.asset ?? '',
      assetUrl: managed.assetUrl ?? '',
      archiveSha256: managed.archiveSha256 ?? '',
      reason: managed.reason ?? '',
    },
    active,
    error,
  }
}

export function resolveLaunchPlan(rawConfig, options = {}) {
  const config = normalizeConfig(rawConfig)
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const cwd = options.cwd ?? process.cwd()
  const homeDir = options.homeDir ?? homedir()
  const dshHome = resolveDshHome(env, cwd, homeDir)

  const source = resolveProjectSource(config, env, dshHome)
  const runtime = resolveRuntime(config, options)
  const jarPath = runtime.runtimeKind === 'java' ? resolveJarPath(config) : undefined
  // Startup refresh policy is owned by core (auto_index_on_start / auto_refresh /
  // watch settings). The plugin only owns process lifecycle and UI.
  const launchArgs = (root) => runtime.runtimeKind === 'java'
    ? ['-jar', jarPath, '--project-root', root]
    : ['--project-root', root]

  if (source.mode === 'single') {
    const root = resolve(cwd, source.projectRoot)
    assertDirectory(root, 'Java 项目根目录')
    return {
      mode: 'single',
      origin: source.origin,
      ...runtime,
      jarPath,
      root,
      projectName: basename(root) || 'default',
      dataDir: join(root, '.jindexer'),
      args: launchArgs(root),
      cwd: root,
      // 0.9.0：档位通过环境变量传给核心（env 优先于 config.yaml），不存在 --tool-profile 参数。
      env: resolveLaunchEnv(config),
    }
  }

  const seen = new Map()
  const projects = source.projects.map((project) => {
    const root = resolve(cwd, project.root)
    assertDirectory(root, `项目 "${project.name}" 的根目录`)
    const key = platform === 'win32' ? root.toLowerCase() : root
    if (seen.has(key)) invalid(`projects 中的项目 "${seen.get(key)}" 与 "${project.name}" 指向同一根目录：${root}`)
    seen.set(key, project.name)
    return { name: project.name, root }
  })

  const fingerprint = createHash('sha256')
    .update(JSON.stringify(projects.map((project) => [project.name, project.root])))
    .digest('hex')
    .slice(0, 16)
  const workspace = join(dshHome, 'jcodeindex', 'workspaces', `projects-${fingerprint}`)
  const dataDir = join(workspace, '.jindexer')
  const configFile = join(dataDir, 'config.yaml')
  ensureWorkspace(dataDir, configFile, renderWorkspaceConfig(projects))

  return {
    mode: 'multi',
    origin: source.origin,
    ...runtime,
    jarPath,
    projects,
    workspace,
    configFile,
    dataDir,
    args: launchArgs(workspace),
    cwd: workspace,
    env: resolveLaunchEnv(config),
  }
}

function loggerOf(ctx) {
  try {
    if (typeof ctx.logger === 'function') return ctx.logger('dsh-jcodeindex')
    return ctx.logger
  } catch {
    return undefined
  }
}

function warn(logger, message) {
  if (logger && typeof logger.warn === 'function') logger.warn(message)
  else console.warn(message)
}

/** Register the bundled usage skill lazily; a missing skills service must never break the MCP server. */
function registerSkill(ctx, logger) {
  let skill
  try {
    skill = readBundledSkill()
  } catch (error) {
    warn(logger, `${TAG} 无法读取内置技能：${messageOf(error)}`)
    return
  }
  try {
    ctx.inject(['skills'], (scope) => {
      try {
        // DSH 的 SkillRegistration 同时要求正文 content 与来源 source（字符串）。
        // 运行时注册的 source 固定为 "runtime"；缺少它时 register() 本身不报错，
        // 但之后 skill() 加载该条目会在 validateDefinition 中失败。
        scope.skills.register({ name: skill.name, description: skill.description, content: skill.content, source: 'runtime' })
      } catch (error) {
        warn(logger, `${TAG} 注册内置技能 "${skill.name}" 失败：${messageOf(error)}`)
      }
    })
  } catch (error) {
    warn(logger, `${TAG} 无法注册内置技能 "${skill.name}"：${messageOf(error)}`)
  }
}

function logPlan(logger, plan, config) {
  if (!logger || typeof logger.info !== 'function') return
  const target = plan.mode === 'multi'
    ? `多项目 ${plan.projects.length} 个（工作区 ${plan.workspace}）`
    : `项目 ${plan.root}`
  const runtime = plan.runtimeKind === 'native'
    ? `GraalVM 原生版 ${plan.nativeVersion}（${plan.nativePath}）`
    : `Java ${plan.javaVersion}（${plan.javaPath}）`
  logger.info(`${TAG} 已注册 MCP 服务器 "${SERVER_NAME}"：${runtime}，${target}，工具档位 ${config.toolProfile}，工具加载 ${config.toolLoading}，配置来源 ${plan.origin}`)
}

// ————————————————————————————————————————————————————————————————————————
// 本地控制面：给插件设置页和侧栏工作区菜单提供同源 JSON RPC。
// 只监听 DSH 自己的 WebServer 路由，不新开端口；全部操作由用户点击触发。
// ————————————————————————————————————————————————————————————————————————

function rootKey(path, platform = process.platform) {
  const value = resolve(path)
  return platform === 'win32' ? value.toLowerCase() : value
}

/** Turn a workspace title or directory name into a safe, non-empty JCodeIndex project name. */
export function makeProjectName(candidate, fallback = 'project') {
  let value = typeof candidate === 'string' ? candidate.trim() : ''
  value = value.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return value || fallback
}

function uniqueProjectName(base, projects) {
  const taken = new Set(projects.map((project) => project.name.toLowerCase()))
  if (!taken.has(base.toLowerCase())) return base
  for (let i = 2; i < 10_000; i += 1) {
    const name = `${base}-${i}`
    if (!taken.has(name.toLowerCase())) return name
  }
  return `${base}-${Date.now()}`
}

function explicitProjects(config, cwd, platform = process.platform) {
  if (config.projects.length > 0) {
    return config.projects.map((project) => ({ name: project.name, root: resolve(cwd, project.root) }))
  }
  if (config.projectRoot) {
    const root = resolve(cwd, config.projectRoot)
    return [{ name: basename(root) || 'default', root }]
  }
  return []
}

/** File sizes inside one project's .jindexer directory, without opening SQLite. */
export function inspectIndexStorage(indexDir) {
  const parts = { db: 0, wal: 0, shm: 0 }
  let exists = false
  for (const [key, name] of [['db', 'index.db'], ['wal', 'index.db-wal'], ['shm', 'index.db-shm']]) {
    try {
      const info = statSync(join(indexDir, name))
      if (!info.isFile()) continue
      if (key === 'db') exists = true
      parts[key] = info.size
    } catch {
      // A missing WAL/SHM file is normal when the index is not open.
    }
  }
  return {
    exists,
    dbBytes: parts.db,
    walBytes: parts.wal,
    shmBytes: parts.shm,
    totalBytes: parts.db + parts.wal + parts.shm,
  }
}

let nodeSqlitePromise = null
function loadNodeSqlite() {
  if (!nodeSqlitePromise) {
    nodeSqlitePromise = import('node:sqlite').catch(() => null)
  }
  return nodeSqlitePromise
}

/**
 * Read-only statistics for a project's local JCodeIndex database.
 * Never creates, migrates, or repairs the file. A missing/old/locked database
 * is reported as `{available:false, reason}` so the overview keeps rendering.
 */
export async function readIndexStats(indexDir, options = {}) {
  const dbPath = join(indexDir, 'index.db')
  const empty = { symbols: 0, files: 0, chunks: 0, references: 0, lastIndexedAt: null }
  if (!existsSync(dbPath)) return { available: false, ...empty, reason: '索引数据库不存在。' }
  let db = null
  try {
    const sqlite = options.sqlite ?? await loadNodeSqlite()
    const DatabaseSync = sqlite?.DatabaseSync ?? sqlite?.default?.DatabaseSync
    if (typeof DatabaseSync !== 'function') {
      return { available: false, ...empty, reason: '当前 Node.js 不提供只读 SQLite 统计接口。' }
    }
    db = new DatabaseSync(dbPath, { readOnly: true })
    db.exec('PRAGMA busy_timeout = 250')
    const scalar = (sql) => {
      const row = db.prepare(sql).get()
      return row ? Number(Object.values(row)[0] ?? 0) || 0 : 0
    }
    return {
      available: true,
      symbols: scalar('SELECT COUNT(*) AS value FROM symbols'),
      files: scalar('SELECT COUNT(*) AS value FROM file_meta'),
      chunks: scalar('SELECT COUNT(*) AS value FROM chunks'),
      references: scalar('SELECT COUNT(*) AS value FROM code_references'),
      lastIndexedAt: scalar('SELECT MAX(last_indexed_at) AS value FROM file_meta') || null,
      reason: '',
    }
  } catch (error) {
    return { available: false, ...empty, reason: messageOf(error) }
  } finally {
    if (db) {
      try { db.close() } catch { /* already closed by a failed open */ }
    }
  }
}

/** Human-meaningful state shared by the Host overview and its UI tests. */
export function deriveProjectState({ storage, stats, job } = {}) {
  if (job && job.state === 'running') return 'indexing'
  if (job && job.state === 'error') return 'error'
  if (stats && stats.available && (Number(stats.files) > 0 || Number(stats.symbols) > 0 || Number(stats.lastIndexedAt) > 0)) return 'ready'
  if (storage && storage.exists) return stats && stats.available ? 'empty' : 'error'
  return 'unindexed'
}

function readJsonBody(req, limit = 256 * 1024) {
  return new Promise((resolveBody, rejectBody) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        rejectBody(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const textValue = Buffer.concat(chunks).toString('utf8')
        resolveBody(textValue ? JSON.parse(textValue) : {})
      } catch {
        rejectBody(new Error('请求体不是有效 JSON'))
      }
    })
    req.on('error', rejectBody)
  })
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(body)
}

/** Convert the core control plane's job JSON to the camelCase shape used by the UI. */
function textList(value) {
  return Array.isArray(value)
    ? value.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim())
    : []
}

export function normalizeCoreJob(job, target = {}) {
  if (!job || typeof job !== 'object') return null
  const status = job.status || job.state || ''
  const state = status === 'succeeded' || status === 'success'
    ? 'success'
    : status === 'failed' || status === 'error'
      ? 'error'
      : status === 'queued' || status === 'running'
        ? 'running'
        : status
  return {
    id: job.job_id || job.id || '',
    backend: job.job_id ? 'core' : 'cli',
    root: target.root || job.root || '',
    rootKey: target.key || job.rootKey || '',
    path: target.root || job.root || '',
    name: target.name || job.project || job.name || '',
    project: job.project || target.name || '',
    trigger: job.trigger || '',
    state,
    status,
    phase: job.phase || '',
    message: job.message || '',
    current: Number(job.current) || 0,
    total: Number(job.total) || 0,
    startedAt: job.started_at ?? job.startedAt ?? null,
    finishedAt: job.finished_at ?? job.finishedAt ?? null,
    exitCode: job.exitCode ?? null,
    durationMs: job.duration_ms ?? job.durationMs ?? null,
    filesProcessed: job.files_processed ?? job.filesProcessed ?? null,
    filesUpdated: job.files_updated ?? job.filesUpdated ?? null,
    symbolsCount: job.symbols_count ?? job.symbolsCount ?? null,
    error: job.error || '',
    warnings: textList(job.warnings),
    errors: textList(job.errors),
    astUsagePendingFiles: textList(job.ast_usage_pending_files),
    output: job.output || job.log_tail || '',
    maintenance: normalizeCoreReceipt(job.maintenance, target),
  }
}

function finiteNumber(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

// 核心 POST /v1/refresh 的明确裁决（3.4.0 契约）。插件只按这些状态展示与关联任务，
// 不自行决定是否需要增量/全量、是否进入冷却或是否自动刷新。
const AUTO_REPAIR_STATUSES = new Set([
  'accepted', 'fresh', 'already_running', 'cooldown', 'disabled', 'manual_attention_required',
])
// 插件侧需要向核心申请策略刷新的项目呈现状态（其余状态已经就绪或正在运行）。
const AUTO_REPAIR_TRIGGER_STATES = new Set(['stale', 'empty', 'unknown', 'error'])

function normalizeCoreBytes(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return null
  return {
    dbBytes: finiteNumber(snapshot.dbBytes),
    walBytes: finiteNumber(snapshot.walBytes),
    totalBytes: finiteNumber(snapshot.totalBytes),
  }
}

/** Convert a 2.5.0 maintenance receipt to the shape displayed by the panel. */
export function normalizeCoreReceipt(receipt, target = {}) {
  if (!receipt || typeof receipt !== 'object') return null
  return {
    project: receipt.project || target.name || '',
    action: receipt.action || '',
    trigger: receipt.trigger || '',
    status: receipt.status || '',
    busy: Boolean(receipt.busy),
    logFrames: finiteNumber(receipt.logFrames),
    checkpointedFrames: finiteNumber(receipt.checkpointedFrames),
    durationMs: receipt.durationMs == null ? null : finiteNumber(receipt.durationMs),
    before: normalizeCoreBytes(receipt.before),
    after: normalizeCoreBytes(receipt.after),
    reclaimedBytes: finiteNumber(receipt.reclaimedBytes),
    finishedAt: receipt.finishedAt ?? null,
    message: receipt.message || '',
  }
}

/** `{state,last}` from a live 2.5.0 core, or null for an older core. */
export function normalizeCoreMaintenance(value, target = {}) {
  if (!value || typeof value !== 'object') return null
  return {
    state: value.state || 'idle',
    last: normalizeCoreReceipt(value.last, target),
  }
}

/** Prefer the core's real storage metrics and fall back to local file sizes on an older core. */
export function normalizeCoreStorage(value, fallback = {}) {
  if (!value || typeof value !== 'object') return { ...fallback, source: 'disk' }
  const dbBytes = finiteNumber(value.dbBytes, finiteNumber(fallback.dbBytes))
  const walBytes = finiteNumber(value.walBytes, finiteNumber(fallback.walBytes))
  const shmBytes = finiteNumber(value.shmBytes, finiteNumber(fallback.shmBytes))
  return {
    exists: Boolean(fallback.exists) || dbBytes > 0,
    source: 'core',
    dbBytes,
    walBytes,
    shmBytes,
    totalBytes: finiteNumber(value.totalBytes, dbBytes + walBytes + shmBytes),
    pageSize: finiteNumber(value.pageSize),
    pageCount: finiteNumber(value.pageCount),
    freelistPages: finiteNumber(value.freelistPages),
    freeBytesEstimate: finiteNumber(value.freeBytesEstimate),
  }
}

/** Map core freshness to the standalone panel's presentation states. */
export function corePresentationState(core, job) {
  const running = Boolean(core && core.indexing) || Boolean(job && job.state === 'running')
  if (running) return 'indexing'
  if (job && job.state === 'error') return 'error'
  const health = core && core.health && typeof core.health === 'object' ? core.health : {}
  const astEvidenceIncomplete = Boolean(core) && (core.ast_usage_complete === false
    || health.ast_usage_complete === false
    || core.detection === 'ast_usage_missing'
    || core.detection === 'ast_usage_incomplete'
    || health.detection === 'ast_usage_missing'
    || health.detection === 'ast_usage_incomplete')
  switch (core && core.state) {
    case 'fresh': return astEvidenceIncomplete ? 'stale' : 'ready'
    case 'stale': return 'stale'
    case 'empty': return 'empty'
    default: return 'unknown'
  }
}

/** Build the Node HTTP handler for the plugin's same-origin control endpoint. */
export function createControlHandler(center) {
  return async function dshJcodeindexControl(req, res) {
    try {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: '只支持 POST' })
        return
      }
      const remote = req.socket && req.socket.remoteAddress
      if (remote && !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)) {
        sendJson(res, 403, { ok: false, error: '只接受本机请求' })
        return
      }
      if (req.headers[CONTROL_HEADER] !== '1') {
        sendJson(res, 403, { ok: false, error: '缺少 dsh-jcodeindex 请求头' })
        return
      }
      const contentType = String(req.headers['content-type'] ?? '').toLowerCase()
      if (!contentType.startsWith('application/json')) {
        sendJson(res, 415, { ok: false, error: 'Content-Type 必须是 application/json' })
        return
      }
      const body = await readJsonBody(req)
      const result = await center.dispatch(body && typeof body === 'object' ? body : {})
      sendJson(res, 200, result)
    } catch (error) {
      const busy = isControlBusyError(error)
      sendJson(res, 200, {
        ok: false,
        error: messageOf(error),
        ...(error && typeof error.code === 'string' ? { code: error.code } : {}),
        ...(busy ? { busy: true } : {}),
      })
    }
  }
}

/**
 * Owns workspace mutations, runtime status, explicit native downloads and background reindex jobs.
 * Exported for unit tests with injectable paths/process probes.
 */
export function createControlCenter(ctx, rawConfig, logger, options = {}) {
  const env = options.env ?? process.env
  const cwd = options.cwd ?? process.cwd()
  const platform = options.platform ?? process.platform
  const arch = options.arch ?? process.arch
  const homeDir = options.homeDir ?? homedir()
  const dshHome = options.dshHome ?? resolveDshHome(env, cwd, homeDir)
  const runtimeOptions = { env, cwd, platform, arch, homeDir, dshHome, probe: options.probe, probeNative: options.probeNative }
  const runtimeManager = options.runtimeManager ?? createRuntimeManager({ env, cwd, platform, arch, dshHome, logger, fetchImpl: options.fetchImpl, probeNative: options.probeNative })
  const coreClient = options.coreClient ?? createCoreControlClient({ fetchImpl: options.fetchImpl, timeoutMs: options.controlTimeoutMs ?? 4000 })
  const controlReadyTimeoutMs = options.controlReadyTimeoutMs ?? 15000
  const spawnImpl = options.spawn ?? spawn
  const jobs = new Map()
  const auditJobs = new Map()
  const auditChildren = new Map()
  const ensureFlights = new Map()
  // 每个项目最近一次明确的策略刷新裁决；用于尊重核心的 cooldown / disabled /
  // manual_attention_required，避免面板轮询反复请求同一个已被核心拒绝的刷新。
  const autoRepairStates = new Map()
  const nowMs = typeof options.now === 'function' ? options.now : () => Date.now()
  let auditCounter = 0
  let initialHintCooldown = { cooldownTurns: 3, cooldownStep: 1, maxCooldownTurns: null }
  try {
    const initial = normalizeConfig(rawConfig)
    initialHintCooldown = {
      cooldownTurns: initial.hintCooldownTurns,
      cooldownStep: initial.hintAdaptiveCooldown ? initial.hintCooldownStep : 0,
      maxCooldownTurns: initial.hintMaxCooldownTurns > 0 ? initial.hintMaxCooldownTurns : null,
    }
  } catch {
    // 配置非法时保留默认冷却；apply 的 refreshServer 会记录真正的错误并停服。
  }
  const hintTracker = options.hintTracker ?? createHintTracker(initialHintCooldown)
  let initialMetricsEnabled = true
  try {
    initialMetricsEnabled = normalizeConfig(rawConfig).metricsEnabled !== false
  } catch {
    initialMetricsEnabled = true
  }
  const metrics = options.metrics ?? createMetricsStore({
    filePath: options.metricsPath ?? join(dshHome, 'jcodeindex', 'metrics.json'),
    enabled: initialMetricsEnabled,
    maxSessions: options.metricsMaxSessions,
    version: options.pluginVersion ?? PLUGIN_VERSION,
    now: options.now,
  })
  // 记录控制面已经“见过”的项目根目录。启动时由 apply 用初始解析结果播种，
  // 避免每次重启/重载插件都重新索引；之后只对配置里新出现的项目自动启动索引。
  const observedRoots = new Set()
  let jobCounter = 0
  let disposed = false

  const workspaceRegistry = () => {
    try {
      const registry = typeof ctx.get === 'function' ? ctx.get('workspaceRegistry') : undefined
      return registry && typeof registry.list === 'function' ? registry.list() : []
    } catch {
      return []
    }
  }

  async function writeConfig(mutator) {
    if (disposed) throw new Error('dsh-jcodeindex 已停用，无法修改配置。')
    const editor = typeof ctx.get === 'function' ? ctx.get('configEditor') : undefined
    const entry = ctx.fiber && ctx.fiber.entry
    if (!editor || typeof editor.edit !== 'function' || !entry) {
      throw new Error('DSH 配置服务不可用，无法写入插件配置。请确认插件管理器已启用后重试。')
    }
    let changed = false
    let result = null
    await editor.edit(entry, (current) => {
      const normalized = normalizeConfig(current)
      const next = mutator(normalized)
      result = next
      changed = JSON.stringify(next) !== JSON.stringify(normalized)
      return next
    })
    return { changed, result }
  }

  function membership(config, path) {
    if (typeof path !== 'string' || !path.trim()) return { tracked: false }
    const key = rootKey(resolve(cwd, path), platform)
    if (config.projects.length > 0) {
      const found = config.projects.find((project) => rootKey(resolve(cwd, project.root), platform) === key)
      if (found) return { tracked: true, kind: 'project', name: found.name, mode: 'multi' }
      return { tracked: false, mode: 'multi' }
    }
    if (config.projectRoot) {
      const root = resolve(cwd, config.projectRoot)
      if (rootKey(root, platform) === key) return { tracked: true, kind: 'single', name: basename(root) || 'default', mode: 'single' }
      return { tracked: false, mode: 'single' }
    }
    return { tracked: false, mode: 'none' }
  }

  async function listWorkspaces(config) {
    const tracked = explicitProjects(config, cwd, platform)
    const byKey = new Map(tracked.map((project) => [rootKey(project.root, platform), project]))
    const seen = new Set()
    const rows = []
    let registry = []
    try {
      registry = await Promise.resolve(workspaceRegistry())
    } catch {
      registry = []
    }
    if (Array.isArray(registry)) {
      for (const workspace of registry) {
        if (!workspace || typeof workspace.path !== 'string') continue
        const key = rootKey(workspace.path, platform)
        if (seen.has(key)) continue
        seen.add(key)
        const trackedItem = byKey.get(key)
        rows.push({
          id: workspace.id ?? workspace.workspaceId ?? workspace.path,
          title: workspace.title ?? workspace.name ?? basename(workspace.path),
          path: workspace.path,
          tracked: Boolean(trackedItem),
          name: trackedItem ? trackedItem.name : '',
          inRegistry: true,
        })
      }
    }
    for (const project of tracked) {
      const key = rootKey(project.root, platform)
      if (seen.has(key)) continue
      seen.add(key)
      rows.push({ id: key, title: project.name || basename(project.root), path: project.root, tracked: true, name: project.name, inRegistry: false })
    }
    return rows
  }

  function pushJob(config, plan, target) {
    const existing = [...jobs.values()].find((job) => job.state === 'running' && job.rootKey === target.key)
    if (existing) return existing
    const id = `job-${Date.now()}-${jobCounter += 1}`
    const job = { id, root: target.root, rootKey: target.key, path: target.root, name: target.name, state: 'running', output: '', startedAt: Date.now(), finishedAt: null, exitCode: null, error: '' }
    jobs.set(id, job)
    const command = plan.command
    const args = plan.runtimeKind === 'java'
      ? ['-jar', plan.jarPath, '--project-root', target.root, '--index']
      : ['--project-root', target.root, '--index']
    let child
    try {
      child = spawnImpl(command, args, { cwd: target.root, env: { ...process.env, ...resolveLaunchEnv(config) }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      job.state = 'error'
      job.error = messageOf(error)
      job.finishedAt = Date.now()
      return job
    }
    job.pid = child.pid
    const collect = (chunk) => {
      job.output = `${job.output}${chunk.toString('utf8')}`.slice(-16_000)
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.on('error', (error) => {
      job.state = 'error'
      job.error = messageOf(error)
      job.finishedAt = Date.now()
    })
    child.on('close', (code) => {
      job.exitCode = code
      job.finishedAt = Date.now()
      if (job.state === 'running') {
        job.state = code === 0 ? 'success' : 'error'
        if (code !== 0) job.error = `jindexer 退出码 ${code}${job.output ? `：${job.output.trim().split(/\r?\n/).slice(-3).join(' | ')}` : ''}`
      }
    })
    return job
  }

  function planTargets(plan) {
    if (plan.mode === 'multi') {
      return plan.projects.map((project) => ({ name: project.name, root: project.root, key: rootKey(project.root, platform) }))
    }
    return [{ name: plan.projectName, root: plan.root, key: rootKey(plan.root, platform) }]
  }

  /** 播种初始项目根目录；这些项目在当前生命周期内不会仅因启动/重载而被自动索引。 */
  function rememberPlan(plan) {
    for (const target of planTargets(plan)) observedRoots.add(target.key)
  }

  /**
   * The running JCodeIndex MCP process is the only scheduler in normal mode.
   * The legacy spawned CLI is used only when the bundled (old) core has no
   * reachable control plane; application errors never trigger another job.
   */
  async function requestCoreIndex(plan, target, overview) {
    const known = overview && Array.isArray(overview.projects)
      ? overview.projects.find((project) => rootKey(project.root, platform) === target.key)
      : null
    const project = plan.mode === 'multi' ? (known ? known.name : target.name) : undefined
    const reply = await coreClient.reindex(plan.dataDir, project ? { project } : {})
    return normalizeCoreJob(reply.job || reply, {
      ...target,
      name: known?.name || target.name,
    })
  }

  async function requestCoreMaintenance(plan, target, overview) {
    const known = overview && Array.isArray(overview.projects)
      ? overview.projects.find((project) => rootKey(project.root, platform) === target.key)
      : null
    const name = known?.name || (plan.mode === 'multi' ? target.name : '')
    const reply = await coreClient.maintenance(plan.dataDir, {
      action: 'checkpoint_truncate',
      ...(name ? { project: name } : {}),
    })
    return normalizeCoreReceipt(reply, { ...target, name: known?.name || target.name })
  }

  async function startIndexWithFallback(config, plan, target) {
    let overview
    let coreError
    try {
      overview = await waitForCoreOverview(coreClient, plan.dataDir, { timeoutMs: controlReadyTimeoutMs })
      const job = await requestCoreIndex(plan, target, overview)
      if (!job || !job.id) throw Object.assign(new Error('JCodeIndex 控制面未返回索引任务。'), { code: 'CONTROL_HTTP' })
      return { job: { ...job, backend: 'core' }, backend: 'core', degraded: false, warning: '' }
    } catch (error) {
      if (!isControlFallbackError(error)) throw error
      coreError = error
    }
    // Only an unavailable/incompatible control plane reaches here. Old jars
    // still work for explicit indexing via their documented CLI flag.
    if (logger) logger.warn(`${TAG} 控制面不可用，回退到旧版 CLI 调度：${messageOf(coreError)}`)
    const fallback = normalizeCoreJob(pushJob(normalizeConfig(config), plan, target), target)
    return { job: { ...fallback, backend: 'cli' }, backend: 'cli', degraded: true, warning: messageOf(coreError) }
  }

  /**
   * 自动路径（面板自愈、会话预热、空库初始化、新增工作区）的唯一刷新入口：
   * 只调用核心策略刷新 POST /v1/refresh，由核心决定增量/全量、single-flight、
   * 冷却与是否需要人工处理。插件不自行决定策略、不计时也不强制全量。
   *
   * 返回 { ...record, record, job, projectName, healthState }；核心返回无法识别
   * 的响应或接口不可用时抛出错误（由调用方转为可见错误，不回退强制重建）。
   */
  async function requestCoreRefresh(plan, target, overview, { stateBefore, requestedAt = nowMs() } = {}) {
    const key = target.key || rootKey(target.root, platform)
    const known = overview && Array.isArray(overview.projects)
      ? overview.projects.find((project) => rootKey(project.root, platform) === key)
      : null
    const name = known?.name || target.name
    if (typeof coreClient.refresh !== 'function') {
      throw Object.assign(new Error('当前 JCodeIndex 核心不支持 /v1/refresh 策略刷新接口（需要核心 3.4.0+）；未自动重建索引。'), { code: 'CONTROL_UNSUPPORTED' })
    }
    const reply = await coreClient.refresh(plan.dataDir, plan.mode === 'multi' ? { project: name } : {})
    const status = reply && typeof reply === 'object' && typeof reply.status === 'string' ? reply.status : ''
    if (!AUTO_REPAIR_STATUSES.has(status)) {
      throw Object.assign(new Error(`核心 /v1/refresh 返回了无法识别的响应${status ? `（status=${status}）` : ''}。`), { code: 'CONTROL_HTTP' })
    }
    // 只有核心明确接受/复用任务时才关联 job；fresh/cooldown/disabled/manual_attention_required 不改任务。
    const normalized = (status === 'accepted' || status === 'already_running') && reply.job && typeof reply.job === 'object'
      ? normalizeCoreJob(reply.job, { root: target.root, name, key })
      : null
    const hasJob = Boolean(normalized && normalized.id)
    // 冷却只认核心返回的 retry_after_ms；缺失时不缓存，由下一次自愈轮询再交给核心裁决。
    const retryAfter = status === 'cooldown' ? Number(reply.retry_after_ms) : NaN
    const retryAfterMs = Number.isFinite(retryAfter) && retryAfter >= 0 ? Math.floor(retryAfter) : null
    const answeredAt = nowMs()
    const record = {
      requestedAt,
      stateBefore: stateBefore ?? String(known?.state || ''),
      status,
      trigger: String(reply.trigger || ''),
      decision: String(reply.decision || ''),
      mode: String(reply.mode || ''),
      changedFiles: reply.changed_files == null ? null : finiteNumber(reply.changed_files, null),
      retryAfterMs,
      retryAt: status === 'cooldown' && retryAfterMs !== null ? answeredAt + retryAfterMs : null,
      jobId: hasJob ? String(normalized.id) : (reply.job_id == null ? '' : String(reply.job_id)),
      message: String(reply.message || ''),
    }
    return { ...record, record, job: hasJob ? normalized : null, projectName: name, healthState: String(reply.state || '') }
  }

  /** 把核心策略刷新结果规范地写回一个原始 overview 项目对象（不改无法识别的裁决）。 */
  function applyRefreshToProject(project, result) {
    if (!project || typeof project !== 'object' || !result) return
    project.autoRepair = { ...result.record }
    if (result.job) project.job = result.job
    if (result.job && result.job.state === 'running') {
      project.state = 'indexing'
      project.error = ''
    }
  }

  /** 目标是否属于当前配置的项目根目录；不属于返回 null。 */
  function trackedTargetFor(rootPath) {
    try {
      const root = resolve(cwd, rootPath)
      const key = rootKey(root, platform)
      const config = normalizeConfig(rawConfig)
      const plan = resolveLaunchPlan(config, runtimeOptions)
      return planTargets(plan).find((target) => target.key === key) || null
    } catch {
      return null
    }
  }

  /**
   * 主动能力用：确保一个已跟踪的 Java 工作区索引就绪。fresh 立即返回 ready；
   * 已有进行中的任务返回 indexing；空/stale/error 时向主核心申请重建。
   * 同一根目录并发调用共享同一个 Promise（单飞）。
   */
  async function ensureIndexed(rootPath) {
    if (disposed) throw new Error('dsh-jcodeindex 已停用。')
    let config
    let plan
    try {
      config = normalizeConfig(rawConfig)
      plan = resolveLaunchPlan(config, runtimeOptions)
    } catch (error) {
      return { status: 'error', error: messageOf(error) }
    }
    const root = resolve(cwd, rootPath)
    const key = rootKey(root, platform)
    const target = planTargets(plan).find((item) => item.key === key)
    if (!target) return { status: 'untracked' }
    if (ensureFlights.has(key)) return ensureFlights.get(key)
    const flight = (async () => {
      let overview
      try {
        overview = await waitForCoreOverview(coreClient, plan.dataDir, { timeoutMs: controlReadyTimeoutMs })
      } catch (error) {
        if (isControlOverloadedError(error)) {
          // 控制面进程活着但只读查询过载（索引写入期间 SQLite 争用）：不是下线，也不是需要重建。
          return { status: 'overloaded', error: messageOf(error), retryAfterMs: Number.isFinite(error.retryAfterMs) ? error.retryAfterMs : undefined }
        }
        return { status: 'error', error: `JCodeIndex 控制面不可用：${messageOf(error)}` }
      }
      const project = Array.isArray(overview.projects)
        ? overview.projects.find((item) => rootKey(resolve(cwd, item.root), platform) === key)
        : null
      if (!project) return { status: 'error', error: `JCodeIndex 控制面未找到项目 "${target.name}"` }
      const rawJob = project.job || latestJobFor(key)
      const job = rawJob ? normalizeCoreJob(rawJob, target) : null
      const indexing = project.indexing === true || project.state === 'indexing' || job?.state === 'running'
      if (indexing) return { status: 'indexing', project, job }
      // 核心的降级总览（degraded=true）表示本次读库超时/遇到了写入争用，只返回了内存快照：
      // 这属于暂时过载，等待恢复即可，不能当 stale 去申请 /v1/refresh 或快速失败。
      if (project.degraded === true) return { status: 'overloaded', project, job }
      const state = project.state || ''
      if (state === 'fresh' || state === 'ready') return { status: 'ready', project, job }
      try {
        // 会话预热也只是向核心申请策略刷新（/v1/refresh），由核心决定增量/全量、冷却与是否自动刷新。
        const refreshed = await requestCoreRefresh(plan, target, overview, { stateBefore: state })
        project.autoRepair = { ...refreshed.record }
        if (refreshed.job) {
          project.job = refreshed.job
          if (refreshed.job.state === 'error') {
            return { status: 'error', project, job: refreshed.job, error: refreshed.job.error || '无法启动索引任务', autoRepair: project.autoRepair }
          }
          if (refreshed.status === 'accepted' || refreshed.status === 'already_running') {
            // 任务已瞬间完成（竞态）：重新读取核心状态，避免把已就绪项目说成索引中。
            if (refreshed.job.state === 'success') {
              try {
                const latest = await coreClient.overview(plan.dataDir)
                const latestProject = Array.isArray(latest.projects) ? latest.projects.find((item) => rootKey(resolve(cwd, item.root), platform) === key) : null
                if (latestProject) return { status: 'ready', project: latestProject, job: refreshed.job, autoRepair: project.autoRepair }
              } catch { /* 保持下面的 indexing 判断 */ }
            }
            project.state = 'indexing'
            project.error = ''
            return { status: 'indexing', project, job: refreshed.job, autoRepair: project.autoRepair }
          }
        }
        if (refreshed.status === 'accepted') {
          // 核心明确接受但未带回任务：无法关联，报错而不自行重试或重建。
          return { status: 'error', project, error: '核心 /v1/refresh 接受了刷新但未返回任务。', autoRepair: project.autoRepair }
        }
        if (refreshed.status === 'already_running') {
          // 索引器忙碌（文件监听等）时核心不带 job：仍按运行中处理，由 waitForIndex 轮询，不自行计时或再次提交。
          return { status: 'indexing', project, job, autoRepair: project.autoRepair }
        }
        if (refreshed.status === 'fresh') {
          let latestProject = null
          try {
            const latest = await coreClient.overview(plan.dataDir)
            latestProject = Array.isArray(latest.projects) ? latest.projects.find((item) => rootKey(resolve(cwd, item.root), platform) === key) : null
          } catch { latestProject = null }
          return { status: 'ready', project: latestProject || { ...project, state: refreshed.healthState || 'fresh', indexing: false }, job, autoRepair: project.autoRepair }
        }
        // cooldown / disabled / manual_attention_required：核心的明确裁决，不排队、不自建计时器、不改变 project.state。
        return {
          status: refreshed.status, project, job, autoRepair: project.autoRepair,
          retryAfterMs: refreshed.retryAfterMs, retryAt: refreshed.retryAt, decision: refreshed.decision, message: refreshed.message,
        }
      } catch (error) {
        const message = messageOf(error)
        project.autoRepair = { requestedAt: nowMs(), stateBefore: state, error: message }
        return { status: 'error', error: message, project, autoRepair: project.autoRepair }
      }
    })().finally(() => ensureFlights.delete(key))
    ensureFlights.set(key, flight)
    return flight
  }

  /** 等待某个项目离开 indexing 状态；供自动预热完成后注入“已就绪/失败”提示。 */
  async function waitForIndex(rootPath, waitOptions = {}) {
    const timeoutMs = Number.isFinite(waitOptions.timeoutMs) ? Math.max(0, waitOptions.timeoutMs) : 600_000
    const intervalMs = Number.isFinite(waitOptions.intervalMs) ? Math.max(5, waitOptions.intervalMs) : 1500
    let config
    let plan
    try {
      config = normalizeConfig(rawConfig)
      plan = resolveLaunchPlan(config, runtimeOptions)
    } catch (error) {
      return { status: 'error', error: messageOf(error) }
    }
    const root = resolve(cwd, rootPath)
    const key = rootKey(root, platform)
    const deadline = Date.now() + timeoutMs
    const signal = waitOptions.signal
    while (true) {
      if (disposed) return { status: 'error', error: 'dsh-jcodeindex 已停用。' }
      if (signal && signal.aborted) return { status: 'error', error: '等待索引已中止。' }
      let overview = null
      try {
        overview = await coreClient.overview(plan.dataDir)
      } catch {
        overview = null
      }
      const project = overview && Array.isArray(overview.projects)
        ? overview.projects.find((item) => rootKey(resolve(cwd, item.root), platform) === key)
        : null
      if (project) {
        const rawJob = project.job || latestJobFor(key)
        const job = rawJob ? normalizeCoreJob(rawJob, { root, name: project.name || basename(root), key }) : null
        const state = project.state || ''
        const indexing = project.indexing === true || state === 'indexing' || job?.state === 'running'
        if (!indexing) {
          if (state === 'fresh' || state === 'ready') return { status: 'ready', project, job }
          if (state === 'error' || job?.state === 'error') {
            return { status: 'error', error: job?.error || project.error || '索引重建失败' }
          }
        }
      }
      if (Date.now() >= deadline) return { status: 'timeout', error: '等待索引就绪超时' }
      await new Promise((resolveWait) => {
        let timer = null
        const done = () => {
          if (timer) clearTimeout(timer)
          if (signal && typeof signal.removeEventListener === 'function') signal.removeEventListener('abort', done)
          resolveWait()
        }
        timer = setTimeout(done, intervalMs)
        if (signal && typeof signal.addEventListener === 'function') signal.addEventListener('abort', done, { once: true })
      })
    }
  }

  function publicAudit(job) {
    return {
      id: job.id,
      kind: job.kind,
      kindLabel: job.kindLabel,
      name: job.name,
      root: job.root,
      rootKey: job.rootKey,
      reportsDir: job.reportsDir,
      state: job.state,
      stage: job.stage,
      format: job.format,
      completed: job.completed,
      total: job.total,
      percent: job.total > 0 ? Math.min(100, Math.round((job.completed / job.total) * 100)) : 0,
      findingsTotal: job.findingsTotal ?? 0,
      indexState: job.indexState ?? null,
      stale: job.stale === true,
      needsIndex: job.needsIndex === true,
      hint: job.hint || '',
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
      exitCode: job.exitCode,
      error: job.error,
      output: job.output.slice(-2000),
      reports: job.reports.map((report) => ({ ...report })),
      pid: job.pid ?? null,
    }
  }

  function auditList() {
    return [...auditJobs.values()]
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, 20)
      .map(publicAudit)
  }

  function auditTarget(config, plan, rawPath) {
    const targets = planTargets(plan)
    if (rawPath) {
      const key = rootKey(resolve(cwd, rawPath), platform)
      const found = targets.find((target) => target.key === key)
      if (!found) throw new Error('该目录尚未加入 JCodeIndex，请先在工作区菜单或设置页中启用索引。')
      return found
    }
    if (targets.length === 1) return targets[0]
    if (config.projectRoot && targets.length === 1) return targets[0]
    throw new Error('多项目模式请为审计指定项目目录 path。')
  }

  /** 解析 core audit 的 stdout 回执（stdout 最后一行紧凑 JSON；可能前面还有日志行）。 */
  function parseAuditReceipt(stdout) {
    const lines = String(stdout ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    for (let index = lines.length - 1; index >= Math.max(0, lines.length - 5); index -= 1) {
      if (!lines[index].startsWith('{')) continue
      try {
        const parsed = JSON.parse(lines[index])
        if (parsed && typeof parsed === 'object' && 'ok' in parsed) return parsed
      } catch {
        // 不是回执行，继续向前找
      }
    }
    return null
  }

  function describeAuditExit(code, outcome, receipt) {
    const stderrTail = String(outcome?.stderr ?? '').trim().split(/\r?\n/).map((line) => line.replace(/^\[audit\]\s*/, '').trim()).filter(Boolean).slice(-3).join(' | ')
    const receiptMessage = receipt && typeof receipt.message === 'string' ? receipt.message.trim() : ''
    const detail = [receiptMessage, stderrTail].filter(Boolean).join(' | ') || String(outcome?.stdout ?? '').trim().split(/\r?\n/).filter(Boolean).slice(-2).join(' | ')
    const label = code === 2
      ? '审计参数或配置错误（退出码 2）'
      : code === 3
        ? '索引不可用（退出码 3）'
        : code === 1
          ? '审计运行失败（退出码 1）'
          : `core audit 退出码 ${code}`
    return detail ? `${label}：${detail}` : label
  }

  function spawnAudit(command, args, cwdPath, childEnv, job) {
    return new Promise((resolveExit, reject) => {
      let child
      try {
        child = spawnImpl(command, args, { cwd: cwdPath, env: childEnv, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
      } catch (error) {
        reject(error)
        return
      }
      job.pid = child.pid ?? null
      let children = auditChildren.get(job.id)
      if (!children) {
        children = new Set()
        auditChildren.set(job.id, children)
      }
      children.add(child)
      const collect = (chunk) => {
        job.output = `${job.output}${chunk.toString('utf8')}`.slice(-16_000)
      }
      let stdout = ''
      let stderr = ''
      if (child.stdout && typeof child.stdout.on === 'function') {
        child.stdout.on('data', (chunk) => {
          stdout += chunk.toString('utf8')
          collect(chunk)
        })
      }
      if (child.stderr && typeof child.stderr.on === 'function') {
        child.stderr.on('data', (chunk) => {
          stderr += chunk.toString('utf8')
          collect(chunk)
        })
      }
      let settled = false
      const timeoutMs = Number.isFinite(options.auditTimeoutMs) ? Math.max(100, options.auditTimeoutMs) : 600_000
      const timer = setTimeout(() => {
        if (settled) return
        try { child.kill?.() } catch { /* 进程可能已退出 */ }
        if (!settled) {
          settled = true
          clearTimeout(timer)
          children.delete(child)
          reject(new Error(`审计超时（${Math.round(timeoutMs / 1000)} 秒）`))
        }
      }, timeoutMs)
      if (typeof timer.unref === 'function') timer.unref()
      const finish = () => {
        if (settled) return false
        settled = true
        clearTimeout(timer)
        children.delete(child)
        return true
      }
      child.on('error', (error) => {
        if (finish()) reject(error)
      })
      child.on('close', (code, signal) => {
        if (finish()) resolveExit({ code: code == null ? -1 : code, signal: signal ?? null, stdout, stderr })
      })
    })
  }

  async function runAuditJob(config, plan, target, job) {
    const dir = job.reportsDir
    try {
      mkdirSync(dir, { recursive: true })
      try {
        ensureReportsIgnored(target.root, dir)
      } catch (error) {
        if (logger) logger.warn?.(`${TAG} 无法把报告目录写入 .gitignore：${messageOf(error)}`)
      }
      const dataDir = join(target.root, '.jindexer')
      // 3.1.0 CLI：一次调用 --format both 同时写同前缀的 JSON（先）与 MD（后）；stdout 最后一行是 JSON 回执。
      const format = normalizeAuditFormat('both')
      job.total = 1
      if (disposed) throw new Error('dsh-jcodeindex 已停用，审计已取消。')
      job.format = format
      job.stage = `正在运行 ${job.kindLabel}（Markdown + JSON）`
      const args = plan.runtimeKind === 'java'
        ? auditCliArgs({ jarPath: plan.jarPath || BUNDLED_JAR, kind: job.kind, format, projectRoot: target.root, dataDir, outDir: dir })
        : ['audit', job.kind, '--project-root', target.root, '--data-dir', dataDir, '--format', format, '--out', dir]
      const outcome = await spawnAudit(plan.command, args, target.root, { ...process.env, ...resolveLaunchEnv(config) }, job)
      job.exitCode = outcome.code
      const receipt = parseAuditReceipt(outcome.stdout)
      if (receipt && Number.isFinite(receipt.findings_total)) job.findingsTotal = receipt.findings_total
      if (outcome.code !== 0) {
        if (outcome.code === 3) {
          job.needsIndex = true
          job.hint = '请先构建索引：点击“重建索引”或调用 jcode_index（mode:"reindex"），待索引就绪后再运行审计。'
        } else if (outcome.code === 2) {
          job.hint = '请检查审计类型、项目路径或插件配置（JCodeIndex 配置文件无效也会返回退出码 2）。'
        }
        throw new Error(describeAuditExit(outcome.code, outcome, receipt))
      }
      job.completed = 1
      const generatedNames = receipt && Array.isArray(receipt.files)
        ? receipt.files.map((file) => basename(String(file))).filter((name) => /\.(?:md|json)$/i.test(name))
        : []
      const allReports = listReports(dir)
      const generated = generatedNames.length > 0
        ? generatedNames.map((name) => allReports.find((report) => report.name === name)).filter(Boolean)
        : allReports.slice(0, 2)
      job.reports = generated
      // 读生成出的 JSON 报告元数据（而非靠猜测）：index.state=stale 时报告仍然生成，但必须提示结果基于旧索引。
      const jsonMeta = generated.find((report) => report.format === 'json')
      if (jsonMeta) {
        try {
          const parsed = JSON.parse(readReportText(dir, jsonMeta.name))
          const indexState = parsed && parsed.metadata && parsed.metadata.index ? parsed.metadata.index.state : null
          job.indexState = typeof indexState === 'string' ? indexState : null
          job.stale = job.indexState === 'stale'
          if (parsed && parsed.summary && Number.isFinite(parsed.summary.findings_total)) job.findingsTotal = parsed.summary.findings_total
        } catch {
          // 报告元数据解析失败不影响审计成功（文件已由 CLI 写出）。
        }
    }
    job.state = 'success'
    job.exitCode = 0
    job.stage = job.stale ? '完成（索引非最新，结果可能过期）' : '完成'
    try {
      metrics.recordAuditGenerated(Array.isArray(job.reports) ? job.reports.length : 0)
    } catch {
      // 度量失败不能影响审计本身。
    }
  } catch (error) {
    job.state = 'error'
    job.error = messageOf(error)
    job.stage = '失败'
    if (!disposed) {
      try { metrics.recordAuditFailed() } catch { /* ignore */ }
    }
  } finally {
      job.finishedAt = Date.now()
      auditChildren.delete(job.id)
    }
  }

  function startAudit(request) {
    if (disposed) throw new Error('dsh-jcodeindex 已停用，无法启动审计。')
    const config = normalizeConfig(rawConfig)
    const kind = normalizeAuditKind(request.kind ?? 'all')
    const plan = resolveLaunchPlan(config, runtimeOptions)
    const target = auditTarget(config, plan, text(request.path))
    const existing = [...auditJobs.values()].find((job) => job.state === 'running' && job.rootKey === target.key)
    if (existing) throw new Error(`项目 "${existing.name}" 已有审计任务正在运行（${existing.id}）。`)
    while (auditJobs.size >= 30) {
      const oldest = [...auditJobs.values()].filter((job) => job.state !== 'running').sort((a, b) => a.startedAt - b.startedAt)[0]
      if (!oldest) break
      auditJobs.delete(oldest.id)
    }
    const id = `audit-${Date.now()}-${auditCounter += 1}`
    const reportsDir = resolveReportsDir(target.root, config.reportsDir)
    const job = {
      id, kind, kindLabel: AUDIT_KIND_LABELS[kind], name: target.name, root: target.root, rootKey: target.key, reportsDir,
      state: 'running', stage: '准备审计', format: 'both', completed: 0, total: 1, startedAt: Date.now(), finishedAt: null,
      exitCode: null, error: '', output: '', reports: [], pid: null,
      findingsTotal: 0, indexState: null, stale: false, needsIndex: false, hint: '',
    }
    auditJobs.set(id, job)
    void runAuditJob(config, plan, target, job).catch(() => {})
    return { ok: true, accepted: true, audit: publicAudit(job) }
  }

  function readReport(request) {
    const name = safeReportName(text(request.name))
    const config = normalizeConfig(rawConfig)
    const plan = resolveLaunchPlan(config, runtimeOptions)
    let target = null
    const rawPath = text(request.path)
    if (rawPath) {
      const key = rootKey(resolve(cwd, rawPath), platform)
      target = planTargets(plan).find((item) => item.key === key) || null
      if (!target) throw new Error('该目录尚未加入 JCodeIndex，请先在工作区菜单或设置页中启用索引。')
    } else {
      target = auditTarget(config, plan, '')
    }
    const dir = resolveReportsDir(target.root, config.reportsDir)
    let size
    try {
      const stat = statSync(join(dir, name))
      if (!stat.isFile()) throw new Error('not a file')
    size = stat.size
  } catch {
    throw new Error(`报告不存在：${name}`)
  }
  if (size > 2_000_000) throw new Error('报告文件过大，无法在面板内打开（> 2 MB）。')
  const content = readReportText(dir, name)
  try {
    metrics.recordReportOpened()
  } catch {
    // 度量失败不能影响报告打开。
  }
  return {
      ok: true,
      name,
      format: name.toLowerCase().endsWith('.json') ? 'json' : 'md',
      size,
      content,
      reports: listReports(dir),
    }
  }

  /**
   * Reconcile newly configured roots through the core policy endpoint only.
   * Each new root is asked once (POST /v1/refresh); the core decides mode,
   * single-flight, cooldown and whether auto refresh is enabled. The plugin
   * never forces a full rebuild or spawns a legacy CLI indexer for automation.
   * Fresh / already_running(no job) / cooldown / disabled / manual_attention_required
   * are recorded as explicit decisions (not failures); transport errors or
   * unsupported/unknown responses are failures and allow a later retry.
   */
  async function reconcileProjects(config, plan) {
    const targets = planTargets(plan)
    const current = new Set(targets.map((target) => target.key))
    for (const key of [...observedRoots]) {
      if (!current.has(key)) observedRoots.delete(key)
    }
    const started = []
    const failed = []
    const decisions = []
    for (const target of targets) {
      if (observedRoots.has(target.key)) continue
      observedRoots.add(target.key)
      try {
        const overview = await waitForCoreOverview(coreClient, plan.dataDir, { timeoutMs: controlReadyTimeoutMs })
        const result = await requestCoreRefresh(plan, target, overview, { stateBefore: '' })
        const { job } = result
        if (job && job.state === 'error') {
          observedRoots.delete(target.key)
          failed.push({ root: target.root, error: job.error || '核心未能启动索引任务' })
          continue
        }
        if (job) {
          started.push(job)
          continue
        }
        if (result.status === 'accepted') {
          observedRoots.delete(target.key)
          failed.push({ root: target.root, error: '核心 /v1/refresh 接受了刷新但未返回任务。' })
          continue
        }
        decisions.push({ root: target.root, name: target.name, status: result.status, decision: result.decision, message: result.message, retryAfterMs: result.retryAfterMs })
      } catch (error) {
        observedRoots.delete(target.key)
        failed.push({ root: target.root, error: messageOf(error) })
      }
    }
    return { started, failed, decisions }
  }

  /**
   * Initial empty stores are handed to the core's policy endpoint (/v1/refresh),
   * never to a second process or a plugin-decided forced rebuild. Non-empty
   * stores are never rebuilt merely because the plugin restarted; only projects
   * the core still reports as empty with no active job are asked, and the core
   * decides whether to queue or answer fresh/already_running/cooldown/disabled/
   * manual_attention_required.
   */
  async function initializeEmptyProjects(config, plan) {
    let overview
    try {
      overview = await waitForCoreOverview(coreClient, plan.dataDir, { timeoutMs: controlReadyTimeoutMs })
    } catch (error) {
      if (!disposed && logger) logger.warn(`${TAG} 启动初始化跳过：${messageOf(error)}`)
      return { started: [], failed: [], decisions: [] }
    }
    const started = []
    const failed = []
    const decisions = []
    for (const target of planTargets(plan)) {
      const coreProject = overview.projects?.find((project) => rootKey(project.root, platform) === target.key)
      if (!coreProject || coreProject.indexing === true || coreProject.state !== 'empty') continue
      try {
        const result = await requestCoreRefresh(plan, target, overview, { stateBefore: 'empty' })
        const decision = { root: target.root, name: target.name, status: result.status, decision: result.decision, message: result.message, retryAfterMs: result.retryAfterMs }
        if (result.job) {
          if (result.job.state === 'error') throw new Error(result.job.error || '核心未能启动索引任务')
          started.push(result.job)
        } else if (result.status === 'accepted') {
          failed.push({ root: target.root, error: '核心 /v1/refresh 接受了刷新但未返回任务。' })
        } else {
          // fresh / already_running(无任务) / cooldown / disabled / manual_attention_required：
          // 核心的明确裁决，不排队、不计时重试；由面板自愈轮询按核心策略继续。
          decisions.push(decision)
        }
      } catch (error) {
        failed.push({ root: target.root, error: messageOf(error) })
      }
    }
    return { started, failed, decisions }
  }

  function latestJobFor(key) {
    let latest = null
    for (const job of jobs.values()) {
      if (job.rootKey !== key) continue
      if (!latest || job.startedAt >= latest.startedAt) latest = job
    }
    return latest
  }

  function overviewTargets(config, plan) {
    if (plan) return planTargets(plan)
    try {
      const source = resolveProjectSource(config, env, dshHome)
      if (source.mode === 'multi') {
        return source.projects.map((project) => {
          const root = resolve(cwd, project.root)
          return { name: project.name, root, key: rootKey(root, platform) }
        })
      }
      const root = resolve(cwd, source.projectRoot)
      return [{ name: basename(root) || 'default', root, key: rootKey(root, platform) }]
    } catch {
      return explicitProjects(config, cwd, platform).map((project) => ({
        name: project.name, root: project.root, key: rootKey(project.root, platform),
      }))
    }
  }

  async function unavailableProject(target, indexDir, failure, storage) {
    const fallback = latestJobFor(target.key)
    const job = fallback ? { ...normalizeCoreJob(fallback, target), backend: 'cli', output: fallback.output.slice(-6000) } : null
    const local = await readIndexStats(indexDir)
    // Without a live control plane an on-disk database cannot prove freshness.
    // Only a legacy CLI job that this process actually started can drive the
    // transient states; otherwise the project is explicitly unavailable.
    const state = job?.state === 'running'
      ? 'indexing'
      : job?.state === 'error'
        ? 'error'
        : storage.exists ? 'unavailable' : 'unindexed'
    return {
      name: target.name,
      root: target.root,
      indexDir,
      state,
      stats: local,
      storage,
      job,
      error: job?.error || '',
      serviceError: failure,
      freshness: null,
    }
  }

  /**
   * Overview for the standalone Code Index panel. The live JCodeIndex control
   * plane is authoritative for freshness, job phases and progress. When it is
   * unavailable we return an explicit degraded view (never stale "fresh" data
   * from a second process) and keep only on-disk storage sizes for context.
   */
  async function buildOverview() {
    const config = normalizeConfig(rawConfig)
    const runtimes = inspectRuntimes(config, runtimeOptions)
    let plan = null
    let error = ''
    try {
      plan = resolveLaunchPlan(config, runtimeOptions)
    } catch (failure) {
      error = messageOf(failure)
    }
    let overview = null
    let serviceError = ''
    let serviceCode = ''
    if (plan) {
      try {
        overview = await coreClient.overview(plan.dataDir)
      } catch (failure) {
        serviceError = messageOf(failure)
        serviceCode = failure?.code || 'CONTROL_ERROR'
      }
    } else {
      serviceError = error || '尚未配置要索引的工作区。'
    }

    if (!overview || !Array.isArray(overview.projects)) {
      const targets = overviewTargets(config, plan)
      const projects = []
      for (const target of targets) {
        const indexDir = join(target.root, '.jindexer')
        const project = await unavailableProject(target, indexDir, serviceError, inspectIndexStorage(indexDir))
        project.reports = listReports(resolveReportsDir(target.root, config.reportsDir))
        projects.push(project)
      }
      return {
        ok: true,
        version: JCODEINDEX_VERSION,
        generatedAt: Date.now(),
        runtimeMode: config.runtimeMode,
        runtime: runtimes,
        runtimeReady: Boolean(plan),
        error,
        service: { available: false, error: serviceError, legacyFallback: Boolean(plan) && isControlFallbackError({ code: serviceCode }) },
        download: runtimeManager.snapshot(),
        projects,
        workspaces: await listWorkspaces(config),
        audits: auditList(),
        hintMetrics: hintTracker.snapshot(),
        metrics: metrics.snapshot(),
      }
    }

    const projects = []
    for (const coreProject of overview.projects) {
      const root = resolve(cwd, coreProject.root)
      const key = rootKey(root, platform)
      const target = { name: coreProject.name || basename(root), root, key }
      const indexDir = join(root, '.jindexer')
      const storage = normalizeCoreStorage(coreProject.storage, inspectIndexStorage(indexDir))
      const local = await readIndexStats(indexDir)
      const rawJob = coreProject.job || latestJobFor(key)
      const job = rawJob ? normalizeCoreJob(rawJob, target) : null
      const state = corePresentationState(coreProject, job)
      const maintenance = normalizeCoreMaintenance(coreProject.maintenance, target)
      const coreStats = coreProject.stats && typeof coreProject.stats === 'object' ? coreProject.stats : coreProject
      const rawLastIndexed = coreProject.last_indexed_at ?? local.lastIndexedAt
      const lastIndexedAt = Number.isFinite(Number(rawLastIndexed)) && Number(rawLastIndexed) > 0 ? Number(rawLastIndexed) : null
      const health = coreProject.health && typeof coreProject.health === 'object' ? coreProject.health : {}
      const astField = (name) => coreProject[name] ?? health[name] ?? null
      const astUsageComplete = astField('ast_usage_complete')
      const astPendingFiles = astField('ast_usage_pending_files')
      const astPendingSample = astField('ast_usage_pending_sample')
      const optionalCount = (value) => value == null || value === '' || !Number.isFinite(Number(value)) ? null : Math.max(0, Math.floor(Number(value)))
      const commitLine = astField('index_commit_line')
      const stats = {
        available: typeof coreProject.symbols === 'number' || Boolean(coreProject.stats && coreProject.stats.available) || local.available,
        symbols: Number(coreStats.symbols ?? coreProject.symbols ?? 0),
        files: Number(coreStats.files ?? coreProject.files ?? 0),
        chunks: Number(coreStats.chunks ?? coreProject.chunks ?? 0),
        references: Number(local.references ?? 0),
        lastIndexedAt,
        reason: coreProject.state === 'unknown' ? (health.message || coreProject.message || '') : '',
      }
      projects.push({
        name: coreProject.name || target.name,
        root,
        indexDir,
        reports: listReports(resolveReportsDir(root, config.reportsDir)),
        state,
        stats,
        storage,
        maintenance,
        job,
        error: coreProject.error || job?.error || '',
        freshness: {
          state: coreProject.state || 'unknown',
          reason: health.message || coreProject.reason || coreProject.message || coreProject.notice || '',
          lastIndexedCommit: coreProject.last_indexed_commit || '',
          headCommit: coreProject.head_commit || '',
          changedFiles: coreProject.changed_files == null ? null : finiteNumber(coreProject.changed_files),
          changedPathsSample: Array.isArray(coreProject.changed_paths_sample) ? coreProject.changed_paths_sample : [],
          detection: coreProject.detection || health.detection || '',
          indexFormatVersion: coreProject.index_format_version == null ? null : Number(coreProject.index_format_version),
          astUsageVersion: astField('ast_usage_version'),
          astUsageExpectedVersion: astField('ast_usage_expected_version'),
          astUsageComplete: typeof astUsageComplete === 'boolean' ? astUsageComplete : null,
          astUsagePendingFiles: astPendingFiles == null ? null : finiteNumber(astPendingFiles),
          astUsagePendingSample: Array.isArray(astPendingSample) ? astPendingSample : [],
          scopeFingerprint: coreProject.scope_fingerprint ?? null,
          currentScopeFingerprint: coreProject.current_scope_fingerprint ?? null,
          // 2.7.0：索引时的脏文件摘要 vs 当前工作区摘要（核心给出，插件只做展示归一化）。
          indexWorktreeDigest: astField('index_worktree_digest'),
          currentWorktreeDigest: astField('current_worktree_digest'),
          indexedWorktreeDirtyFiles: optionalCount(astField('indexed_worktree_dirty_files')),
          currentWorktreeDirtyFiles: optionalCount(astField('current_worktree_dirty_files')),
          commitLine: typeof commitLine === 'string' ? commitLine.trim() : '',
        },
      })
    }
    // 策略刷新（1.4.0）：面板轮询发现索引不是 fresh 且没有进行中的任务时，只向核心
    // 申请策略刷新 POST /v1/refresh。增量/全量选择、single-flight、冷却与重试节奏全
    // 部由核心决定，插件不再直接调用强制全量的 /v1/reindex，也不自行计时或限次。
    // 仍可用 options.autoRepair === false 关闭（测试/只读部署）。
    if (options.autoRepair !== false && typeof coreClient.refresh === 'function') {
      for (const project of projects) {
        const state = String(project.state || '')
        const key = project.root
        if (!AUTO_REPAIR_TRIGGER_STATES.has(state)) {
          // 项目已就绪/运行中：忘掉旧裁决，下次再过期时重新交给核心判断。
          autoRepairStates.delete(key)
          continue
        }
        if (project.job && project.job.state === 'running') continue
        const stateBefore = state
        const previous = autoRepairStates.get(key)
        const requestedAt = nowMs()
        if (previous && previous.stateBefore === stateBefore) {
          // 核心已明确裁决：冷却中只在核心给出的 retry_after_ms 到期后再问一次；
          // 自动刷新关闭或需人工处理时不再重复请求（项目状态变化后会重新交给核心）。
          if (previous.status === 'cooldown' && previous.retryAt !== null && requestedAt < previous.retryAt) {
            project.autoRepair = { ...previous }
            continue
          }
          if (previous.status === 'disabled' || previous.status === 'manual_attention_required') {
            project.autoRepair = { ...previous }
            continue
          }
        }
        try {
          const result = await requestCoreRefresh(plan, { root: project.root, name: project.name, key: rootKey(project.root, platform) }, overview, { stateBefore, requestedAt })
          const record = result.record
          autoRepairStates.set(key, record)
          applyRefreshToProject(project, result)
        } catch (error) {
          // 传输/协议错误不改变项目状态与任务，也不被当成核心的冷却或关闭裁决。
          autoRepairStates.delete(key)
          project.autoRepair = { requestedAt, stateBefore, error: messageOf(error) }
        }
      }
    }
    return {
      ok: true,
      version: overview.version || JCODEINDEX_VERSION,
      generatedAt: Date.now(),
      runtimeMode: config.runtimeMode,
      runtime: runtimes,
      runtimeReady: true,
      error: '',
      service: { available: true, version: overview.version || '', defaultProject: overview.default_project || '', mode: overview.mode || plan.mode },
      download: runtimeManager.snapshot(),
      projects,
      workspaces: await listWorkspaces(config),
    audits: auditList(),
    hintMetrics: hintTracker.snapshot(),
    metrics: metrics.snapshot(),
  }
}

  async function dispatch(request) {
    const action = typeof request.action === 'string' ? request.action : ''
    if (action === 'status') {
      const overview = await buildOverview()
      return {
        ok: true,
        version: overview.version,
        runtime: overview.runtime,
        download: overview.download,
        workspaces: overview.workspaces,
        jobs: overview.projects.map((project) => project.job).filter(Boolean).slice(-20),
        runtimeMode: overview.runtimeMode,
        service: overview.service,
    audits: overview.audits,
    hintMetrics: overview.hintMetrics,
    metrics: overview.metrics,
  }
}
if (action === 'overview') return await buildOverview()
if (action === 'metrics') return { ok: true, metrics: metrics.snapshot() }
if (action === 'exportMetrics') {
  const snapshot = metrics.snapshot()
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  return { ok: true, fileName: `jcodeindex-metrics-${stamp}.json`, json: `${JSON.stringify(snapshot, null, 2)}\n`, metrics: snapshot }
}
if (action === 'clearMetrics') {
  metrics.clear()
  return { ok: true, metrics: metrics.snapshot() }
}
    if (action === 'membership') {
      return { ok: true, ...membership(normalizeConfig(rawConfig), request.path) }
    }
    if (action === 'addWorkspace') {
      const rawPath = text(request.path)
      if (!rawPath) throw new Error('缺少工作区目录 path。')
      const root = resolve(cwd, rawPath)
      assertDirectory(root, '工作区目录')
      const config = normalizeConfig(rawConfig)
      const key = rootKey(root, platform)
      const already = membership(config, root)
      if (already.tracked) return { ok: true, changed: false, name: already.name, workspace: { path: root, name: already.name } }

      let projects = config.projects.map((project) => ({ name: project.name, root: resolve(cwd, project.root) }))
      if (projects.length === 0 && config.projectRoot) {
        const oldRoot = resolve(cwd, config.projectRoot)
        projects.push({ name: uniqueProjectName(makeProjectName(basename(oldRoot), 'project'), projects), root: oldRoot })
      } else if (projects.length === 0) {
        // Preserve a root supplied by the legacy config.json/environment before switching to projects.
        let legacy = null
        try {
          legacy = resolveProjectSource(config, env, dshHome)
        } catch {
          legacy = null
        }
        if (legacy && legacy.mode === 'single') {
          const oldRoot = resolve(cwd, legacy.projectRoot)
          if (rootKey(oldRoot, platform) !== key) projects.push({ name: uniqueProjectName(makeProjectName(basename(oldRoot), 'project'), projects), root: oldRoot })
        } else if (legacy && legacy.mode === 'multi') {
          projects = legacy.projects.map((project) => ({ name: project.name, root: resolve(cwd, project.root) }))
        }
      }
      if (!projects.some((project) => rootKey(project.root, platform) === key)) {
        const base = makeProjectName(text(request.title) || basename(root), 'project')
        projects.push({ name: uniqueProjectName(base, projects), root })
      }
      const added = projects.find((project) => rootKey(project.root, platform) === key)
      const next = { ...config, projects, projectRoot: '' }
      const saved = await writeConfig(() => next)
      let indexStarted = false
      let job = null
      let indexError = ''
      let refresh = null
      if (saved.changed) {
        try {
          const latest = normalizeConfig(saved.result ?? next)
          const plan = resolveLaunchPlan(latest, runtimeOptions)
          const target = planTargets(plan).find((candidate) => candidate.key === key) || { name: added.name, root, key }
          observedRoots.add(key)
          // 新增工作区同样只是向核心申请策略刷新：由核心决定增量/全量、冷却、是否自动刷新。
          const overview = await waitForCoreOverview(coreClient, plan.dataDir, { timeoutMs: controlReadyTimeoutMs })
          refresh = await requestCoreRefresh(plan, target, overview, { stateBefore: '' })
          job = refresh.job
          if (refresh.status === 'accepted' || refresh.status === 'already_running') {
            if (job) {
              if (job.state !== 'error') indexStarted = true
              else {
                indexError = job.error || '无法启动索引任务'
                observedRoots.delete(key)
              }
            } else if (refresh.status === 'accepted') {
              indexError = '核心 /v1/refresh 接受了刷新但未返回任务。'
              observedRoots.delete(key)
            }
            // already_running 且核心未返回 job（索引器忙碌）：不视为失败，也不重复提交。
          }
          // fresh / cooldown / disabled / manual_attention_required：核心的明确裁决，不排队、不重试、不报错；
          // 结果放在 refresh 字段供 UI 展示。
        } catch (error) {
          indexError = messageOf(error)
          observedRoots.delete(key)
        }
      }
      return {
        ok: true,
        changed: saved.changed,
        name: added.name,
        workspace: { path: root, name: added.name },
        mode: 'multi',
        indexStarted,
        ...(job ? { job: { ...job } } : {}),
        ...(refresh ? { refresh: { ...refresh.record } } : {}),
        ...(indexError ? { indexError } : {}),
      }
    }
    if (action === 'removeWorkspace') {
      const rawPath = text(request.path)
      if (!rawPath) throw new Error('缺少工作区目录 path。')
      const key = rootKey(resolve(cwd, rawPath), platform)
      const config = normalizeConfig(rawConfig)
      let changed = false
      let next = { ...config }
      if (config.projects.length > 0) {
        const projects = config.projects.filter((project) => rootKey(resolve(cwd, project.root), platform) !== key)
        changed = projects.length !== config.projects.length
        next = { ...config, projects }
      } else if (config.projectRoot && rootKey(resolve(cwd, config.projectRoot), platform) === key) {
        changed = true
        next = { ...config, projectRoot: '' }
      }
      if (!changed) return { ok: true, changed: false }
      await writeConfig(() => next)
      // 即使用户当前没有可用运行时（refreshServer 不会成功），也要忘掉被移除的根，
      // 这样以后重新启用同一目录时还能再次自动索引。
      observedRoots.delete(key)
      return { ok: true, changed: true }
    }
    if (action === 'reindex') {
      const config = normalizeConfig(rawConfig)
      const plan = resolveLaunchPlan(config, runtimeOptions)
      const tracked = explicitProjects(config, cwd, platform)
      let targets
      const rawPath = text(request.path)
      if (rawPath) {
        const key = rootKey(resolve(cwd, rawPath), platform)
        const match = tracked.find((project) => rootKey(project.root, platform) === key)
        if (!match) throw new Error('该目录尚未加入 JCodeIndex，请先在工作区菜单或设置页中启用索引。')
        targets = [{ ...match, key }]
      } else if (tracked.length > 0) {
        targets = tracked.map((project) => ({ ...project, key: rootKey(project.root, platform) }))
      } else if (plan.mode === 'multi') {
        targets = plan.projects.map((project) => ({ ...project, key: rootKey(project.root, platform) }))
      } else {
        targets = [{ name: plan.projectName, root: plan.root, key: rootKey(plan.root, platform) }]
      }
      const started = []
      let degraded = false
      let warning = ''
      for (const target of targets) {
        const outcome = await startIndexWithFallback(config, plan, target)
        started.push(outcome.job)
        if (outcome.degraded) {
          degraded = true
          warning = outcome.warning || warning
        }
      }
      return {
        ok: true,
        jobs: started,
        backend: degraded ? 'cli' : 'core',
        ...(degraded ? { degraded: true, warning } : {}),
      }
    }
    if (action === 'checkpointWal') {
      const rawPath = text(request.path)
      if (!rawPath) throw new Error('缺少要清理 WAL 的项目目录 path。')
      const config = normalizeConfig(rawConfig)
      const plan = resolveLaunchPlan(config, runtimeOptions)
      const key = rootKey(resolve(cwd, rawPath), platform)
      const target = planTargets(plan).find((project) => project.key === key)
      if (!target) throw new Error('该目录尚未加入 JCodeIndex，请先在工作区菜单或设置页中启用索引。')
      // WAL 合并必须交给正在运行的 2.5+ 核心，和它的索引任务共用同一把项目锁。
      // 旧核心或不兼容核心不支持 maintenance 接口；这里不能回退到另一个 CLI 进程清理磁盘。
      const overview = await waitForCoreOverview(coreClient, plan.dataDir, { timeoutMs: controlReadyTimeoutMs })
      const receipt = await requestCoreMaintenance(plan, target, overview)
      if (!receipt) throw new Error('JCodeIndex 控制面未返回维护回执。')
      return { ok: true, receipt }
    }
    if (action === 'downloadNative') {
      const pending = runtimeManager.start(false)
      Promise.resolve(pending).then(async (finalState) => {
        if (!finalState || finalState.phase !== 'done') return
        try {
          await writeConfig((config) => ({ ...config, runtimeMode: 'native', nativePath: '' }))
        } catch (error) {
          if (logger) logger.warn(`${TAG} 原生运行时已安装，但无法切换配置：${messageOf(error)}`)
        }
      }).catch(() => {})
      return { ok: true, accepted: true, download: runtimeManager.snapshot() }
    }
    if (action === 'cancelDownload') {
      return { ok: true, cancelled: runtimeManager.cancel() }
    }
    if (action === 'audit') return startAudit(request)
    if (action === 'readReport') return readReport(request)
    throw new Error(`未知操作：${action || '(empty)'}`)
  }

  function dispose() {
    disposed = true
    for (const job of auditJobs.values()) {
      if (job.state === 'running') {
        job.state = 'error'
        job.error = 'dsh-jcodeindex 已停用，审计已取消。'
        job.stage = '已取消'
        job.finishedAt = Date.now()
      }
    }
    for (const children of auditChildren.values()) {
      for (const child of children) {
        try { child.kill?.() } catch { /* ignore */ }
      }
    }
    auditChildren.clear()
    try {
      runtimeManager.cancel()
    } catch {
      // ignore
    }
  }

return {
  dispatch, dispose, runtimeManager, jobs, rememberPlan, reconcileProjects, initializeEmptyProjects, coreClient,
  ensureIndexed, waitForIndex, trackedTargetFor, hintTracker, metrics, auditJobs, publicAudit,
}
}

/**
 * Cordis entry. All schema fields are volatile so DSH's settings form can
 * serve and edit them. The loader commits a saved value into the running
 * config refs and emits `loader/volatile-update`; we then rebuild the launch
 * plan and swap the MCP registration when anything launch-relevant changed.
 *
 * The usage skill is registered once and stays available even when the
 * project is not configured yet. Invalid saved values withdraw the MCP server
 * and log the problem instead of crashing the settings page.
 */
export function apply(ctx, rawConfig, options = {}) {
  const logger = loggerOf(ctx)
  let disposeServer = null
  let lastSignature = null
  let serverAvailable = false
  let hooksDisposed = false
  let disposedByHost = false
  let recoveryTimer = null
  let currentPlan = null
  let watchdogTimer = null
  let watchdogBusy = false
  let watchdogFailures = 0
  const agentStates = new WeakMap()
  const liveAgents = new Set()

  const stopServer = () => {
    const dispose = disposeServer
    disposeServer = null
    lastSignature = null
    serverAvailable = false
    if (typeof dispose !== 'function') return
    try {
      dispose()
    } catch (error) {
      warn(logger, `${TAG} 注销旧的 MCP 服务器失败：${messageOf(error)}`)
    }
  }

  // 自愈（1.3.1）：运行时/jar 缺失时插件原先不会再尝试注册 MCP 服务器。
  // 定时重试 resolveLaunchPlan + register；一旦 jar 恢复、JDK 补装或宿主重载即可自动拉起。
  const scheduleRecovery = () => {
    if (disposedByHost || recoveryTimer) return
    const delay = Number.isFinite(options.runtimeRecoveryMs) ? Math.max(10, options.runtimeRecoveryMs) : 15_000
    recoveryTimer = setTimeout(() => {
      recoveryTimer = null
      if (disposedByHost) return
      refreshServer(false)
      if (!serverAvailable) scheduleRecovery()
    }, delay)
    if (typeof recoveryTimer.unref === 'function') recoveryTimer.unref()
  }

  const refreshServer = (initial) => {
    let config
    let plan
    try {
      config = normalizeConfig(rawConfig)
      plan = resolveLaunchPlan(config)
    } catch (error) {
      currentPlan = null
      stopServer()
      forgetAllRouting()
      if (error instanceof MissingProjectConfigError) warn(logger, error.message)
      else warn(logger, `${TAG} MCP 服务器 "${SERVER_NAME}" 未启动：${messageOf(error)}`)
      scheduleRecovery()
      return
    }
    currentPlan = plan

  try {
    center.hintTracker.setCooldown(config.hintCooldownTurns, {
      cooldownStep: config.hintAdaptiveCooldown ? config.hintCooldownStep : 0,
      maxCooldownTurns: config.hintMaxCooldownTurns > 0 ? config.hintMaxCooldownTurns : null,
    })
  } catch {
    // 自定义 tracker 可能不提供 setCooldown；不影响服务器刷新。
  }
  try {
    center.metrics.setEnabled(config.metricsEnabled !== false)
  } catch {
    // 自定义 metrics 可能不提供开关；不影响服务器刷新。
  }
    const launchEnv = resolveLaunchEnv(config)
    const signature = JSON.stringify([
      plan.runtimeKind, plan.command, plan.args, plan.cwd, launchEnv,
      config.toolProfile, config.toolLoading, config.startupTimeoutMs, config.toolCallTimeoutMs,
    ])
      if (disposeServer && signature === lastSignature) {
        if (recoveryTimer) { clearTimeout(recoveryTimer); recoveryTimer = null }
        reconcileAgentGuidance(config)
        return
    }

    stopServer()
    try {
      disposeServer = ctx.mcpManager.register(SERVER_NAME, {
        transport: 'stdio',
        command: plan.command,
        args: plan.args,
        cwd: plan.cwd,
        env: launchEnv,
        toolLoading: config.toolLoading,
        startupTimeoutMs: config.startupTimeoutMs,
        toolCallTimeoutMs: config.toolCallTimeoutMs,
      })
      lastSignature = signature
      serverAvailable = true
      if (recoveryTimer) { clearTimeout(recoveryTimer); recoveryTimer = null }
      logPlan(logger, plan, config)
      reconcileAgentGuidance(config)
      if (initial) {
        // Non-empty projects are never rebuilt on plugin start. Only an empty
        // store is handed to the core policy endpoint (/v1/refresh); the core
        // decides whether to queue, cooldown, disable or require manual handling.
        center.rememberPlan(plan)
        Promise.resolve(center.initializeEmptyProjects(config, plan)).then((outcome) => {
          for (const job of outcome.started) logger?.info?.(`${TAG} 已通过主进程初始化空索引任务：${job.id}`)
          for (const failure of outcome.failed) warn(logger, `${TAG} 初始索引 "${failure.root}" 启动失败：${failure.error}`)
          for (const decision of outcome.decisions || []) logger?.info?.(`${TAG} 初始索引 "${decision.root}" 未排队：核心裁决 ${decision.status}${decision.message ? `（${decision.message}）` : ''}`)
        }).catch((error) => warn(logger, `${TAG} 初始索引初始化失败：${messageOf(error)}`))
      } else {
        // Newly configured roots are handed to the core policy endpoint
        // (/v1/refresh); automation never falls back to a legacy CLI or a forced rebuild.
        Promise.resolve(center.reconcileProjects(config, plan)).then((outcome) => {
          for (const failure of outcome.failed) warn(logger, `${TAG} 自动索引 "${failure.root}" 启动失败：${failure.error}`)
          for (const decision of outcome.decisions || []) logger?.info?.(`${TAG} 自动刷新 "${decision.root}" 未排队：核心裁决 ${decision.status}${decision.message ? `（${decision.message}）` : ''}`)
        }).catch((error) => warn(logger, `${TAG} 自动索引调度失败：${messageOf(error)}`))
      }
    } catch (error) {
      lastSignature = null
      serverAvailable = false
      reconcileAgentGuidance(null)
      const failure = new Error(`${TAG} 无法注册 MCP 服务器 "${SERVER_NAME}"：${messageOf(error)}`, { cause: error })
      if (initial) throw failure
      warn(logger, failure.message)
      scheduleRecovery()
    }
  }

  registerSkill(ctx, logger)

  const center = createControlCenter(ctx, rawConfig, logger, options)
  try {
    ctx.effect(() => () => {
      disposedByHost = true
      if (recoveryTimer) { clearTimeout(recoveryTimer); recoveryTimer = null }
      stopWatchdog()
    }, 'dsh-jcodeindex: runtime recovery')
  } catch {
    // 测试桩可能没有 effect；timer 已 unref，不会阻止进程退出。
  }
  try {
    ctx.effect(() => () => center.dispose(), 'dsh-jcodeindex: control center')
  } catch {
    // 老测试桩可能没有完整 effect；控制中心仍会在路由注入存在时工作。
  }
  try {
    ctx.inject(['webServer'], (scope) => {
      scope.effect(
        () => scope.webServer.register({ kind: 'exact', path: CONTROL_PATH, handler: createControlHandler(center) }),
        'dsh-jcodeindex: local control api',
      )
    })
  } catch (error) {
    warn(logger, `${TAG} 无法注册本地控制接口：${messageOf(error)}`)
  }

  // Settings needs at least one volatile field to serve this row. Disable the
  // generic auto-generated page: the bundle page hosts our own card instead.
  try {
    ctx.inject(['settings'], (scope) => {
      scope.effect(
        () => scope.settings.configure({ auto: false }, ctx.fiber),
        'dsh-jcodeindex: settings form',
      )
    })
  } catch (error) {
    warn(logger, `${TAG} 无法启用配置表单：${messageOf(error)}`)
  }

  // Fired by the loader after volatile values were committed in place. The
  // refs returned by rawConfig now hold the new values; only a launch-relevant
  // change replaces the running server.
  try {
    ctx.effect(
      () => ctx.on('loader/volatile-update', () => refreshServer(false)),
      'dsh-jcodeindex: volatile config listener',
    )
  } catch (error) {
    warn(logger, `${TAG} 无法监听配置变更：${messageOf(error)}`)
  }

  refreshServer(true)
  startWatchdog()

  // 自愈（1.14.0）：DSH 的 MCP 客户端在核心进程消失后会按退避重连，重试耗尽即
  // “giving up … tools unregistered”。插件侧注册句柄仍在、配置也没变，就不会
  // 再次 register，于是工具一直显示 unknown tool。watchdog 定期探测控制面：
  // 只有连续拿不到控制文件或连接被拒绝（进程已不在）才认为核心死亡，清理陈旧
  // control.json（仅当 pid 确认已死）后走一次完整的 stopServer + register，
  // 让宿主重新 spawn 核心并恢复工具。503/超时只说明核心忙，不触发重启。
  function isDeadCoreError(error) {
    return Boolean(error && (error.code === 'CONTROL_UNREACHABLE' || error.code === 'CONTROL_UNAVAILABLE'))
  }

  function pidAlive(pid) {
    if (!Number.isInteger(pid) || pid <= 0) return false
    try {
      process.kill(pid, 0)
      return true
    } catch (error) {
      return Boolean(error && error.code === 'EPERM')
    }
  }

  function removeStaleControlFile(dataDir) {
    try {
      const meta = readControlMeta(dataDir)
      if (!meta || pidAlive(meta.pid)) return false
      unlinkSync(join(dataDir, CONTROL_FILE))
      return true
    } catch {
      return false
    }
  }

  async function watchdogTick() {
    if (disposedByHost || watchdogBusy) return
    const plan = currentPlan
    if (!serverAvailable || !plan) { watchdogFailures = 0; return }
    const client = center && center.coreClient
    if (!client || typeof client.health !== 'function') return
    watchdogBusy = true
    try {
      await client.health(plan.dataDir)
      watchdogFailures = 0
    } catch (error) {
      if (!isDeadCoreError(error)) { watchdogFailures = 0; return }
      if (disposedByHost || !serverAvailable || currentPlan !== plan) return
      watchdogFailures += 1
      const threshold = Number.isFinite(options.watchdogFailures) ? Math.max(1, options.watchdogFailures) : 2
      if (watchdogFailures < threshold) return
      watchdogFailures = 0
      const removed = removeStaleControlFile(plan.dataDir)
      warn(logger, `${TAG} 检测到 JCodeIndex 控制面失联（${error.code}${removed ? '，已清理陈旧控制文件' : ''}），重新注册 MCP 服务器 "${SERVER_NAME}"。`)
      stopServer()
      refreshServer(false)
    } finally {
      watchdogBusy = false
    }
  }

  function startWatchdog() {
    if (watchdogTimer) return
    const interval = Number.isFinite(options.watchdogMs) ? Math.max(5, options.watchdogMs) : 30_000
    watchdogTimer = setInterval(() => { watchdogTick().catch(() => {}) }, interval)
    if (typeof watchdogTimer.unref === 'function') watchdogTimer.unref()
  }

  function stopWatchdog() {
    if (watchdogTimer) { clearInterval(watchdogTimer); watchdogTimer = null }
  }

  // ---- M2 主动能力：路由规则 / 自动预热 / 原生工具后置提示 ----
  function stateOf(agent) {
    let state = agentStates.get(agent)
    if (!state) {
      state = {
        routerDispose: null,
        disposed: false,
        warmupTimer: null,
        warmupAbort: null,
        warmupAttempts: 0,
        warmupRunning: false,
      }
      agentStates.set(agent, state)
    }
    return state
  }

  function removeRouting(state) {
    const dispose = state && state.routerDispose
    if (state) state.routerDispose = null
    if (typeof dispose !== 'function') return
    try {
      dispose()
    } catch (error) {
      warn(logger, `${TAG} 注销路由规则失败：${messageOf(error)}`)
    }
  }

  function forgetAllRouting() {
    for (const agent of liveAgents) {
      const state = agentStates.get(agent)
      if (state) removeRouting(state)
    }
  }

  function applyRouting(agent, state, config) {
    if (!state || state.disposed) return
    const wanted = Boolean(serverAvailable && config && config.promptGuidance && config.toolProfile === 'core')
    if (!wanted) {
      removeRouting(state)
      return
    }
    if (state.routerDispose) return
    const root = agent.session && agent.session.header ? agent.session.header.cwd : ''
    if (typeof root !== 'string' || root === '') return
    const tracked = center.trackedTargetFor(root)
    if (!isJavaWorkspace(root) || !tracked) return
    try {
      if (!agent.ctx || !agent.ctx.systemPrompt || typeof agent.ctx.systemPrompt.section !== 'function') return
      const dispose = agent.ctx.systemPrompt.section({
        name: ROUTING_SECTION_NAME,
        order: ROUTING_ORDER,
        text: buildRoutingGuidance(tracked.name),
        interpolate: false,
      })
      state.routerDispose = typeof dispose === 'function' ? dispose : null
    } catch (error) {
      warn(logger, `${TAG} 无法注入 JCodeIndex 路由规则：${messageOf(error)}`)
    }
  }

  function reconcileAgentGuidance(config) {
    for (const agent of liveAgents) {
      const state = stateOf(agent)
      if (state.disposed) continue
      if (config && config.promptGuidance) applyRouting(agent, state, config)
      else removeRouting(state)
    }
  }

  function injectStatus(agent, state, text) {
    if (!state || state.disposed || typeof agent.inject !== 'function') return false
    try {
      agent.inject(buildStatusMessage(text, randomUUID()))
      return true
    } catch (error) {
      warn(logger, `${TAG} 无法向 agent 注入 JCodeIndex 状态：${messageOf(error)}`)
      return false
    }
  }

  function readyStatusLine(project) {
    const rawCommit = project && (project.head_commit || project.headCommit || project.last_indexed_commit || project.lastIndexedCommit)
    const commit = rawCommit ? String(rawCommit).slice(0, 8) : '未知提交'
    const state = project && project.state ? project.state : 'fresh'
    return `JCodeIndex 已就绪：${commit} ${state}`
  }

  // 自动预热只由 agent/created 触发一次；失败/超时/冷却后必须由插件自己的有界退避重试补跑，
  // 但只做有界重试（默认 3 次），核心裁决 disabled/manual_attention_required 时不自作主张。
  const autoIndexRetry = {
    maxAttempts: Number.isInteger(options.autoIndexRetryAttempts) && options.autoIndexRetryAttempts >= 0
      ? Math.floor(options.autoIndexRetryAttempts)
      : 3,
    baseMs: Number.isFinite(options.autoIndexRetryBaseMs) ? Math.max(10, options.autoIndexRetryBaseMs) : 1000,
    maxMs: Number.isFinite(options.autoIndexRetryMaxMs) ? Math.max(10, options.autoIndexRetryMaxMs) : 30_000,
  }

  function autoIndexBackoffMs(attempt) {
    return Math.min(autoIndexRetry.maxMs, Math.max(10, autoIndexRetry.baseMs * (2 ** Math.max(0, attempt - 1))))
  }

  function retryDelayLabel(delayMs) {
    return `约 ${Math.max(1, Math.ceil(delayMs / 1000))} 秒后`
  }

  function clearWarmup(state) {
    if (!state) return
    if (state.warmupTimer) {
      clearTimeout(state.warmupTimer)
      state.warmupTimer = null
    }
    if (state.warmupAbort) {
      try { state.warmupAbort.abort() } catch { /* ignore */ }
      state.warmupAbort = null
    }
  }

  function scheduleWarmupRetry(agent, state, root, delayMs) {
    if (!state || state.disposed || hooksDisposed || disposedByHost) return false
    if (state.warmupTimer) return false
    const timer = setTimeout(() => {
      state.warmupTimer = null
      if (state.disposed || hooksDisposed || disposedByHost) return
      void warmupAgent(agent, state, root).catch((error) => warn(logger, `${TAG} 自动预热重试失败：${messageOf(error)}`))
    }, Math.max(10, Math.floor(delayMs)))
    if (typeof timer.unref === 'function') timer.unref()
    state.warmupTimer = timer
    return true
  }

  function failWarmupAgent(agent, state, root, attempt, text, delayMs) {
    if (state.disposed) return
    const canRetry = attempt <= autoIndexRetry.maxAttempts
    const scheduled = canRetry && scheduleWarmupRetry(agent, state, root, delayMs)
    if (scheduled) {
      injectStatus(agent, state, `JCodeIndex 自动索引失败：${text}；${retryDelayLabel(delayMs)}自动重试（第 ${attempt}/${autoIndexRetry.maxAttempts} 次）`)
      warn(logger, `${TAG} 自动索引失败（第 ${attempt} 次尝试）：${text}；约 ${Math.max(1, Math.round(delayMs))}ms 后自动重试。`)
      return
    }
    const stoppedText = autoIndexRetry.maxAttempts > 0 && attempt > autoIndexRetry.maxAttempts
      ? `已重试 ${autoIndexRetry.maxAttempts} 次仍失败，已停止自动重试`
      : '已停止自动重试'
    injectStatus(agent, state, `JCodeIndex 自动索引失败：${text}；${stoppedText}，可手动重建索引。`)
    warn(logger, `${TAG} 自动索引失败（第 ${attempt} 次尝试）：${text}；不再自动重试。`)
  }

  async function warmupAgent(agent, state, root) {
    let config
    try {
      config = normalizeConfig(rawConfig)
    } catch {
      return
    }
    if (state.disposed || hooksDisposed || disposedByHost || !config.autoIndex) return
    if (!center.trackedTargetFor(root)) return
    if (state.warmupRunning) return
    state.warmupRunning = true
    state.warmupAttempts = (Number.isFinite(state.warmupAttempts) ? state.warmupAttempts : 0) + 1
    const attempt = state.warmupAttempts
    const ready = (project) => {
      if (attempt > 1) {
        injectStatus(agent, state, `JCodeIndex 自动索引恢复：${readyStatusLine(project)}`)
        if (logger && typeof logger.info === 'function') logger.info(`${TAG} 自动索引已恢复（第 ${attempt} 次尝试）。`)
      } else {
        injectStatus(agent, state, readyStatusLine(project))
      }
    }
    // 索引中与暂时过载共用：先注入一条如实提示，再耐心轮询到就绪/失败/超时；只保留一个 abort 句柄。
    const waitForReady = async (notice, timeoutFailure) => {
      injectStatus(agent, state, notice)
      const abort = typeof AbortController === 'function' ? new AbortController() : null
      state.warmupAbort = abort
      let final
      try {
        final = await center.waitForIndex(root, {
          timeoutMs: options.indexWaitTimeoutMs ?? 600_000,
          intervalMs: options.indexPollMs ?? 1500,
          signal: abort ? abort.signal : undefined,
        })
      } catch (error) {
        final = { status: 'error', error: messageOf(error) }
      }
      if (state.warmupAbort === abort) state.warmupAbort = null
      if (state.disposed || hooksDisposed || disposedByHost) return
      if (final.status === 'ready') {
        ready(final.project)
        return
      }
      const failure = final.status === 'timeout'
        ? timeoutFailure
        : (final.error || '索引重建失败')
      failWarmupAgent(agent, state, root, attempt, failure, autoIndexBackoffMs(attempt))
    }
    try {
      let outcome
      try {
        outcome = await center.ensureIndexed(root)
      } catch (error) {
        outcome = { status: 'error', error: messageOf(error) }
      }
      if (state.disposed || hooksDisposed || disposedByHost || outcome.status === 'untracked') return
      if (outcome.status === 'ready') {
        ready(outcome.project)
        return
      }
      if (outcome.status === 'overloaded') {
        // 核心活着但在索引写入/只读查询过载：按「暂时繁忙」耐心等待，不进入 3 次 1/2/4s 快速失败重试，
        // 避免误报「已停止自动重试，可手动重建索引」。
        await waitForReady(
          'JCodeIndex 控制面暂时繁忙（只读查询超时，核心可能正在写入索引）；正在等待其恢复，不会重复提交重建，恢复后会自动继续并提示。',
          '控制面持续繁忙（等待只读查询恢复超时）',
        )
        return
      }
      if (outcome.status === 'error') {
        failWarmupAgent(agent, state, root, attempt, outcome.error || '未知错误', autoIndexBackoffMs(attempt))
        return
      }
      if (outcome.status === 'cooldown') {
        const hasRetryAfter = Number.isFinite(outcome.retryAfterMs) && outcome.retryAfterMs !== null
        const delayMs = hasRetryAfter ? Math.max(10, outcome.retryAfterMs) : autoIndexBackoffMs(attempt)
        const retryText = hasRetryAfter ? retryDelayLabel(delayMs) : '稍后'
        if (attempt <= autoIndexRetry.maxAttempts && scheduleWarmupRetry(agent, state, root, delayMs)) {
          injectStatus(agent, state, `JCodeIndex 自动刷新冷却中：${retryText}自动重试（第 ${attempt}/${autoIndexRetry.maxAttempts} 次）；也可手动重建索引。`)
          warn(logger, `${TAG} 自动刷新冷却中（第 ${attempt} 次尝试）：${retryText}自动重试；核心消息：${outcome.message || '无'}`)
        } else {
          injectStatus(agent, state, `JCodeIndex 自动刷新冷却中：${retryText}核心冷却结束，但已达到自动重试上限（${autoIndexRetry.maxAttempts} 次），不再自动重试；也可手动重建索引。`)
          warn(logger, `${TAG} 自动刷新冷却中（第 ${attempt} 次尝试）：已达到自动重试上限，不再自动重试。`)
        }
        return
      }
      if (outcome.status === 'disabled') {
        injectStatus(agent, state, 'JCodeIndex 未自动刷新索引：核心配置 auto_refresh=false；如需更新索引请手动重建。')
        return
      }
      if (outcome.status === 'manual_attention_required') {
        injectStatus(agent, state, `JCodeIndex 索引需要人工处理：${outcome.message || '请检查 jcode_index 状态后手动处理。'}`)
        return
      }
      if (outcome.status === 'indexing') {
        await waitForReady('JCodeIndex 索引重建中，结构查询暂不完整；完成后会再次提示。', '索引仍在重建中（等待索引就绪超时）')
      }
    } finally {
      state.warmupRunning = false
    }
  }

function onAgentCreated(payload) {
    const agent = payload && payload.agent ? payload.agent : payload
    if (!agent || typeof agent !== 'object') return
    liveAgents.add(agent)
    const state = stateOf(agent)
    let config
    try {
      config = normalizeConfig(rawConfig)
    } catch {
      return
    }
  const root = agent.session && agent.session.header ? agent.session.header.cwd : ''
  if (typeof root !== 'string' || root === '') return
  if (!isJavaWorkspace(root) || !center.trackedTargetFor(root)) return
  try {
    const sessionId = agent.session && agent.session.id !== undefined ? agent.session.id : agent.id
    center.metrics.beginSession({ sessionId, toolProfile: config.toolProfile, toolLoading: config.toolLoading })
  } catch {
    // 度量初始化失败不影响主动能力。
  }
  applyRouting(agent, state, config)
    if (config.autoIndex) {
      void warmupAgent(agent, state, root).catch((error) => warn(logger, `${TAG} 自动预热失败：${messageOf(error)}`))
    }
  }

  function onAgentDisposed(payload) {
    const agent = payload && payload.agent ? payload.agent : payload
    if (!agent || typeof agent !== 'object') return
    const state = agentStates.get(agent)
    if (state) {
      clearWarmup(state)
      state.disposed = true
      removeRouting(state)
    }
    liveAgents.delete(agent)
  try {
    center.hintTracker.forget(agent)
  } catch {
    // ignore
  }
  try {
    center.metrics.forget(agent)
  } catch {
    // ignore
  }
}

async function onPostToolExecute(exec, result, next) {
  const downstream = await next()
  if (hooksDisposed) return downstream
  try {
    if (!exec || !exec.agent) return downstream
    // 根调用在宿主中可能以 parent: undefined 或 null 出现；只跳过真正的嵌套调用。
    const isRootCall = exec.parent === undefined || exec.parent === null
    if (!isRootCall) return downstream
    const agent = exec.agent
    let state = agentStates.get(agent)
    if (state && state.disposed) return downstream
    const config = normalizeConfig(rawConfig)
    const root = agent.session && agent.session.header ? agent.session.header.cwd : ''
    const tracked = typeof root === 'string' && root !== '' && isJavaWorkspace(root) && Boolean(center.trackedTargetFor(root))
    // 插件热重载会重建 agentStates/liveAgents，而宿主不会为存活会话补发 agent/created。
    // 在已跟踪工作区的首次根调用上按需补建会话态，度量和主动提示都不因重载而静默停摆。
    if (tracked && !state) {
      state = stateOf(agent)
      liveAgents.add(agent)
      applyRouting(agent, state, config)
    }
    // 统计只依赖 agent 身份与工作区，不应被插件热重载后的内存态（state/routing）阻断。
    if (tracked) {
      try {
        center.metrics.observe(exec, result, { tracked: true, root, toolProfile: config.toolProfile, toolLoading: config.toolLoading })
      } catch (error) {
        warn(logger, `${TAG} 本地度量记录失败（已忽略，不影响调用）：${messageOf(error)}`)
      }
    }
    if (!state || !config.proactiveHints || config.toolProfile !== 'core' || !serverAvailable || !tracked) return downstream
    const hint = center.hintTracker.observe(exec, result, { project: tracked.name })
    if (!hint) return downstream
    try {
      center.metrics.recordHintShown(exec, hint.facade, { root, toolProfile: config.toolProfile, toolLoading: config.toolLoading, project: tracked.name, reason: hint.reason, triggerTool: hint.triggerTool ?? exec.name })
    } catch {
      // 度量失败不能阻止提示送达。
    }
    const message = buildHintMessage(hint, randomUUID())
    const base = downstream && typeof downstream === 'object' ? downstream : {}
    const prior = Array.isArray(base.additionalContexts) ? base.additionalContexts : []
    return { ...base, additionalContexts: [...prior, message] }
  } catch (error) {
    warn(logger, `${TAG} 主动提示处理失败（已忽略，不影响原结果）：${messageOf(error)}`)
    return downstream
  }
}

  try {
    if (typeof ctx.on === 'function') {
      ctx.effect(() => {
        const disposers = []
        const register = (event, handler) => {
          const dispose = ctx.on(event, handler)
          if (typeof dispose === 'function') disposers.push(dispose)
        }
        register('agent/created', onAgentCreated)
        register('agent/disposed', onAgentDisposed)
        register('tools/post-execute', onPostToolExecute)
        return () => {
          hooksDisposed = true
          for (const dispose of disposers.splice(0)) {
            try { dispose() } catch { /* ignore */ }
          }
          for (const agent of [...liveAgents]) {
            const state = agentStates.get(agent)
            if (state) {
              clearWarmup(state)
              state.disposed = true
              removeRouting(state)
            }
          }
          liveAgents.clear()
        }
      }, 'dsh-jcodeindex: proactive agent hooks')
    }
  } catch (error) {
    warn(logger, `${TAG} 无法注册 JCodeIndex 主动能力钩子：${messageOf(error)}`)
  }
  // refreshServer(true) 发生在钩子定义之前；这里把初始 serverAvailable 同步给已有 agent。
  for (const agent of liveAgents) reconcileAgentGuidance(safeNormalizedConfig())

  function safeNormalizedConfig() {
    try {
      return normalizeConfig(rawConfig)
    } catch {
      return null
    }
  }
}
