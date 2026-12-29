/**
 * Loopback client for JCodeIndex's own control plane.
 *
 * JCodeIndex 2.2+ writes `<data-dir>/control.json` when its MCP server starts.
 * The file contains the random loopback port and bearer token for this process
 * lifetime. We re-read it for every request, never cache credentials, and never
 * include the token in errors or logs.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const CORE_CONTROL_PROTOCOL = 1
export const CONTROL_FILE = 'control.json'

function fail(code, message, cause, details) {
  const error = new Error(message)
  error.code = code
  if (cause !== undefined) error.cause = cause
  if (details && typeof details === 'object') Object.assign(error, details)
  return error
}

function messageOf(error) {
  return error && typeof error.message === 'string' ? error.message : String(error)
}

/** Read and validate the discovery file. Never returns the token to callers other than request(). */
export function readControlMeta(dataDir) {
  const file = join(dataDir, CONTROL_FILE)
  let raw
  try {
    raw = readFileSync(file, 'utf8')
  } catch (error) {
    throw fail('CONTROL_UNAVAILABLE', `JCodeIndex 控制面尚未就绪（找不到 ${file}）。`, error)
  }
  let meta
  try {
    meta = JSON.parse(raw.replace(/^\uFEFF/, ''))
  } catch (error) {
    throw fail('CONTROL_UNAVAILABLE', `JCodeIndex 控制文件不是有效 JSON：${file}`, error)
  }
  if (!meta || typeof meta !== 'object' || meta.service !== 'jcodeindex-control') {
    throw fail('CONTROL_INCOMPATIBLE', 'control.json 不是 JCodeIndex 控制面发现文件。')
  }
  if (Number(meta.protocol_version) !== CORE_CONTROL_PROTOCOL) {
    throw fail('CONTROL_INCOMPATIBLE', `JCodeIndex 控制面协议版本不兼容：需要 ${CORE_CONTROL_PROTOCOL}，实际 ${meta.protocol_version}。`)
  }
  if (meta.host !== '127.0.0.1' || !Number.isInteger(meta.port) || meta.port < 1 || meta.port > 65535 || typeof meta.token !== 'string' || !meta.token) {
    throw fail('CONTROL_INCOMPATIBLE', 'control.json 缺少合法的本机端口或认证信息。')
  }
  return {
    service: meta.service,
    protocolVersion: Number(meta.protocol_version),
    version: typeof meta.version === 'string' ? meta.version : '',
    host: meta.host,
    port: meta.port,
    pid: meta.pid,
    token: meta.token,
    startedAt: meta.started_at,
    startedAtMs: meta.started_at_ms,
  }
}

/**
 * Create a small client. `fetchImpl` is injectable for tests; `readMeta` can
 * point at simulated restarts. A new client is not required after restart
 * because every request rediscovers the service from disk.
 */
export function createCoreControlClient(options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const timeoutMs = options.timeoutMs ?? 4000
  const readMeta = options.readMeta ?? readControlMeta

  async function request(dataDir, method, path, body) {
    if (typeof fetchImpl !== 'function') throw fail('CONTROL_UNAVAILABLE', '当前 Node 运行时没有 fetch。')
    const meta = readMeta(dataDir)
    if (typeof meta.token !== 'string' || !meta.token) throw fail('CONTROL_INCOMPATIBLE', '控制面凭据缺失。')
    const url = `http://${meta.host}:${meta.port}${path}`
    const init = {
      method,
      headers: {
        authorization: `Bearer ${meta.token}`,
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
    }
    let response
    try {
      response = await fetchImpl(url, init)
    } catch (error) {
      const name = error && error.name
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw fail('CONTROL_TIMEOUT', `访问 JCodeIndex 控制面超时（pid ${meta.pid ?? '?'}，${method} ${path}）。`, error)
      }
      throw fail('CONTROL_UNREACHABLE', `无法连接 JCodeIndex 控制面（pid ${meta.pid ?? '?'}）：${messageOf(error?.cause ?? error)}`, error)
    }
    let data = null
    const raw = await response.text().catch(() => '')
    if (raw) {
      try { data = JSON.parse(raw) } catch { data = null }
    }
    if (response.status === 401) {
      throw fail('CONTROL_UNAUTHORIZED', 'JCodeIndex 拒绝了控制请求（HTTP 401），控制凭据可能已轮换；请重试。')
    }
    if (!response.ok) {
      const detail = data && typeof data.error === 'string'
        ? `${data.error}${typeof data.message === 'string' && data.message ? `：${data.message}` : ''}`
        : `HTTP ${response.status}`
      const busy = response.status === 409 || (data && data.error === 'project_busy')
      // 503 control_timeout（或其显式 retryable 标记）表示控制面活着但只读查询暂时过载，
      // 与「控制面不可用」和普通 HTTP 错误区分开：调用方应等待恢复而不是重试重建索引。
      const overloaded = response.status === 503 && Boolean(data && (data.error === 'control_timeout' || data.retryable === true))
      const retryAfterMs = Number(data && data.retry_after_ms)
      const details = {
        httpStatus: response.status,
        serviceCode: data && typeof data.error === 'string' ? data.error : '',
        busy: Boolean(busy),
        ...(overloaded ? { overloaded: true, retryable: true } : {}),
        ...(Number.isFinite(retryAfterMs) && retryAfterMs >= 0 ? { retryAfterMs } : {}),
        ...(data && typeof data === 'object' ? { payload: data } : {}),
      }
      throw fail(busy ? 'CONTROL_BUSY' : overloaded ? 'CONTROL_OVERLOADED' : 'CONTROL_HTTP', `JCodeIndex 控制面请求失败：${detail}`, undefined, details)
    }
    if (!data || typeof data !== 'object') throw fail('CONTROL_HTTP', `JCodeIndex 控制面响应不是 JSON（${method} ${path}）。`)
    return data
  }

  return {
    request,
    health: (dataDir) => request(dataDir, 'GET', '/v1/health'),
    overview: (dataDir) => request(dataDir, 'GET', '/v1/overview'),
    status: (dataDir, options = {}) => {
      const query = new URLSearchParams()
      if (options.project) query.set('project', options.project)
      if (options.job_id) query.set('job_id', options.job_id)
      const suffix = query.toString()
      return request(dataDir, 'GET', `/v1/status${suffix ? `?${suffix}` : ''}`)
    },
    reindex: (dataDir, options = {}) => request(dataDir, 'POST', '/v1/reindex', options.project ? { project: options.project } : {}),
    refresh: (dataDir, options = {}) => request(dataDir, 'POST', '/v1/refresh', options.project ? { project: options.project } : {}),
    maintenance: (dataDir, options = {}) => {
      const body = { action: options.action || 'checkpoint_truncate' }
      if (options.project) body.project = options.project
      return request(dataDir, 'POST', '/v1/maintenance', body)
    },
  }
}

/**
 * Errors that mean this core has no reachable compatible control plane, so a
 * legacy CLI is the only way to run an explicit reindex. Authentication and
 * application errors are deliberately excluded: a 401 from a live core must
 * never start a second indexer process beside it.
 */
export function isControlFallbackError(error) {
  return Boolean(error && ['CONTROL_UNAVAILABLE', 'CONTROL_UNREACHABLE', 'CONTROL_INCOMPATIBLE'].includes(error.code))
}

/** A live core rejected a second writer. This is not a reason to fall back to a CLI process. */
export function isControlBusyError(error) {
  return Boolean(error && (error.code === 'CONTROL_BUSY' || error.httpStatus === 409 || error.serviceCode === 'project_busy' || error.busy === true))
}

/**
 * 控制面进程仍然存活，只是只读查询（/v1/overview、/v1/status）在索引写入期间超过服务端预算。
 * 这不是「控制面不可用」，也不是「需要重建索引」：调用方应等待或轮询恢复。
 */
export function isControlOverloadedError(error) {
  return Boolean(error && (error.code === 'CONTROL_OVERLOADED' || error.code === 'CONTROL_TIMEOUT'))
}

/** Wait for a newly registered MCP process to publish a usable control plane. */
export async function waitForCoreOverview(client, dataDir, options = {}) {
  const timeoutMs = options.timeoutMs ?? 12_000
  const intervalMs = options.intervalMs ?? 150
  const deadline = Date.now() + timeoutMs
  let lastError = null
  while (Date.now() <= deadline) {
    try {
      return await client.overview(dataDir)
    } catch (error) {
      lastError = error
      // 暂时过载（服务端 503 control_timeout / 客户端请求超时）也值得在启动预算内再试，
      // 但认证/协议错误仍应立即抛出。
      if (!isControlFallbackError(error) && !isControlOverloadedError(error)) throw error
      const remaining = deadline - Date.now()
      if (remaining <= 0) break
      await new Promise((resolve) => setTimeout(resolve, Math.min(intervalMs, remaining)))
    }
  }
  throw lastError ?? fail('CONTROL_UNAVAILABLE', '等待 JCodeIndex 控制面超时。')
}
