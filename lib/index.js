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
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'dsh-jcodeindex'
export const inject = ['mcpManager']

export const SERVER_NAME = 'jcodeindex'
export const SKILL_NAME = 'jcodeindex'
export const MIN_JAVA_MAJOR = 21

const TAG = '[dsh-jcodeindex]'

const HERE = dirname(fileURLToPath(import.meta.url))
export const PACKAGE_ROOT = resolve(HERE, '..')
export const BUNDLED_JAR = join(PACKAGE_ROOT, 'vendor', 'java-code-indexer-2.1.1.jar')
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
    javaPath: z.string().default('').description(
      'Java 21+ 可执行文件路径（如 D:\\\\Java\\\\jdk-21\\\\bin\\\\java.exe）。此字段优先；一旦填写即为严格的唯一候选，不合格（含主版本低于 21）立即报错、不回退到环境变量。留空时：若设置了环境变量 JCODEINDEX_JAVA，则只使用它，它同样是严格候选、不合格立即报错；两者都留空时才依次尝试 JAVA_HOME/bin/java 与 PATH 中的 java，其中 JAVA_HOME 低于 21 会跳过并回退到 PATH。',
    ).volatile(),
    jarPath: z.string().default('').description(
      '自定义 JCodeIndex MCP 可执行 jar 路径；留空使用插件内置的 java-code-indexer-2.1.1.jar。',
    ).volatile(),
    toolLoading: z.union(['on-demand', 'eager']).default('on-demand').description(
      'on-demand（默认）：工具不占每轮上下文，模型先调用 mcp__jcodeindex__load_tools 按需加载；eager：把 JCodeIndex 的全部工具直接放进工具列表。',
    ).volatile(),
    startupTimeoutMs: z.number().min(1000).max(300000).step(1).default(60000).description(
      'JVM 启动并完成 initialize 的等待上限（毫秒），默认 60000。',
    ).volatile(),
    toolCallTimeoutMs: z.number().min(1000).max(3600000).step(1).default(600000).description(
      '单次 MCP 工具调用超时（毫秒），默认 600000（10 分钟）；大项目首次 reindex 可能较久。',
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

  const toolLoading = input.toolLoading === undefined ? 'on-demand' : input.toolLoading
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

  return { projectRoot, projects, javaPath, jarPath, toolLoading, startupTimeoutMs, toolCallTimeoutMs, env }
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
  if (!existsSync(BUNDLED_JAR) || !safeIsFile(BUNDLED_JAR)) {
    throw new Error(`${TAG} 插件内置的 JCodeIndex jar 缺失：${BUNDLED_JAR}。请重新安装插件，或在插件配置中用 jarPath 指定一个 JCodeIndex MCP 可执行 jar。`)
  }
  return BUNDLED_JAR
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
export function resolveLaunchPlan(rawConfig, options = {}) {
  const config = normalizeConfig(rawConfig)
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const cwd = options.cwd ?? process.cwd()
  const homeDir = options.homeDir ?? homedir()
  const dshHome = text(env.DSH_HOME) ? resolve(cwd, text(env.DSH_HOME)) : join(homeDir, '.dsh')

  const source = resolveProjectSource(config, env, dshHome)
  const java = resolveJava(config, { env, platform, probe: options.probe })
  const jarPath = resolveJarPath(config)

  if (source.mode === 'single') {
    const root = resolve(cwd, source.projectRoot)
    assertDirectory(root, 'Java 项目根目录')
    return {
      mode: 'single',
      origin: source.origin,
      javaPath: java.javaPath,
      javaVersion: java.version,
      javaSource: java.source,
      jarPath,
      root,
      projectName: basename(root) || 'default',
      args: ['-jar', jarPath, '--project-root', root],
      cwd: root,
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
    javaPath: java.javaPath,
    javaVersion: java.version,
    javaSource: java.source,
    jarPath,
    projects,
    workspace,
    configFile,
    args: ['-jar', jarPath, '--project-root', workspace],
    cwd: workspace,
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
        scope.skills.register({ name: skill.name, description: skill.description, content: skill.content })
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
  logger.info(`${TAG} 已注册 MCP 服务器 "${SERVER_NAME}"：Java ${plan.javaVersion}（${plan.javaPath}），${target}，工具加载 ${config.toolLoading}，配置来源 ${plan.origin}`)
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
export function apply(ctx, rawConfig) {
  const logger = loggerOf(ctx)
  let disposeServer = null
  let lastSignature = null

  const stopServer = () => {
    const dispose = disposeServer
    disposeServer = null
    lastSignature = null
    if (typeof dispose !== 'function') return
    try {
      dispose()
    } catch (error) {
      warn(logger, `${TAG} 注销旧的 MCP 服务器失败：${messageOf(error)}`)
    }
  }

  const refreshServer = (initial) => {
    let config
    let plan
    try {
      config = normalizeConfig(rawConfig)
      plan = resolveLaunchPlan(config)
    } catch (error) {
      stopServer()
      if (error instanceof MissingProjectConfigError) {
        warn(logger, error.message)
        return
      }
      if (initial) throw error
      warn(logger, `${TAG} 配置无效，MCP 服务器 "${SERVER_NAME}" 未启动：${messageOf(error)}`)
      return
    }

    const signature = JSON.stringify([
      plan.javaPath, plan.args, plan.cwd, config.env,
      config.toolLoading, config.startupTimeoutMs, config.toolCallTimeoutMs,
    ])
    if (disposeServer && signature === lastSignature) return

    stopServer()
    try {
      disposeServer = ctx.mcpManager.register(SERVER_NAME, {
        transport: 'stdio',
        command: plan.javaPath,
        args: plan.args,
        cwd: plan.cwd,
        env: config.env,
        toolLoading: config.toolLoading,
        startupTimeoutMs: config.startupTimeoutMs,
        toolCallTimeoutMs: config.toolCallTimeoutMs,
      })
      lastSignature = signature
      logPlan(logger, plan, config)
    } catch (error) {
      lastSignature = null
      const failure = new Error(`${TAG} 无法注册 MCP 服务器 "${SERVER_NAME}"：${messageOf(error)}`, { cause: error })
      if (initial) throw failure
      warn(logger, failure.message)
    }
  }

  registerSkill(ctx, logger)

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
}
