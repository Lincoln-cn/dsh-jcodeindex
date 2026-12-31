import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  CONTROL_FILE,
  CORE_CONTROL_PROTOCOL,
  createCoreControlClient,
  isControlBusyError,
  isControlFallbackError,
  isControlOverloadedError,
  readControlMeta,
  waitForCoreOverview,
} from '../lib/core-client.js'

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-core-client-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function controlMeta(port, token = 'secret-token-value', extra = {}) {
  return { service: 'jcodeindex-control', protocol_version: 1, version: '2.2.0', host: '127.0.0.1', port, pid: 12345, token, started_at_ms: Date.now(), ...extra }
}

function writeMeta(dir, meta) {
  writeFileSync(join(dir, CONTROL_FILE), JSON.stringify(meta), 'utf8')
}

async function startCore(t, handler) {
  const server = createServer(handler)
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
  t.after(() => new Promise((resolve) => server.close(resolve)))
  return server.address().port
}

test('readControlMeta validates protocol, loopback address and token, and accepts a UTF-8 BOM', (t) => {
  const dir = tempDir(t)
  assert.throws(() => readControlMeta(dir), (error) => error.code === 'CONTROL_UNAVAILABLE')
  writeFileSync(join(dir, CONTROL_FILE), `\uFEFF${JSON.stringify(controlMeta(43210))}`, 'utf8')
  const meta = readControlMeta(dir)
  assert.equal(meta.host, '127.0.0.1')
  assert.equal(meta.port, 43210)
  assert.equal(meta.protocolVersion, CORE_CONTROL_PROTOCOL)
  assert.equal(meta.version, '2.2.0')
  for (const bad of [{ service: 'something-else' }, { protocol_version: 2 }, { host: '0.0.0.0' }, { port: 0 }, { token: '' }]) {
    writeMeta(dir, controlMeta(43210, 'secret-token-value', bad))
    assert.throws(() => readControlMeta(dir), (error) => error.code === 'CONTROL_INCOMPATIBLE')
  }
  writeFileSync(join(dir, CONTROL_FILE), '{ broken', 'utf8')
  assert.throws(() => readControlMeta(dir), (error) => error.code === 'CONTROL_UNAVAILABLE')
})

test('client sends bearer auth, encoded query and JSON bodies over real loopback HTTP and rediscovers per request', async (t) => {
  const dir = tempDir(t)
  const seen = []
  let currentToken = 'token-one'
  const port = await startCore(t, async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    seen.push({ method: req.method, url: req.url, authorization: req.headers.authorization, contentType: req.headers['content-type'], body: raw })
    if (req.headers.authorization !== `Bearer ${currentToken}`) {
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: 'unauthorized' }))
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: true, method: req.method, url: req.url }))
  })
  writeMeta(dir, controlMeta(port, 'token-one'))
  const client = createCoreControlClient()
  assert.deepEqual(await client.health(dir), { ok: true, method: 'GET', url: '/v1/health' })
  assert.deepEqual(await client.overview(dir), { ok: true, method: 'GET', url: '/v1/overview' })
  assert.deepEqual(await client.status(dir, { project: 'my project', job_id: 'job 7' }), { ok: true, method: 'GET', url: '/v1/status?project=my+project&job_id=job+7' })
  assert.deepEqual(await client.reindex(dir, { project: '样例项目' }), { ok: true, method: 'POST', url: '/v1/reindex' })
  assert.deepEqual(await client.reindex(dir), { ok: true, method: 'POST', url: '/v1/reindex' })
  assert.deepEqual(seen.map((entry) => [entry.method, entry.url]), [
    ['GET', '/v1/health'], ['GET', '/v1/overview'], ['GET', '/v1/status?project=my+project&job_id=job+7'], ['POST', '/v1/reindex'], ['POST', '/v1/reindex'],
  ])
  assert.deepEqual(JSON.parse(seen[3].body), { project: '样例项目' })
  assert.deepEqual(JSON.parse(seen[4].body), {})
  assert.ok(seen.every((entry) => entry.authorization === 'Bearer token-one'))

  currentToken = 'rotated-token-two'
  writeMeta(dir, controlMeta(port, currentToken))
  assert.equal((await client.health(dir)).ok, true)
  assert.equal(seen.at(-1).authorization, 'Bearer rotated-token-two')
})

test('client surfaces authentication, HTTP, malformed response, timeout and connection errors without leaking the token', async () => {
  const token = 'do-not-leak-this-token'
  const meta = controlMeta(5000, token)
  const readMeta = () => meta
  const response = (status, text) => async () => ({ ok: status >= 200 && status < 300, status, text: async () => text })
  const unauthorized = createCoreControlClient({ readMeta, fetchImpl: response(401, '{}') })
  await assert.rejects(unauthorized.health('/ignored'), (error) => error.code === 'CONTROL_UNAUTHORIZED' && !error.message.includes(token))
  const failed = createCoreControlClient({ readMeta, fetchImpl: response(503, JSON.stringify({ error: 'busy', message: 'retry later' })) })
  await assert.rejects(failed.health('/ignored'), (error) => error.code === 'CONTROL_HTTP' && error.message.includes('busy') && error.message.includes('retry later'))
  const malformed = createCoreControlClient({ readMeta, fetchImpl: response(200, 'not-json') })
  await assert.rejects(malformed.health('/ignored'), (error) => error.code === 'CONTROL_HTTP')
  const timedOut = createCoreControlClient({ readMeta, fetchImpl: async () => { const error = new Error(`timeout with ${token}`); error.name = 'TimeoutError'; throw error } })
  await assert.rejects(timedOut.health('/ignored'), (error) => error.code === 'CONTROL_TIMEOUT' && !error.message.includes(token))
  const refused = createCoreControlClient({ readMeta, fetchImpl: async () => { throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED 127.0.0.1:5000') }) } })
  await assert.rejects(refused.health('/ignored'), (error) => error.code === 'CONTROL_UNREACHABLE' && error.message.includes('ECONNREFUSED') && !error.message.includes(token))
})

test('only missing, unreachable or incompatible control planes allow legacy CLI fallback', () => {
  for (const code of ['CONTROL_UNAVAILABLE', 'CONTROL_UNREACHABLE', 'CONTROL_INCOMPATIBLE']) assert.equal(isControlFallbackError({ code }), true)
  for (const code of ['CONTROL_UNAUTHORIZED', 'CONTROL_HTTP', 'CONTROL_TIMEOUT', 'CONTROL_OVERLOADED', undefined]) assert.equal(isControlFallbackError({ code }), false)
  assert.equal(isControlFallbackError(null), false)
})

test('maintenance client posts checkpoint_truncate to the live core with optional project and bearer auth', async () => {
  const meta = controlMeta(5001, 'maintenance-token', { version: '2.5.0' })
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: JSON.parse(init.body) })
    return { ok: true, status: 200, text: async () => JSON.stringify({ project: 'alpha', status: 'done', reclaimed_bytes: 1024 }) }
  }
  const client = createCoreControlClient({ readMeta: () => meta, fetchImpl })
  const defaultResult = await client.maintenance('/ignored')
  assert.equal(defaultResult.status, 'done')
  await client.maintenance('/ignored', { project: 'alpha' })
  await client.maintenance('/ignored', { action: 'checkpoint_truncate', project: '样例' })
  assert.deepEqual(calls.map((call) => [call.method, call.url, call.body]), [
    ['POST', 'http://127.0.0.1:5001/v1/maintenance', { action: 'checkpoint_truncate' }],
    ['POST', 'http://127.0.0.1:5001/v1/maintenance', { action: 'checkpoint_truncate', project: 'alpha' }],
    ['POST', 'http://127.0.0.1:5001/v1/maintenance', { action: 'checkpoint_truncate', project: '样例' }],
  ])
  assert.ok(calls.every((call) => call.headers.authorization === 'Bearer maintenance-token'))
  assert.ok(calls.every((call) => call.headers['content-type'] === 'application/json'))
})

test('busy maintenance conflicts stay typed as CONTROL_BUSY and never trigger legacy CLI fallback', async () => {
  const meta = controlMeta(5002, 'busy-token', { version: '2.5.0' })
  const response = (status, payload) => async () => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(payload) })
  const busy = createCoreControlClient({ readMeta: () => meta, fetchImpl: response(409, { error: 'project_busy', status: 'busy', message: 'another writer is active' }) })
  await assert.rejects(busy.maintenance('/ignored', { project: 'alpha' }), (error) => {
    assert.equal(error.code, 'CONTROL_BUSY')
    assert.equal(error.httpStatus, 409)
    assert.equal(error.serviceCode, 'project_busy')
    assert.equal(error.busy, true)
    assert.equal(error.payload.status, 'busy')
    assert.equal(isControlBusyError(error), true)
    assert.equal(isControlFallbackError(error), false)
    return true
  })
  const denied = createCoreControlClient({ readMeta: () => meta, fetchImpl: response(503, { error: 'overloaded', message: 'try later' }) })
  await assert.rejects(denied.maintenance('/ignored'), (error) => {
    assert.equal(error.code, 'CONTROL_HTTP')
    assert.equal(error.busy, false)
    assert.equal(isControlBusyError(error), false)
    assert.equal(isControlFallbackError(error), false)
    return true
  })
  assert.equal(isControlBusyError({ httpStatus: 409 }), true)
  assert.equal(isControlBusyError({ serviceCode: 'project_busy' }), true)
  assert.equal(isControlBusyError({ busy: true }), true)
  assert.equal(isControlBusyError(null), false)
})

test('waitForCoreOverview retries transient control errors then returns the ready overview', async () => {
  let calls = 0
  const client = { async overview() { calls += 1; if (calls < 3) { const error = new Error('starting'); error.code = calls === 1 ? 'CONTROL_UNAVAILABLE' : 'CONTROL_UNREACHABLE'; throw error } return { service: { available: true }, revision: 9 } } }
  const overview = await waitForCoreOverview(client, '/ignored', { timeoutMs: 500, intervalMs: 7 })
  assert.deepEqual(overview, { service: { available: true }, revision: 9 })
  assert.equal(calls, 3)
  // Authentication errors from a live core must not be retried as if it were absent.
  calls = 0
  const denied = { async overview() { calls += 1; const error = new Error('denied'); error.code = 'CONTROL_UNAUTHORIZED'; throw error } }
  await assert.rejects(waitForCoreOverview(denied, '/ignored', { intervalMs: 1 }), (error) => error.code === 'CONTROL_UNAUTHORIZED')
  assert.equal(calls, 1)
  await assert.rejects(waitForCoreOverview({ async overview() { throw Object.assign(new Error('missing'), { code: 'CONTROL_UNAVAILABLE' }) } }, '/ignored', { timeoutMs: 12, intervalMs: 4 }), (error) => error.code === 'CONTROL_UNAVAILABLE')
})

test('503 control_timeout is a retryable control-plane overload, not unavailability or a second-writer conflict', async () => {
  const meta = controlMeta(5003, 'overload-token', { version: '3.9.1' })
  const payload = {
    error: 'control_timeout',
    timeout_ms: 3000,
    retryable: true,
    retry_after_ms: 500,
    message: '控制面只读查询超过 3000 ms 未完成（索引写入期间 SQLite 读锁可能被占用）；请稍后重试。',
  }
  const response = (status, body) => async () => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) })
  const overloaded = createCoreControlClient({ readMeta: () => meta, fetchImpl: response(503, payload) })
  await assert.rejects(overloaded.overview('/ignored'), (error) => {
    assert.equal(error.code, 'CONTROL_OVERLOADED')
    assert.equal(error.serviceCode, 'control_timeout')
    assert.equal(error.httpStatus, 503)
    assert.equal(error.retryable, true)
    assert.equal(error.retryAfterMs, 500)
    assert.equal(error.payload.timeout_ms, 3000)
    assert.equal(isControlOverloadedError(error), true)
    assert.equal(isControlFallbackError(error), false, '活着但繁忙的核心绝不能回退到第二个 CLI 索引进程')
    assert.equal(isControlBusyError(error), false, '过载不是 409 第二写入者冲突')
    assert.ok(!error.message.includes(meta.token))
    return true
  })
  // Older cores may omit retryable; control_timeout alone is still enough to classify overload.
  const legacyShape = createCoreControlClient({
    readMeta: () => meta,
    fetchImpl: response(503, { error: 'control_timeout', timeout_ms: 3000, message: '索引写入中' }),
  })
  await assert.rejects(legacyShape.overview('/ignored'), (error) => error.code === 'CONTROL_OVERLOADED' && error.retryable === true && error.retryAfterMs === undefined)
  assert.equal(isControlOverloadedError({ code: 'CONTROL_TIMEOUT' }), true)
  assert.equal(isControlOverloadedError({ code: 'CONTROL_HTTP' }), false)
  assert.equal(isControlOverloadedError(null), false)
})

test('waitForCoreOverview keeps polling through control-plane overload and client timeouts within its deadline', async () => {
  let calls = 0
  const client = {
    async overview() {
      calls += 1
      if (calls <= 3) {
        const overload = new Error('control_timeout：控制面只读查询超过 3000 ms 未完成')
        overload.code = calls === 2 ? 'CONTROL_TIMEOUT' : 'CONTROL_OVERLOADED'
        overload.httpStatus = 503
        throw overload
      }
      return { service: { available: true }, projects: [{ name: 'demo', state: 'indexing', indexing: true }] }
    },
  }
  const overview = await waitForCoreOverview(client, '/ignored', { timeoutMs: 500, intervalMs: 5 })
  assert.equal(calls, 4)
  assert.deepEqual(overview.projects[0], { name: 'demo', state: 'indexing', indexing: true })
})
