// M2 主动能力与一键审计共用的纯逻辑：路由规则、提示分类/节流、报告目录与 CLI 参数。
// 这里不依赖 Cordis/DSH 运行时，便于被插件（lib/index.js/client.js）与单元测试复用。

import fs from 'node:fs'
import path from 'node:path'

const DEFAULT_REPORTS_DIR = '.jindexer/reports'
const ROUTING_SECTION_NAME = 'dsh-jcodeindex-routing'
const ROUTING_ORDER = 900
const STATUS_SOURCE_KIND = 'dsh-jcodeindex-status'
const HINT_SOURCE_KIND = 'dsh-jcodeindex-hint'
const AUDIT_KINDS = Object.freeze(['dead-code', 'half-wired', 'config', 'all'])
const AUDIT_FORMATS = Object.freeze(['md', 'json', 'both'])
const AUDIT_KIND_LABELS = Object.freeze({
  'dead-code': '死代码审计',
  'half-wired': '半接线组件',
  config: '配置审计',
  all: '全部审计',
})
const FACADE_TOOLS = Object.freeze([
  'jcode_impact',
  'jcode_routes',
  'jcode_beans',
  'jcode_config',
  'jcode_audit',
  'jcode_index',
])

const ROUTING_GUIDANCE = [
  '## JCodeIndex routing (Java tasks only)',
  'Whole-repo Java/Spring or build/config questions: use JCodeIndex core-profile tools:',
  '- jcode_impact: references, implementations, overrides, related tests; jcode_routes: HTTP routes; jcode_beans: Spring beans; jcode_config: config keys/audit; jcode_audit: dead-code candidates, half-wired components, config audit; jcode_index: index status/reindex.',
  'Token-saving flow: start with default brief or summary_only:true (counts/answer first); add limit or detail:full only when details are needed.',
  'After a facade returns answer/evidence, do not repeat grep/read for that query. Run verify[] commands only if the index is not fresh, the result is zero, or evidence is insufficient; literal or single-file known-text lookup goes straight to native grep/read.',
  'Only these six facades exist in core profile. Pass next.cursor back unchanged with the same facade and query arguments. Treat results as unreliable while index is not fresh (stale/empty or refreshing).',
].join('\n')

const SKIP_SCAN_DIRS = new Set([
  '.git', '.hg', '.svn', '.jindexer', '.idea', '.gradle', '.mvn', '.tmp', '.cache',
  'node_modules', 'target', 'build', 'out', 'dist', 'vendor', 'tmp', 'temp',
])

const JAVA_FILE = /\.java$/i
const CONFIG_FILE = /^application(?:[-.][A-Za-z0-9_-]+)?\.(?:ya?ml|properties)$/i
const POM_FILE = /^pom\.xml$/i
const ROUTE_ANNOTATION = /@(?:Request|Get|Post|Put|Delete|Patch)Mapping\b|@(?:Rest)?Controller\b|RouterFunctions?\b/
const ROUTE_QUERY = /@(?:Request|Get|Post|Put|Delete|Patch)Mapping\b|RestController|RouterFunctions?\b|RouterOperations\b|routerOperations/
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/
const CONFIG_KEY = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/

function estimateTokens(text) {
  const value = String(text ?? '')
  let ascii = 0
  let nonAscii = 0
  for (const ch of value) {
    if (ch.codePointAt(0) <= 0x7f) ascii += 1
    else nonAscii += 1
  }
  return Math.ceil(ascii / 4 + nonAscii)
}

function buildRoutingGuidance() {
  return ROUTING_GUIDANCE
}

/** 缓存工作区 Java 探测结果：目录 mtime 变化时重算（上限 32 项）。 */
const workspaceCache = new Map()

function isJavaWorkspace(root, options = {}) {
  if (typeof root !== 'string' || root.length === 0) return false
  let resolved
  try {
    resolved = path.resolve(root)
    if (!fs.statSync(resolved).isDirectory()) return false
  } catch {
    return false
  }
  const useCache = options.cache !== false
  let stamp = ''
  if (useCache) {
    try {
      const st = fs.statSync(resolved)
      stamp = String(st.mtimeMs)
      const cached = workspaceCache.get(resolved)
      if (cached && cached.stamp === stamp) return cached.value
    } catch {
      return false
    }
  }
  const maxDepth = Number.isInteger(options.maxDepth) && options.maxDepth >= 0 ? options.maxDepth : 4
  const maxFiles = Number.isInteger(options.maxFiles) && options.maxFiles > 0 ? options.maxFiles : 2000
  let found = false
  const markers = ['pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts', 'build.xml', 'ivy.xml']
  for (const marker of markers) {
    try {
      if (fs.statSync(path.join(resolved, marker)).isFile()) {
        found = true
        break
      }
    } catch {
      // 不存在即继续
    }
  }
  if (!found) {
    const queue = [{ dir: resolved, depth: 0 }]
    let seenFiles = 0
    while (queue.length > 0 && !found && seenFiles < maxFiles) {
      const { dir, depth } = queue.shift()
      let entries
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true })
      } catch {
        continue
      }
      entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      for (const entry of entries) {
        if (found || seenFiles >= maxFiles) break
        if (entry.isDirectory()) {
          if (depth >= maxDepth) continue
          if (entry.name.startsWith('.') || SKIP_SCAN_DIRS.has(entry.name)) continue
          queue.push({ dir: path.join(dir, entry.name), depth: depth + 1 })
        } else if (entry.isFile()) {
          seenFiles += 1
          if (JAVA_FILE.test(entry.name)) {
            found = true
            break
          }
        }
      }
    }
  }
  // 只缓存“命中”：非 Java 工作区可能在会话期间新增 Java 文件，不应被旧结论挡住。
  if (useCache && found) {
    if (workspaceCache.size >= 32) workspaceCache.clear()
    workspaceCache.set(resolved, { stamp, value: found })
  }
  return found
}

function resolveReportsDir(root, reportsDir) {
  const raw = typeof reportsDir === 'string' && reportsDir.trim() !== '' ? reportsDir.trim() : DEFAULT_REPORTS_DIR
  return path.resolve(root, raw)
}

function ensureReportsIgnored(root, outDir) {
  const result = { changed: false, pattern: null, file: null }
  const gitMarker = path.join(root, '.git')
  if (!fs.existsSync(gitMarker)) return result
  const rel = path.relative(root, outDir)
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return result
  const posix = rel.split(path.sep).join('/')
  const pattern = posix.endsWith('/') ? posix : `${posix}/`
  const file = path.join(root, '.gitignore')
  let content = ''
  try {
    content = fs.readFileSync(file, 'utf8')
  } catch {
    content = ''
  }
  result.file = file
  result.pattern = pattern
  const bare = posix.replace(/\/+$/, '')
  const covered = content.split(/\r?\n/).some((rawLine) => {
    const line = rawLine.trim()
    if (line === '' || line.startsWith('#')) return false
    if (line.startsWith('!')) return false
    const normalized = line.replace(/^\/+/, '').replace(/\/+$/, '').replace(/\/\*\*?$/, '').replace(/^\*\*\/?/, '')
    if (normalized === '') return false
    if (normalized === bare) return true
    return bare.startsWith(`${normalized}/`)
  })
  if (covered) return result
  const prefix = content === '' || content.endsWith('\n') ? content : `${content}\n`
  fs.writeFileSync(file, `${prefix}${pattern}\n`, 'utf8')
  result.changed = true
  return result
}

function normalizeAuditKind(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (AUDIT_KINDS.includes(raw)) return raw
  throw new Error(`无效的审计类型：${String(value ?? '')}（可选：${AUDIT_KINDS.join(' / ')}）`)
}

function normalizeAuditFormat(value) {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (AUDIT_FORMATS.includes(raw)) return raw
  throw new Error(`无效的报告格式：${String(value ?? '')}（可选：${AUDIT_FORMATS.join(' / ')}）`)
}

/** 审计 CLI 参数：java -jar <jar> audit <kind> --project-root ... --data-dir ... --format ... --out ... */
function auditCliArgs({ jarPath, kind, format, projectRoot, dataDir, outDir }) {
  const normalizedKind = normalizeAuditKind(kind)
  const normalizedFormat = normalizeAuditFormat(format)
  if (typeof jarPath !== 'string' || jarPath === '') throw new Error('缺少 JCodeIndex JAR 路径')
  if (typeof projectRoot !== 'string' || projectRoot === '') throw new Error('缺少审计项目根目录')
  if (typeof dataDir !== 'string' || dataDir === '') throw new Error('缺少数据目录')
  if (typeof outDir !== 'string' || outDir === '') throw new Error('缺少报告输出目录')
  return ['-jar', jarPath, 'audit', normalizedKind, '--project-root', projectRoot, '--data-dir', dataDir, '--format', normalizedFormat, '--out', outDir]
}

function safeReportName(name) {
  if (typeof name !== 'string' || name === '') throw new Error('缺少报告文件名')
  if (name !== path.basename(name) || name.includes('/') || name.includes('\\') || name.includes('\0')) {
    throw new Error(`非法报告文件名：${name}`)
  }
  if (!/\.(?:md|json)$/i.test(name)) throw new Error(`不支持的报告文件类型：${name}`)
  return name
}

function listReports(dir) {
  if (typeof dir !== 'string' || dir === '') return []
  let names
  try {
    names = fs.readdirSync(dir)
  } catch {
    return []
  }
  const reports = []
  for (const name of names) {
    if (!/\.(?:md|json)$/i.test(name)) continue
    try {
      const stat = fs.statSync(path.join(dir, name))
      if (!stat.isFile()) continue
      reports.push({ name, format: path.extname(name).slice(1).toLowerCase(), size: stat.size, mtimeMs: stat.mtimeMs })
    } catch {
      // 并发清理时忽略消失的文件
    }
  }
  reports.sort((a, b) => b.mtimeMs - a.mtimeMs || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  return reports
}

function readReportText(dir, name) {
  const safe = safeReportName(name)
  const file = path.join(dir, safe)
  const resolved = path.resolve(file)
  if (!resolved.startsWith(`${path.resolve(dir)}${path.sep}`)) throw new Error(`非法报告文件名：${name}`)
  return fs.readFileSync(resolved, 'utf8')
}

function baseName(file) {
  const value = String(file ?? '').replace(/\\/g, '/')
  const idx = value.lastIndexOf('/')
  return idx >= 0 ? value.slice(idx + 1) : value
}

function kindOfFile(file) {
  const base = baseName(file)
  if (JAVA_FILE.test(base)) return 'java'
  if (CONFIG_FILE.test(base)) return 'config'
  if (POM_FILE.test(base)) return 'pom'
  return null
}

function guessConfigKey(pattern, text, format) {
  const fromPattern = String(pattern ?? '').trim()
  // 只在 grep 模式本身像一个点分配置键（如 server.port）时当作键；单个词多半是值/片段，交给全量审计更稳。
  if (fromPattern !== '' && fromPattern.includes('.') && CONFIG_KEY.test(fromPattern) && fromPattern.length >= 3) return fromPattern
  if (!text) return null
  const lines = String(text).split(/\r?\n/)
  if (format === 'yaml') {
    const stack = []
    for (const raw of lines) {
      if (/^\s*(?:#|$)/.test(raw)) continue
      const indentMatch = /^(\s*)/.exec(raw)
      const indent = indentMatch ? indentMatch[1].replace(/\t/g, '  ').length : 0
      const m = /^([A-Za-z0-9_][A-Za-z0-9_.-]*)\s*:\s*(.*)$/.exec(raw.trim())
      if (!m) continue
      while (stack.length > 0 && stack[stack.length - 1].indent >= indent) stack.pop()
      stack.push({ indent, key: m[1] })
      if (m[2].trim() !== '' && !m[2].trim().startsWith('#')) return stack.map((item) => item.key).join('.')
    }
    return stack.length > 0 ? stack.map((item) => item.key).join('.') : null
  }
  for (const raw of lines) {
    const line = raw.trim()
    if (line === '' || line.startsWith('#') || line.startsWith('!')) continue
    const m = /^(?:export\s+)?([A-Za-z0-9_][A-Za-z0-9_.-]*)\s*[=:]/.exec(line)
    if (m) return m[1]
  }
  return null
}

function facadeHint(facade, extra) {
  const base = {
    facade,
    facadeTool: `mcp__jcodeindex__${facade}`,
    suggested: { tool: facade, arguments: {} },
    ...extra,
  }
  return base
}

function buildHint(facade, detail, options = {}) {
  const prefix = '[JCodeIndex]'
  if (facade === 'jcode_impact') {
    const name = options.name
    const mode = options.mode || 'references'
    const args = { mode }
    if (name) args.name = name
    const target = name ? `name "${name}", ` : ''
    const text = `${prefix} Native ${options.tool || 'grep/read'} touched Java source. For whole-repository references, implementations, overrides or related tests call ${`mcp__jcodeindex__jcode_impact`} (${target}mode "${mode}"); keep single-point lookups on grep/read. Pass next.cursor back unchanged when paging.`
    return facadeHint('jcode_impact', { kind: detail || 'java', suggested: { tool: 'jcode_impact', arguments: args }, text })
  }
  if (facade === 'jcode_routes') {
    return facadeHint('jcode_routes', {
      kind: 'routes',
      suggested: { tool: 'jcode_routes', arguments: options.query ? { query: options.query } : {} },
      text: `${prefix} This looks like Spring route code. For the full HTTP route table call mcp__jcodeindex__jcode_routes (query/path/http_method); pass next.cursor back unchanged when paging.`,
    })
  }
  if (facade === 'jcode_config') {
    const key = options.key || null
    const args = key ? { mode: 'trace', config_key: key } : { mode: 'audit' }
    const how = key ? `mode "trace" with config_key "${key}"` : 'mode "audit"'
    return facadeHint('jcode_config', {
      kind: 'config',
      key,
      suggested: { tool: 'jcode_config', arguments: args },
      text: `${prefix} This is a Spring configuration file. For key bindings, read sites or a repo-wide config audit call mcp__jcodeindex__jcode_config (${how}); pass next.cursor back unchanged when paging.`,
    })
  }
  return facadeHint('jcode_audit', {
    kind: 'pom',
    suggested: { tool: 'jcode_audit', arguments: { mode: 'all' } },
    text: `${prefix} Native ${options.tool || 'read'} touched pom.xml. For evidence-based dead-code candidates, half-wired components or config audit call mcp__jcodeindex__jcode_audit (mode "all"); pass next.cursor back unchanged when paging.`,
  })
}

/** 把一次原生 grep/read 结果归类为可提示的 JCodeIndex facade；不匹配返回 null。 */
function classifyHint(toolName, args, value, options = {}) {
  if (toolName !== 'grep' && toolName !== 'read') return null
  if (!value || typeof value !== 'object') return null
  const input = args && typeof args === 'object' ? args : {}
  if (toolName === 'grep') {
    const matches = Array.isArray(value.matches) ? value.matches : []
    let java = false
    let config = false
    let pom = false
    let route = false
    for (const match of matches) {
      if (!match || typeof match !== 'object') continue
      const kind = kindOfFile(match.path)
      if (kind === 'java') java = true
      else if (kind === 'config') config = true
      else if (kind === 'pom') pom = true
      if (kind === 'java' && typeof match.line === 'string' && ROUTE_ANNOTATION.test(match.line)) route = true
    }
    const pattern = typeof input.pattern === 'string' ? input.pattern.trim() : ''
    if (ROUTE_QUERY.test(pattern)) {
      if (java || matches.length === 0) route = true
    }
    if (!java && !config && !pom) {
      const scopeKind = kindOfFile(input.path) || kindOfFile(input.include)
      if (scopeKind === 'java') java = true
      else if (scopeKind === 'config') config = true
      else if (scopeKind === 'pom') pom = true
    }
    if (!java && !config && !pom && options.assumeJava === true && matches.length === 0 && IDENTIFIER.test(pattern) && pattern.length >= 4 && /[a-z]/.test(pattern)) {
      java = true
      route = ROUTE_QUERY.test(pattern)
    }
    if (route) return buildHint('jcode_routes', 'routes', { query: IDENTIFIER.test(pattern) && /Mapping|RestController/.test(pattern) ? pattern : undefined })
    if (java) {
      let name = pattern
      if (name.includes('.')) {
        const parts = name.split('.')
        name = parts[parts.length - 1]
      }
      const argsFor = IDENTIFIER.test(name) && name.length >= 2 ? { name, mode: 'references' } : {}
      return buildHint('jcode_impact', 'java', { ...argsFor, tool: 'grep' })
    }
    if (config) {
      const format = /\.ya?ml$/i.test(baseName(input.path) || baseName(input.include) || (matches[0] && matches[0].path) || '') ? 'yaml' : 'properties'
      return buildHint('jcode_config', 'config', { key: guessConfigKey(pattern, null, format), tool: 'grep' })
    }
    if (pom) return buildHint('jcode_audit', 'pom', { tool: 'grep' })
    return null
  }
  // read
  const file = typeof value.path === 'string' && value.path !== '' ? value.path : input.file_path
  const kind = kindOfFile(file)
  const text = Array.isArray(value.lines) ? value.lines.map((item) => (item && typeof item.text === 'string' ? item.text : '')).join('\n') : ''
  if (kind === 'java') {
    if (ROUTE_ANNOTATION.test(text)) return buildHint('jcode_routes', 'routes', {})
    let name = baseName(file).replace(/\.java$/i, '')
    const args = IDENTIFIER.test(name) ? { name, mode: 'references' } : {}
    return buildHint('jcode_impact', 'java', { ...args, tool: 'read' })
  }
  if (kind === 'config') {
    const format = /\.ya?ml$/i.test(baseName(file)) ? 'yaml' : 'properties'
    return buildHint('jcode_config', 'config', { key: guessConfigKey('', text, format), tool: 'read' })
  }
  if (kind === 'pom') return buildHint('jcode_audit', 'pom', { tool: 'read' })
  return null
}

function shortToolName(name) {
  const value = String(name ?? '')
  const idx = value.lastIndexOf('__')
  return idx >= 0 ? value.slice(idx + 2) : value
}

function normalizeFacadeName(name) {
  const short = shortToolName(name)
  return FACADE_TOOLS.includes(short) ? short : null
}

/** 每 agent 维护轮次/冷却/转化统计的观察者；见 dsh-tools 的 ToolExecution（toolStep 为同一模型步骤）。 */
function createHintTracker(options = {}) {
  const rawCooldown = options.cooldownTurns
  let cooldownTurns = Number.isFinite(rawCooldown) ? Math.max(0, Math.floor(rawCooldown)) : 3
  const conversionWindow = Number.isInteger(options.conversionWindow) && options.conversionWindow > 0 ? options.conversionWindow : 3
  const agents = new WeakMap()
  let pending = []
  let stats = emptyStats()

  function emptyStats() {
    return { hintsShown: 0, hintsConverted: 0, facadeCalls: 0, byFacade: {} }
  }

  function statOf(facade) {
    if (!stats.byFacade[facade]) stats.byFacade[facade] = { shown: 0, converted: 0 }
    return stats.byFacade[facade]
  }

  function advance(st, exec) {
    const group = exec.toolStep !== undefined && exec.toolStep !== null ? exec.toolStep : (exec.rootCallId ?? exec.callId ?? null)
    if (group === null) {
      st.round += 1
    } else if (st.group !== group) {
      st.group = group
      st.round += 1
    } else if (st.round === 0) {
      st.round = 1
    }
    return st.round
  }

  function observe(exec, result) {
    if (!exec || typeof exec !== 'object' || !exec.agent) return null
    // 宿主可能用 undefined 或 null 表示无父调用；只有真正的嵌套调用（parent 为对象）才跳过。
    if (exec.parent !== undefined && exec.parent !== null) return null
    const agent = exec.agent
    let st = agents.get(agent)
    if (!st) {
      st = { round: 0, group: undefined, lastShownRound: null }
      agents.set(agent, st)
    }
    const round = advance(st, exec)
    const facade = normalizeFacadeName(exec.name)
    if (facade) {
      stats.facadeCalls += 1
      let convertedNow = false
      for (const item of pending) {
        if (item.converted || item.agent !== agent || item.facade !== facade) continue
        if (round <= item.expiresRound) {
          item.converted = true
          stats.hintsConverted += 1
          statOf(facade).converted += 1
          convertedNow = true
        }
      }
      pending = pending.filter((item) => item.agent !== agent || (!item.converted && round <= item.expiresRound))
      void convertedNow
      return null
    }
    if (!result || typeof result !== 'object' || result.isError === true || result.error) return null
    const hint = classifyHint(exec.name, exec.arguments ?? exec.args ?? {}, result.value ?? result, { assumeJava: true })
    if (!hint) return null
    if (st.lastShownRound !== null && round - st.lastShownRound < cooldownTurns) return null
    st.lastShownRound = round
    stats.hintsShown += 1
    statOf(hint.facade).shown += 1
    pending.push({ agent, facade: hint.facade, expiresRound: round + conversionWindow, converted: false })
    pending = pending.filter((item) => item.agent !== agent || (!item.converted && round <= item.expiresRound))
    return hint
  }

  return {
    observe,
    setCooldown(value) {
      if (Number.isFinite(value)) cooldownTurns = Math.max(0, Math.floor(value))
    },
    forget(agent) {
      agents.delete(agent)
      pending = pending.filter((item) => item.agent !== agent)
    },
    reset() {
      pending = []
      stats = emptyStats()
    },
    snapshot() {
      const byFacade = {}
      for (const [key, value] of Object.entries(stats.byFacade)) byFacade[key] = { ...value }
      return { ...stats, byFacade }
    },
    get pendingCount() {
      return pending.length
    },
  }
}

function buildNoticeMessage(text, kind, id, summary) {
  const line = String(text ?? '').replace(/\s*\r?\n\s*/g, ' ').trim()
  return {
    id,
    role: 'user',
    content: [{ type: 'text', text: line }],
    source: { kind, form: 'notice', summary: String(summary ?? line).slice(0, 118) },
  }
}

function buildHintMessage(hint, id) {
  return buildNoticeMessage(hint.text, HINT_SOURCE_KIND, id, `JCodeIndex 提示：${hint.facadeTool}`)
}

function buildStatusMessage(text, id) {
  return buildNoticeMessage(text, STATUS_SOURCE_KIND, id, text)
}

export {
  DEFAULT_REPORTS_DIR,
  ROUTING_SECTION_NAME,
  ROUTING_ORDER,
  STATUS_SOURCE_KIND,
  HINT_SOURCE_KIND,
  AUDIT_KINDS,
  AUDIT_FORMATS,
  AUDIT_KIND_LABELS,
  FACADE_TOOLS,
  estimateTokens,
  buildRoutingGuidance,
  isJavaWorkspace,
  resolveReportsDir,
  ensureReportsIgnored,
  normalizeAuditKind,
  normalizeAuditFormat,
  auditCliArgs,
  safeReportName,
  listReports,
  readReportText,
  classifyHint,
  normalizeFacadeName,
  createHintTracker,
  buildNoticeMessage,
  buildHintMessage,
  buildStatusMessage,
}
