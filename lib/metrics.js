/**
 * Local-only, metadata-only adoption metrics for JCodeIndex.
 *
 * Nothing here uses the network or stores source code / file contents. Only
 * bounded counters, short enum-like names and timestamps are persisted, in a
 * single JSON file under DSH_HOME. The store is disabled by `enabled:false`;
 * a disabled store records nothing and never writes the file.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { FACADE_TOOLS, normalizeFacadeName } from './proactive.js'

export const METRICS_SCHEMA_VERSION = 1
export const MAX_METRICS_SESSIONS = 200
export const MAX_METRIC_COUNT = 1_000_000_000_000
export const HINT_CONVERSION_WINDOW = 3
export const ADOPTION_WINDOW = 3
export const MAX_PENDING_PER_AGENT = 200
export const MAX_EVIDENCE_FILES = 20
export const MAX_TOOL_NAME_LENGTH = 64
export const MAX_HINT_BUCKETS = 128

const SESSION_KEY = /^s-[0-9a-f]{12}$/
const FACADE_NAMES = new Set(FACADE_TOOLS)
const HINT_TRIGGERS = new Set(['grep', 'read', 'unknown'])
const HINT_REASON = /^[a-z][a-z0-9_]{0,31}$/
/** Tools exposed only when JCodeIndex runs in full profile (still jcode calls; no brief evidence envelope). */
export const FULL_PROFILE_TOOLS = Object.freeze([
  'list_modules', 'find_symbol', 'find_references', 'get_call_graph', 'search_code', 'get_file_info', 'search_config',
  'find_dependencies', 'health', 'find_implementations', 'find_overrides', 'find_usages', 'find_annotations',
  'find_by_annotation', 'find_api_routes', 'find_route', 'get_type_hierarchy', 'get_bean_dependencies',
  'get_bean_dependents', 'find_bean_sources', 'find_config_bindings', 'find_conditional_beans', 'trace_config_key',
  'audit_config_tree', 'complexity_report', 'detect_dead_code', 'find_circular_deps', 'find_related_tests', 'reindex',
  'index_status', 'search_symbols', 'get_code_metrics',
])
const FULL_PROFILE_NAMES = new Set(FULL_PROFILE_TOOLS)

/** Count facade and full-profile tools as jcode calls; foreign MCP tools (different server segment) stay ignored. */
export function normalizeJcodeCountName(raw) {
  const name = String(raw ?? '')
  if (!name) return null
  const parts = name.split('__')
  if (parts.length > 1 && parts[parts.length - 2] !== 'jcodeindex') return null
  const short = parts[parts.length - 1]
  return FACADE_NAMES.has(short) || FULL_PROFILE_NAMES.has(short) ? short : null
}

function bump(value) {
  const n = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
  return Math.min(MAX_METRIC_COUNT, n + 1)
}

function add(value, delta) {
  const n = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
  const d = Number.isFinite(delta) && delta > 0 ? Math.floor(delta) : 0
  return Math.min(MAX_METRIC_COUNT, n + d)
}

function cleanCount(value) {
  return Number.isFinite(value) && value > 0 ? Math.min(MAX_METRIC_COUNT, Math.floor(value)) : 0
}

function emptyAudits() {
  return { reportsGenerated: 0, reportsOpened: 0, auditsCompleted: 0, auditsFailed: 0 }
}

function emptySession(key, now) {
  return {
    session: key,
    firstSeenAt: now,
    lastSeenAt: now,
    toolProfile: 'core',
    toolLoading: 'eager',
    jcodeCalls: 0,
    jcodeTools: {},
    /** UTF-8 byte length of model-visible jcode tool result text (never the content itself). */
    jcodeBytes: 0,
    jcodeBytesByTool: {},
    summaryOnlyCalls: 0,
    native: { grep: 0, read: 0 },
    nativeFollowup: { grep: 0, read: 0 },
    hintsShown: 0,
    hintsConverted: 0,
    /** Bounded buckets: `triggerTool:facade:reason` -> { shown, converted }. */
    hintsByType: {},
    facadeCalls: 0,
    facadeErrors: 0,
    /** facadeErrors 的细分：参数错误（含 -32602 / IllegalArgumentException / PROJECT_REQUIRED）、服务端错误、超时。 */
    facadeParamErrors: 0,
    facadeServerErrors: 0,
    facadeTimeouts: 0,
    facadeNoEvidenceCalls: 0,
    adoptionEligible: 0,
    adoptionAdopted: 0,
  }
}

/** Stable, non-reversible session label; raw session ids and agent ids stay in memory only. */
export function sessionMetricKey(sessionId) {
  return `s-${createHash('sha256').update(String(sessionId)).digest('hex').slice(0, 12)}`
}

function sanitizeAudits(raw) {
  const audits = emptyAudits()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return audits
  for (const key of Object.keys(audits)) audits[key] = cleanCount(raw[key])
  return audits
}

function validHintBucketKey(key) {
  const parts = String(key).split(':')
  return parts.length === 3 && HINT_TRIGGERS.has(parts[0]) && FACADE_NAMES.has(parts[1])
    && (parts[2] === 'unknown' || HINT_REASON.test(parts[2]))
}

function sanitizeHintBuckets(raw, limits = {}) {
  const out = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  let remainingShown = cleanCount(limits.hintsShown)
  let remainingConverted = cleanCount(limits.hintsConverted)
  let count = 0
  for (const [key, value] of Object.entries(raw)) {
    if (count >= MAX_HINT_BUCKETS) break
    if (!validHintBucketKey(key) || !value || typeof value !== 'object' || Array.isArray(value)) continue
    let shown = cleanCount(value.shown)
    if (remainingShown != null) shown = Math.min(shown, remainingShown)
    if (shown <= 0) continue
    let converted = Math.min(shown, cleanCount(value.converted))
    if (remainingConverted != null) converted = Math.min(converted, remainingConverted)
    out[key] = { shown, converted }
    if (remainingShown != null) remainingShown -= shown
    if (remainingConverted != null) remainingConverted -= converted
    count += 1
  }
  return out
}

/** Stable bounded metadata key; never includes arguments, paths or source text. */
export function hintTypeKey(facade, meta = {}) {
  const trigger = shortToolName(meta.triggerTool)
  const normalizedTrigger = HINT_TRIGGERS.has(trigger) && trigger !== 'unknown' ? trigger : 'unknown'
  const reason = typeof meta.reason === 'string' ? meta.reason.trim().toLowerCase() : ''
  const normalizedReason = HINT_REASON.test(reason) ? reason : 'unknown'
  return `${normalizedTrigger}:${facade}:${normalizedReason}`
}

function copyHintBuckets(raw) {
  const out = {}
  for (const [key, value] of Object.entries(raw || {})) out[key] = { shown: value.shown, converted: value.converted }
  return out
}

function sanitizeSession(raw, fallbackNow) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !SESSION_KEY.test(String(raw.session))) return null
  const session = emptySession(raw.session, Number.isFinite(raw.firstSeenAt) ? raw.firstSeenAt : fallbackNow)
  session.lastSeenAt = Number.isFinite(raw.lastSeenAt) ? raw.lastSeenAt : session.firstSeenAt
  if (raw.toolProfile === 'core' || raw.toolProfile === 'full') session.toolProfile = raw.toolProfile
  if (raw.toolLoading === 'eager' || raw.toolLoading === 'on-demand') session.toolLoading = raw.toolLoading
  session.jcodeCalls = cleanCount(raw.jcodeCalls)
  if (raw.jcodeTools && typeof raw.jcodeTools === 'object' && !Array.isArray(raw.jcodeTools)) {
    for (const name of Object.keys(raw.jcodeTools)) {
      if (FACADE_NAMES.has(name) || FULL_PROFILE_NAMES.has(name)) session.jcodeTools[name] = cleanCount(raw.jcodeTools[name])
    }
  }
  session.jcodeBytes = cleanCount(raw.jcodeBytes)
  if (raw.jcodeBytesByTool && typeof raw.jcodeBytesByTool === 'object' && !Array.isArray(raw.jcodeBytesByTool)) {
    for (const name of Object.keys(raw.jcodeBytesByTool)) {
      if (FACADE_NAMES.has(name) || FULL_PROFILE_NAMES.has(name)) session.jcodeBytesByTool[name] = cleanCount(raw.jcodeBytesByTool[name])
    }
  }
  session.summaryOnlyCalls = cleanCount(raw.summaryOnlyCalls)
  if (raw.native && typeof raw.native === 'object') {
    session.native.grep = cleanCount(raw.native.grep)
    session.native.read = cleanCount(raw.native.read)
  }
  if (raw.nativeFollowup && typeof raw.nativeFollowup === 'object') {
    session.nativeFollowup.grep = Math.min(session.native.grep, cleanCount(raw.nativeFollowup.grep))
    session.nativeFollowup.read = Math.min(session.native.read, cleanCount(raw.nativeFollowup.read))
  }
  session.hintsShown = cleanCount(raw.hintsShown)
  session.hintsConverted = Math.min(session.hintsShown, cleanCount(raw.hintsConverted))
  session.hintsByType = sanitizeHintBuckets(raw.hintsByType, session)
  session.facadeCalls = cleanCount(raw.facadeCalls)
  session.facadeErrors = cleanCount(raw.facadeErrors)
  session.facadeParamErrors = cleanCount(raw.facadeParamErrors)
  session.facadeServerErrors = cleanCount(raw.facadeServerErrors)
  session.facadeTimeouts = cleanCount(raw.facadeTimeouts)
  session.facadeNoEvidenceCalls = cleanCount(raw.facadeNoEvidenceCalls)
  session.adoptionEligible = cleanCount(raw.adoptionEligible)
  session.adoptionAdopted = Math.min(session.adoptionEligible, cleanCount(raw.adoptionAdopted))
  return session
}

function shortToolName(raw) {
  const name = String(raw ?? '')
  const parts = name.split('__')
  return parts.length > 1 ? parts[parts.length - 1] : name
}

function isNativeReadName(raw) {
  const name = String(raw ?? '')
  if (name.startsWith('mcp__') || name.includes('__jcodeindex__')) return false
  return shortToolName(name) === 'read'
}

function isNativeGrepName(raw) {
  const name = String(raw ?? '')
  if (name.startsWith('mcp__') || name.includes('__jcodeindex__')) return false
  return shortToolName(name) === 'grep'
}

function isErrorResult(result) {
  return Boolean(result && typeof result === 'object' && (result.isError === true || result.error))
}

const FACADE_PARAM_ERROR_TEXT = /PROJECT_REQUIRED|IllegalArgumentException|InvalidArgumentException|Invalid params|missing (?:required )?(?:argument|parameter|field|project)|(?:invalid|unknown|unsupported|missing|required)\s+(?:argument|parameter|arguments|params)\b|参数(?:错误|无效|缺失|不合法)|缺少.{0,12}(?:参数|项目)|必须提供/i
const FACADE_TIMEOUT_TEXT = /\b(?:timeout|timed out|ETIMEDOUT|TimeoutError|AbortError)\b|超时/i
const FACADE_SERVER_ERROR_TEXT = /Internal error|Tool execution failed|NullPointerException|RuntimeException|IllegalStateException|\b(?:Error|Exception):/i

/**
 * 把一次 facade 错误结果归类为 'param' | 'server' | 'timeout' | 'unknown'。
 * - 参数错误：JSON-RPC -32602、Invalid params，以及核心旧式返回里的 PROJECT_REQUIRED / IllegalArgumentException（即使外层包着 -32603）。
 * - 超时：超时文本（不依赖 -32603 等错误码，因为传输层错误没有 JSON-RPC 码）。
 * - 服务端错误：JSON-RPC -32603 以及其他明确的内部错误文本。
 * - unknown：无法判定的错误，只计入 facadeErrors 总量。
 */
export function classifyFacadeError(result) {
  if (!isErrorResult(result)) return null
  const texts = []
  const codes = []
  const seen = new WeakSet()
  const addCode = (value) => {
    if (typeof value === 'number' && Number.isFinite(value)) codes.push(value)
    else if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) codes.push(Number(value.trim()))
  }
  const visit = (value, depth) => {
    if (value === null || value === undefined || depth > 5) return
    if (typeof value === 'string') {
      const trimmed = value.trim()
      if ((trimmed.startsWith('{') || trimmed.startsWith('[')) && trimmed.length <= 200_000) {
        try { visit(JSON.parse(trimmed), depth + 1); return } catch { /* plain text */ }
      }
      texts.push(value)
      return
    }
    if (typeof value !== 'object') return
    if (seen.has(value)) return
    seen.add(value)
    if (Array.isArray(value)) {
      for (const item of value.slice(0, 50)) visit(item, depth + 1)
      return
    }
    addCode(value.code)
    addCode(value.errorCode)
    addCode(value.error_code)
    addCode(value.jsonrpcCode)
    for (const key of ['error', 'message', 'text', 'content', 'value', 'structuredContent', 'structured_content', 'data', 'detail', 'details', 'reason']) {
      if (key in value) visit(value[key], depth + 1)
    }
  }
  visit(result, 0)
  const text = texts.join('\n').slice(0, 20_000)
  if (codes.includes(-32602) || /-32602\b/.test(text) || /Invalid params/i.test(text)) return 'param'
  if (FACADE_TIMEOUT_TEXT.test(text)) return 'timeout'
  if (FACADE_PARAM_ERROR_TEXT.test(text)) return 'param'
  if (codes.includes(-32603) || /-32603\b/.test(text) || FACADE_SERVER_ERROR_TEXT.test(text)) return 'server'
  return 'unknown'
}

/** Extract only file paths from brief envelope evidence; never copies lines or source text. */
export function extractEvidenceFiles(value) {
  let payload = value
  if (typeof payload === 'string') {
    const trimmed = payload.trim()
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return []
    try { payload = JSON.parse(trimmed) } catch { return [] }
  }
  if (!payload || typeof payload !== 'object') return []
  // DSH 的 MCP 适配层把工具结果规范化为 `{ content, structuredContent? }`；
  // facade 的 brief JSON 在 text content 里（部分服务可能直接给 structuredContent）。
  // 先解包这里，否则真实会话里 evidence 文件永远提取不到，adoptionEligible 恒为 0。
  if (!Array.isArray(payload.evidence)) {
    const candidates = []
    if (payload.structuredContent && typeof payload.structuredContent === 'object') candidates.push(payload.structuredContent)
    if (Array.isArray(payload.content)) {
      for (const block of payload.content) {
        if (block && block.type === 'text' && typeof block.text === 'string') candidates.push(block.text)
      }
    }
    for (const candidate of candidates) {
      const files = extractEvidenceFiles(candidate)
      if (files.length > 0) return files
    }
    return []
  }
  const evidence = Array.isArray(payload.evidence) ? payload.evidence : []
  const files = []
  const seen = new Set()
  for (const item of evidence) {
    const file = item && typeof item.file === 'string' ? item.file.trim() : ''
    if (!file) continue
    const bounded = file.slice(0, 1024)
    if (seen.has(bounded)) continue
    seen.add(bounded)
    files.push(bounded)
    if (files.length >= MAX_EVIDENCE_FILES) break
  }
  return files
}

/** Normalize a path for equality only (not persisted): resolve relative-to-root and case-fold drive paths. */
export function comparableMetricPath(file, root) {
  let value = String(file ?? '').trim().replace(/\\/g, '/')
  if (!value) return ''
  const base = String(root ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '')
  const absolute = /^[A-Za-z]:\//.test(value) || value.startsWith('/')
  if (!absolute && base) value = `${base}/${value.replace(/^\.\//, '')}`
  const drive = /^[A-Za-z]:\//.exec(value)
  const prefix = drive ? value.slice(0, drive[0].length) : value.startsWith('/') ? '/' : ''
  const rest = value.slice(prefix.length)
  const out = []
  for (const part of rest.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') { if (out.length > 0) out.pop(); continue }
    out.push(part)
  }
  const normalized = `${prefix}${out.join('/')}`
  return drive ? normalized.toLowerCase() : normalized
}

/**
 * Model-visible text of a tool result, reconstructed only in memory to measure its UTF-8 size.
 * The text is never persisted: only the byte count is kept in metrics.
 */
export function resultTextOf(result) {
  if (typeof result === 'string') return result
  if (!result || typeof result !== 'object') return ''
  const blocks = Array.isArray(result.content) ? result.content : []
  const texts = blocks.filter((block) => block && block.type === 'text' && typeof block.text === 'string').map((block) => block.text)
  if (texts.length > 0) return texts.join('\n')
  if (typeof result.text === 'string') return result.text
  if (typeof result.value === 'string') return result.value
  if (result.value !== undefined && result.value !== null) {
    try { return JSON.stringify(result.value) } catch { return '' }
  }
  return ''
}

export function utf8Bytes(text) {
  return Buffer.byteLength(String(text ?? ''), 'utf8')
}

export function argumentFlag(args, name) {
  let value = args
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { return false }
  }
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && value[name] === true)
}

export function createMetricsStore(options = {}) {
  const filePath = typeof options.filePath === 'string' && options.filePath ? options.filePath : ''
  const maxSessions = Number.isInteger(options.maxSessions) && options.maxSessions > 0
    ? Math.min(1000, options.maxSessions)
    : MAX_METRICS_SESSIONS
  const now = typeof options.now === 'function' ? options.now : Date.now
  let enabled = options.enabled !== false
  let sessions = new Map()
  let audits = emptyAudits()
  let runtime = new WeakMap()
  let persistError = ''

  function load() {
    sessions = new Map()
    audits = emptyAudits()
    if (!filePath || !existsSync(filePath)) return
    try {
      const raw = JSON.parse(readFileSync(filePath, 'utf8'))
      if (!raw || typeof raw !== 'object' || raw.schema_version !== METRICS_SCHEMA_VERSION) return
      audits = sanitizeAudits(raw.audits)
      const list = Array.isArray(raw.sessions) ? raw.sessions : []
      const parsed = list.map((item) => sanitizeSession(item, now())).filter(Boolean)
      parsed.sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      for (const session of parsed.slice(0, maxSessions)) sessions.set(session.session, session)
    } catch {
      sessions = new Map()
      audits = emptyAudits()
    }
  }

  function persistPayload() {
    return { schema_version: METRICS_SCHEMA_VERSION, audits: { ...audits }, sessions: [...sessions.values()] }
  }

  function save() {
    if (!enabled || !filePath) return
    try {
      mkdirSync(dirname(filePath), { recursive: true })
      const temp = `${filePath}.tmp-${process.pid}`
      writeFileSync(temp, `${JSON.stringify(persistPayload(), null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
      renameSync(temp, filePath)
      persistError = ''
    } catch (error) {
      persistError = error && error.message ? String(error.message) : String(error)
    }
  }

  load()

  function sessionKeyOf(agent, meta) {
    const raw = meta && meta.sessionId !== undefined
      ? meta.sessionId
      : agent && agent.session && agent.session.id !== undefined
        ? agent.session.id
        : agent && agent.id !== undefined ? agent.id : null
    if (raw === null || raw === undefined || raw === '') return ''
    return sessionMetricKey(raw)
  }

  function touchSession(agent, meta) {
    const key = sessionKeyOf(agent, meta)
    if (!key) return null
    const ts = now()
    let session = sessions.get(key)
    if (!session) {
      while (sessions.size >= maxSessions) {
        let oldestKey = null
        let oldestAt = Infinity
        for (const [candidateKey, candidate] of sessions) {
          if (candidate.lastSeenAt < oldestAt) { oldestAt = candidate.lastSeenAt; oldestKey = candidateKey }
        }
        if (oldestKey === null) break
        sessions.delete(oldestKey)
      }
      session = emptySession(key, ts)
      sessions.set(key, session)
    }
    session.lastSeenAt = ts
    if (meta && (meta.toolProfile === 'core' || meta.toolProfile === 'full')) session.toolProfile = meta.toolProfile
    if (meta && (meta.toolLoading === 'eager' || meta.toolLoading === 'on-demand')) session.toolLoading = meta.toolLoading
    return session
  }

  function runtimeOf(agent) {
    let state = runtime.get(agent)
    if (!state) {
      state = { round: 0, group: null, pendingHints: [], pendingAdoption: [], recentCalls: [] }
      runtime.set(agent, state)
    }
    return state
  }

  function advance(state, exec) {
    const group = exec.toolStep !== undefined && exec.toolStep !== null
      ? exec.toolStep
      : exec.rootCallId !== undefined && exec.rootCallId !== null
        ? exec.rootCallId
        : exec.callId !== undefined && exec.callId !== null ? exec.callId : null
    if (state.group === null && group !== null) {
      state.group = group
      state.round += 1
    } else if (group !== null && group !== state.group) {
      state.group = group
      state.round += 1
    } else if (group === null && state.group !== null) {
      state.group = null
      state.round += 1
    }
  }

  function prune(state) {
    state.pendingHints = state.pendingHints.filter((item) => item.expiresRound >= state.round)
    state.pendingAdoption = state.pendingAdoption.filter((item) => item.expiresRound >= state.round)
  }

  function boundedPush(list, item) {
    if (list.length >= MAX_PENDING_PER_AGENT) list.shift()
    list.push(item)
  }

  function pushRecentCall(state, kind) {
    state.recentCalls.push(kind)
    while (state.recentCalls.length > ADOPTION_WINDOW) state.recentCalls.shift()
  }

  /** Register a session/mode as soon as an agent is created (metadata only, no tool call yet). */
  function beginSession(input = {}) {
    if (!enabled) return null
    const meta = {
      sessionId: input.sessionId,
      toolProfile: input.toolProfile,
      toolLoading: input.toolLoading,
    }
    const session = input.sessionId !== undefined && input.sessionId !== null && input.sessionId !== ''
      ? touchSession(null, meta)
      : null
    if (session) save()
    return session ? { ...session } : null
  }

  /**
   * Observe one completed root-level tool call. meta: { tracked:boolean, root?:string, sessionId?, toolProfile?, toolLoading? }.
   * Native grep/read counts are added only when `tracked` is true (the agent's workspace is a tracked Java target).
   */
  function observe(exec, result, meta = {}) {
    if (!enabled || !exec || !exec.agent || typeof exec.name !== 'string') return null
    const facade = normalizeFacadeName(exec.name)
    const jcodeName = normalizeJcodeCountName(exec.name)
    const nativeRead = jcodeName ? false : isNativeReadName(exec.name)
    const nativeGrep = jcodeName ? false : isNativeGrepName(exec.name)
    if (!jcodeName && !nativeRead && !nativeGrep) return null
    if ((nativeRead || nativeGrep) && meta.tracked !== true) return null
    const session = touchSession(exec.agent, meta)
    if (!session) return null
    const state = runtimeOf(exec.agent)
    advance(state, exec)
    prune(state)

    if (jcodeName) {
      session.jcodeCalls = bump(session.jcodeCalls)
      session.jcodeTools[jcodeName] = bump(session.jcodeTools[jcodeName] || 0)
      const bytes = utf8Bytes(resultTextOf(result))
      session.jcodeBytes = add(session.jcodeBytes, bytes)
      session.jcodeBytesByTool[jcodeName] = add(session.jcodeBytesByTool[jcodeName] || 0, bytes)
      if (argumentFlag(exec.arguments, 'summary_only')) session.summaryOnlyCalls = bump(session.summaryOnlyCalls)
      pushRecentCall(state, 'jcode')
      if (!facade) {
        // Full-profile tool: counted as a jcode call, but it has no brief envelope/hints semantics.
        save()
        return { kind: 'jcode', tool: jcodeName }
      }
      session.facadeCalls = bump(session.facadeCalls)
      const errored = isErrorResult(result)
      if (errored) {
        session.facadeErrors = bump(session.facadeErrors)
        const errorKind = classifyFacadeError(result)
        if (errorKind === 'param') session.facadeParamErrors = bump(session.facadeParamErrors)
        else if (errorKind === 'server') session.facadeServerErrors = bump(session.facadeServerErrors)
        else if (errorKind === 'timeout') session.facadeTimeouts = bump(session.facadeTimeouts)
      }
      for (const pending of state.pendingHints) {
        if (!pending.converted && pending.facade === facade && state.round <= pending.expiresRound) {
          pending.converted = true
          session.hintsConverted = Math.min(session.hintsShown, bump(session.hintsConverted))
          const bucket = pending.typeKey ? session.hintsByType[pending.typeKey] : null
          if (bucket) bucket.converted = Math.min(bucket.shown, bump(bucket.converted))
        }
      }
      state.pendingHints = state.pendingHints.filter((pending) => !pending.converted && pending.expiresRound >= state.round)

      if (!errored) {
        const files = extractEvidenceFiles(result && typeof result === 'object' && 'value' in result ? result.value : result)
        if (files.length > 0) {
          const root = typeof meta.root === 'string' ? meta.root : agentRoot(exec.agent)
          const normalized = new Set(files.map((file) => comparableMetricPath(file, root)).filter(Boolean))
          if (normalized.size > 0) {
            session.adoptionEligible = bump(session.adoptionEligible)
            boundedPush(state.pendingAdoption, { files: normalized, expiresRound: state.round + ADOPTION_WINDOW, adopted: false })
          }
        } else {
          session.facadeNoEvidenceCalls = bump(session.facadeNoEvidenceCalls)
        }
      }
      save()
      return { kind: 'facade', facade }
    }

    const nativeName = nativeRead ? 'read' : 'grep'
    session.native[nativeName] = bump(session.native[nativeName] || 0)
    if (state.recentCalls.includes('jcode')) session.nativeFollowup[nativeName] = bump(session.nativeFollowup[nativeName] || 0)
    pushRecentCall(state, 'native')
    if (nativeRead && !isErrorResult(result)) {
      const args = exec.arguments && typeof exec.arguments === 'object' ? exec.arguments : {}
      const rawPath = args.file_path ?? args.path ?? args.file
      const root = typeof meta.root === 'string' ? meta.root : agentRoot(exec.agent)
      const normalizedPath = comparableMetricPath(rawPath, root)
      if (normalizedPath) {
        for (const pending of state.pendingAdoption) {
          if (!pending.adopted && pending.files.has(normalizedPath) && state.round <= pending.expiresRound) {
            pending.adopted = true
            session.adoptionAdopted = Math.min(session.adoptionEligible, bump(session.adoptionAdopted))
          }
        }
        state.pendingAdoption = state.pendingAdoption.filter((pending) => !pending.adopted && pending.expiresRound >= state.round)
      }
    }
    save()
    return { kind: 'native', tool: nativeName }
  }

  function agentRoot(agent) {
    try {
      const root = agent && agent.session && agent.session.header ? agent.session.header.cwd : ''
      return typeof root === 'string' ? root : ''
    } catch {
      return ''
    }
  }

  /** Record that a hint for `facade` was actually delivered on this (already observed) native call. */
  function recordHintShown(exec, facade, meta = {}) {
    if (!enabled || !exec || !exec.agent || !FACADE_NAMES.has(facade)) return false
    const session = touchSession(exec.agent, meta)
    if (!session) return false
    const state = runtimeOf(exec.agent)
    advance(state, exec)
    prune(state)
    session.hintsShown = bump(session.hintsShown)
    const typeKey = hintTypeKey(facade, meta)
    if (validHintBucketKey(typeKey)) {
      const existing = session.hintsByType[typeKey]
      if (existing) existing.shown = bump(existing.shown)
      else if (Object.keys(session.hintsByType).length < MAX_HINT_BUCKETS) session.hintsByType[typeKey] = { shown: 1, converted: 0 }
    }
    boundedPush(state.pendingHints, { facade, typeKey, expiresRound: state.round + HINT_CONVERSION_WINDOW, converted: false })
    save()
    return true
  }

  function forget(agent) {
    runtime.delete(agent)
  }

  function recordAuditGenerated(reportCount = 0) {
    if (!enabled) return
    audits.auditsCompleted = bump(audits.auditsCompleted)
    audits.reportsGenerated = add(audits.reportsGenerated, reportCount)
    save()
  }

  function recordAuditFailed() {
    if (!enabled) return
    audits.auditsFailed = bump(audits.auditsFailed)
    save()
  }

  function recordReportOpened() {
    if (!enabled) return
    audits.reportsOpened = bump(audits.reportsOpened)
    save()
  }

  function setEnabled(value) {
    enabled = value !== false
  }

  function clear() {
    sessions = new Map()
    audits = emptyAudits()
    runtime = new WeakMap()
    persistError = ''
    if (filePath) {
      try { rmSync(filePath, { force: true }) } catch { /* ignore */ }
    }
  }

  function totals() {
    const jcodeByTool = {}
    const jcodeBytesByTool = {}
    const native = { grep: 0, read: 0 }
    const nativeFollowup = { grep: 0, read: 0 }
    let jcodeCalls = 0
    let jcodeBytes = 0
    let summaryOnlyCalls = 0
    let hintsShown = 0
    let hintsConverted = 0
    let adoptionEligible = 0
    let adoptionAdopted = 0
    let facadeCalls = 0
    let facadeErrors = 0
    let facadeParamErrors = 0
    let facadeServerErrors = 0
    let facadeTimeouts = 0
    let facadeNoEvidenceCalls = 0
    let firstSeenAt = null
    let lastSeenAt = null
    const byMode = { eager: { sessions: 0, jcodeCalls: 0 }, 'on-demand': { sessions: 0, jcodeCalls: 0 } }
    const hintsByType = {}
    const byFacade = {}
    const byTrigger = {}
    const byReason = {}
    const addBucket = (target, name, bucket) => {
      if (!target[name]) target[name] = { shown: 0, converted: 0 }
      target[name].shown = add(target[name].shown, bucket.shown)
      target[name].converted = Math.min(target[name].shown, add(target[name].converted, bucket.converted))
    }
    for (const session of sessions.values()) {
      if (Number.isFinite(session.firstSeenAt) && (firstSeenAt == null || session.firstSeenAt < firstSeenAt)) firstSeenAt = session.firstSeenAt
      if (Number.isFinite(session.lastSeenAt) && (lastSeenAt == null || session.lastSeenAt > lastSeenAt)) lastSeenAt = session.lastSeenAt
      jcodeCalls = add(jcodeCalls, session.jcodeCalls)
      jcodeBytes = add(jcodeBytes, session.jcodeBytes)
      summaryOnlyCalls = add(summaryOnlyCalls, session.summaryOnlyCalls)
      hintsShown = add(hintsShown, session.hintsShown)
      hintsConverted = add(hintsConverted, session.hintsConverted)
      adoptionEligible = add(adoptionEligible, session.adoptionEligible)
      adoptionAdopted = add(adoptionAdopted, session.adoptionAdopted)
      facadeCalls = add(facadeCalls, session.facadeCalls)
      facadeErrors = add(facadeErrors, session.facadeErrors)
      facadeParamErrors = add(facadeParamErrors, session.facadeParamErrors)
      facadeServerErrors = add(facadeServerErrors, session.facadeServerErrors)
      facadeTimeouts = add(facadeTimeouts, session.facadeTimeouts)
      facadeNoEvidenceCalls = add(facadeNoEvidenceCalls, session.facadeNoEvidenceCalls)
      native.grep = add(native.grep, session.native.grep)
      native.read = add(native.read, session.native.read)
      nativeFollowup.grep = add(nativeFollowup.grep, session.nativeFollowup.grep)
      nativeFollowup.read = add(nativeFollowup.read, session.nativeFollowup.read)
      for (const name of Object.keys(session.jcodeTools)) jcodeByTool[name] = add(jcodeByTool[name] || 0, session.jcodeTools[name])
      for (const name of Object.keys(session.jcodeBytesByTool)) jcodeBytesByTool[name] = add(jcodeBytesByTool[name] || 0, session.jcodeBytesByTool[name])
      const mode = session.toolLoading === 'on-demand' ? 'on-demand' : 'eager'
      byMode[mode].sessions += 1
      byMode[mode].jcodeCalls = add(byMode[mode].jcodeCalls, session.jcodeCalls)
      for (const [key, bucket] of Object.entries(session.hintsByType || {})) {
        if (!validHintBucketKey(key) || !bucket) continue
        if (!hintsByType[key]) hintsByType[key] = { shown: 0, converted: 0 }
        hintsByType[key].shown = add(hintsByType[key].shown, bucket.shown)
        hintsByType[key].converted = Math.min(hintsByType[key].shown, add(hintsByType[key].converted, bucket.converted))
        const [trigger, facade, reason] = key.split(':')
        addBucket(byTrigger, trigger, bucket)
        addBucket(byFacade, facade, bucket)
        addBucket(byReason, reason, bucket)
      }
    }
    // —— 采用率派生视图（只由上面的计数器推导，不新增采集面、不存储代码内容） ——
    const nativeTotal = add(native.grep, native.read)
    const nativeFollowupTotal = add(nativeFollowup.grep, nativeFollowup.read)
    const observedToolCalls = add(jcodeCalls, nativeTotal)
    const toolUsage = Object.keys(jcodeByTool)
      .filter((name) => jcodeByTool[name] > 0)
      .map((name) => {
        const calls = jcodeByTool[name]
        const bytes = jcodeBytesByTool[name] || 0
        return {
          name,
          calls,
          bytes,
          callShare: jcodeCalls > 0 ? calls / jcodeCalls : null,
          bytesPerCall: calls > 0 ? bytes / calls : null,
          byteShare: jcodeBytes > 0 ? bytes / jcodeBytes : null,
        }
      })
      .sort((a, b) => b.calls - a.calls || b.bytes - a.bytes || a.name.localeCompare(b.name))
    return {
      sessions: sessions.size,
      jcodeCalls,
      jcodeByTool,
      jcodeBytes,
      jcodeBytesByTool,
      jcodeBytesPerCall: jcodeCalls > 0 ? jcodeBytes / jcodeCalls : null,
      summaryOnlyCalls,
      native,
      nativeFollowup,
      hintsShown,
      hintsConverted,
      hintsUnconverted: Math.max(0, hintsShown - hintsConverted),
      hintsByType,
      byFacade,
      byTrigger,
      byReason,
      facadeCalls,
      facadeErrors,
      facadeParamErrors,
      facadeServerErrors,
      facadeTimeouts,
      facadeNoEvidenceCalls,
      adoptionEligible,
      adoptionAdopted,
      hintConversionRate: hintsShown > 0 ? hintsConverted / hintsShown : null,
      adoptionRate: adoptionEligible > 0 ? adoptionAdopted / adoptionEligible : null,
      byMode,
      firstSeenAt,
      lastSeenAt,
      avgCallsPerSession: sessions.size > 0 ? jcodeCalls / sessions.size : null,
      nativeTotal,
      nativeFollowupTotal,
      observedToolCalls,
      // 索引工具占「已观测工具调用」的份额：分母 = JCodeIndex 调用 + 被追踪工作区的原生 grep/read。
      jcodeShare: observedToolCalls > 0 ? jcodeCalls / observedToolCalls : null,
      summaryOnlyRate: jcodeCalls > 0 ? summaryOnlyCalls / jcodeCalls : null,
      // 每次 JCodeIndex 调用后窗口内跟随的原生 grep/read 次数；偏高提示可能需要二次确认，不等于失败。
      nativeFollowupRate: jcodeCalls > 0 ? nativeFollowupTotal / jcodeCalls : null,
      toolUsage,
    }
  }

  function snapshot() {
    const list = [...sessions.values()]
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      .map((session) => ({
        session: session.session,
        firstSeenAt: session.firstSeenAt,
        lastSeenAt: session.lastSeenAt,
        toolProfile: session.toolProfile,
        toolLoading: session.toolLoading,
        jcodeCalls: session.jcodeCalls,
        jcodeTools: { ...session.jcodeTools },
        jcodeBytes: session.jcodeBytes,
        jcodeBytesByTool: { ...session.jcodeBytesByTool },
        summaryOnlyCalls: session.summaryOnlyCalls,
        native: { ...session.native },
        nativeFollowup: { ...session.nativeFollowup },
        hintsShown: session.hintsShown,
        hintsConverted: session.hintsConverted,
        hintsByType: copyHintBuckets(session.hintsByType),
        facadeCalls: session.facadeCalls,
        facadeErrors: session.facadeErrors,
        facadeParamErrors: session.facadeParamErrors,
        facadeServerErrors: session.facadeServerErrors,
        facadeTimeouts: session.facadeTimeouts,
        facadeNoEvidenceCalls: session.facadeNoEvidenceCalls,
        adoptionEligible: session.adoptionEligible,
        adoptionAdopted: session.adoptionAdopted,
      }))
    return {
      schema_version: METRICS_SCHEMA_VERSION,
      enabled,
      generated_at: new Date(now()).toISOString(),
      retention: { max_sessions: maxSessions, max_pending_per_agent: MAX_PENDING_PER_AGENT, window_turns: ADOPTION_WINDOW },
      totals: totals(),
      sessions: list,
      audits: { ...audits },
    }
  }

  return {
    get enabled() { return enabled },
    get persistError() { return persistError },
    beginSession, observe, recordHintShown, forget, recordAuditGenerated, recordAuditFailed, recordReportOpened,
    setEnabled, clear, snapshot, filePath,
  }
}
