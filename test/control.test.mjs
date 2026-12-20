import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

import { createControlCenter, makeProjectName, normalizeConfig, resolveLaunchPlan } from '../lib/index.js'

function setup(t, overrides = {}) {
  const { spawn: customSpawn, probe: customProbe, probeNative: customProbeNative, runtimeManager: customRuntimeManager, ...rawOverrides } = overrides
  const dir = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-control-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const alpha = join(dir, 'alpha-service')
  const beta = join(dir, 'beta-service')
  const gamma = join(dir, 'gamma')
  for (const path of [alpha, beta, gamma]) mkdirSync(path)
  const raw = {
    ...normalizeConfig({
      projectRoot: '',
      projects: [],
      javaPath: join(dir, 'fake-java.exe'),
      runtimeMode: 'java',
      toolLoading: 'on-demand',
      env: { INDEXER_THREADS: '2' },
    }),
    ...rawOverrides,
  }
  const state = { edits: 0, raw, listeners: [], warnings: [] }
  const spawnCalls = []
  const spawn = customSpawn ?? ((command, args, options) => {
    const child = new EventEmitter()
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    child.pid = 40_000 + spawnCalls.length
    spawnCalls.push({ command, args, options, child })
    return child
  })
  const registry = [{ id: 'w-alpha', title: 'Alpha 服务', path: alpha }, { id: 'w-beta', title: 'Beta', path: beta }, { id: 'w-gamma', title: 'Gamma', path: gamma }]
  const ctx = {
    fiber: { entry: { id: 'include:dsh-jcodeindex' } },
    get(name) {
      if (name === 'configEditor') {
        return {
          async edit(entry, mutate) {
            assert.deepEqual(entry, ctx.fiber.entry)
            const incoming = structuredClone(normalizeConfig(raw))
            const next = mutate(incoming)
            assert.ok(next && typeof next === 'object')
            Object.assign(raw, normalizeConfig(next))
            state.edits += 1
            state.listeners.forEach((listener) => listener())
            return next
          },
        }
      }
      if (name === 'workspaceRegistry') return { list: () => registry }
      return undefined
    },
  }
  const logger = { info() {}, warn: (message) => state.warnings.push(String(message)), error() {} }
  let finishDownload
  let downloadStarted = 0
  let cancelled = 0
  const runtimeManager = customRuntimeManager ?? {
    snapshot: () => (state.downloading ? { phase: 'downloading', percent: 10, received: 3, total: 30 } : { phase: 'idle' }),
    start() {
      downloadStarted += 1
      state.downloading = true
      return new Promise((resolve) => { finishDownload = resolve })
    },
    cancel() { cancelled += 1; state.downloading = false; return true },
  }
  const options = {
    env: {}, cwd: dir, platform: process.platform, arch: process.arch, homeDir: dir, dshHome: join(dir, '.dsh'),
    probe: customProbe ?? (() => ({ ok: true, version: '21.0.7', major: 21, reason: '' })),
    probeNative: customProbeNative ?? (() => ({ ok: true, version: 'java-code-indexer v2.2.0', reason: '' })),
    spawn,
    runtimeManager,
    // These legacy CLI tests simulate a core without the HTTP control plane.
    controlReadyTimeoutMs: 1,
    coreClient: { overview: async () => { const error = new Error('control plane not present in CLI test'); error.code = 'CONTROL_UNAVAILABLE'; throw error } },
  }
  const center = createControlCenter(ctx, raw, logger, options)
  return {
    dir, alpha, beta, gamma, raw, state, center, registry, spawnCalls,
    download: {
      get started() { return downloadStarted },
      get cancelled() { return cancelled },
      finish: (value) => finishDownload(value),
    },
  }
}

test('makeProjectName makes safe unique-friendly names without losing CJK identifiers', () => {
  assert.equal(makeProjectName('Alpha 服务 / v2'), 'Alpha-服务-v2')
  assert.equal(makeProjectName('  *** '), 'project')
  assert.equal(makeProjectName(''), 'project')
  assert.equal(makeProjectName('订单服务'), '订单服务')
  assert.ok(makeProjectName('a'.repeat(100)).length <= 60)
})

test('dispatch status returns runtime, download and workspace list without throwing', async (t) => {
  const s = setup(t)
  const result = await s.center.dispatch({ action: 'status' })
  assert.equal(result.ok, true)
    assert.equal(result.version, '2.7.0')
  assert.equal(result.runtimeMode, 'java')
  assert.equal(result.runtime.active.kind, 'java')
  assert.deepEqual(result.download, { phase: 'idle' })
  assert.equal(result.workspaces.length, 3)
  assert.equal(result.workspaces.every((row) => row.inRegistry === true && row.tracked === false), true)
  assert.deepEqual(result.jobs, [])
})

test('addWorkspace saves explicit multi-project config, is idempotent, and lists registry rows', async (t) => {
  const s = setup(t)
  assert.deepEqual((await s.center.dispatch({ action: 'membership', path: s.alpha })).tracked, false)
  const added = await s.center.dispatch({ action: 'addWorkspace', path: s.alpha, title: 'Alpha 服务' })
  assert.equal(added.ok, true)
  assert.equal(added.changed, true)
  assert.equal(added.name, `Alpha-服务`)
  assert.deepEqual(s.raw.projects, [{ name: 'Alpha-服务', root: s.alpha }])
  assert.equal(s.raw.projectRoot, '')
  assert.equal(s.raw.env.INDEXER_THREADS, '2', 'unrelated volatile fields survive the config edit')
  assert.equal(s.state.edits, 1)
  assert.equal(added.indexStarted, true, '首次启用工作区也会自动启动后台索引')
  assert.equal(added.job.state, 'running')
  assert.equal(added.job.root, s.alpha)
  assert.equal(s.spawnCalls.length, 1)
  assert.equal(s.spawnCalls[0].command, s.raw.javaPath)
  assert.deepEqual(s.spawnCalls[0].args.slice(-3), ['--project-root', s.alpha, '--index'])
  assert.equal(s.spawnCalls[0].options.cwd, s.alpha)
  assert.equal(s.spawnCalls[0].options.env.INDEXER_THREADS, '2')
  const again = await s.center.dispatch({ action: 'addWorkspace', path: s.alpha })
  assert.equal(again.changed, false)
  assert.equal(s.state.edits, 1, 'idempotent add does not write config')
  assert.notEqual(again.indexStarted, true)
  assert.equal(s.spawnCalls.length, 1, '重复启用不会重复启动索引')
  assert.equal((await s.center.dispatch({ action: 'membership', path: s.alpha })).tracked, true)
  const beta = await s.center.dispatch({ action: 'addWorkspace', path: s.beta, title: 'beta-service' })
  assert.equal(beta.changed, true)
  assert.equal(beta.indexStarted, true)
  assert.deepEqual(s.raw.projects.map((project) => project.name), ['Alpha-服务', 'beta-service'])
  assert.equal(s.spawnCalls.length, 2)
  assert.equal(s.spawnCalls[1].options.cwd, s.beta)
  const status = await s.center.dispatch({ action: 'status' })
  const rows = Object.fromEntries(status.workspaces.map((row) => [basename(row.path), row]))
  assert.equal(rows['alpha-service'].tracked, true)
  assert.equal(rows['alpha-service'].name, 'Alpha-服务')
  assert.equal(rows['beta-service'].tracked, true)
  assert.equal(rows['gamma'].tracked, false)
})

test('addWorkspace promotes a legacy single project into multi mode and derives unique names', async (t) => {
  const s = setup(t)
  s.raw.projectRoot = s.alpha
  const result = await s.center.dispatch({ action: 'addWorkspace', path: s.beta })
  assert.equal(result.changed, true)
  assert.deepEqual(s.raw.projects.map((project) => project.name), ['alpha-service', 'beta-service'])
  assert.equal(s.raw.projectRoot, '')
  // A workspace title that collides with an existing project name gets a suffix.
  const gamma = await s.center.dispatch({ action: 'addWorkspace', path: s.gamma, title: 'beta-service' })
  assert.equal(gamma.name, 'beta-service-2')
})

test('removeWorkspace removes only the requested tracked root and final removal clears the list', async (t) => {
  const s = setup(t)
  await s.center.dispatch({ action: 'addWorkspace', path: s.alpha })
  await s.center.dispatch({ action: 'addWorkspace', path: s.beta })
  const removed = await s.center.dispatch({ action: 'removeWorkspace', path: s.alpha })
  assert.deepEqual(removed, { ok: true, changed: true })
  assert.deepEqual(s.raw.projects, [{ name: 'beta-service', root: s.beta }])
  const missing = await s.center.dispatch({ action: 'removeWorkspace', path: s.gamma })
  assert.deepEqual(missing, { ok: true, changed: false })
  assert.equal(s.state.edits, 3, 'two adds plus the one successful removal; missing removal does not write')
  await s.center.dispatch({ action: 'removeWorkspace', path: s.beta })
  assert.deepEqual(s.raw.projects, [])
  assert.equal(s.raw.projectRoot, '')
  assert.equal((await s.center.dispatch({ action: 'membership', path: s.beta })).tracked, false)
})

test('removeWorkspace clears a single project root', async (t) => {
  const s = setup(t)
  s.raw.projectRoot = s.alpha
  assert.equal((await s.center.dispatch({ action: 'membership', path: s.alpha })).kind, 'single')
  assert.deepEqual(await s.center.dispatch({ action: 'removeWorkspace', path: s.alpha }), { ok: true, changed: true })
  assert.equal(s.raw.projectRoot, '')
  assert.equal((await s.center.dispatch({ action: 'membership', path: s.alpha })).tracked, false)
})

test('addWorkspace rejects missing paths and unknown actions with readable errors', async (t) => {
  const s = setup(t)
  await assert.rejects(() => s.center.dispatch({ action: 'addWorkspace', path: join(s.dir, 'no-such-folder') }), /工作区目录不存在/)
  await assert.rejects(() => s.center.dispatch({ action: 'addWorkspace', path: '  ' }), /缺少工作区目录 path/)
  await assert.rejects(() => s.center.dispatch({ action: 'nope' }), /未知操作：nope/)
})

test('reindex requires a tracked root and reuses an auto-started job', async (t) => {
  const s = setup(t)
  const added = await s.center.dispatch({ action: 'addWorkspace', path: s.alpha })
  await assert.rejects(() => s.center.dispatch({ action: 'reindex', path: s.beta }), /尚未加入 JCodeIndex/)
  assert.equal(s.center.jobs.size, 1)
  assert.equal(s.spawnCalls.length, 1)
  const manual = await s.center.dispatch({ action: 'reindex', path: s.alpha })
  assert.equal(manual.ok, true)
  assert.equal(manual.jobs.length, 1)
  assert.equal(manual.jobs[0].id, added.job.id)
  assert.equal(s.spawnCalls.length, 1, '同一根目录已经在索引时不重复启动进程')
})

test('自动索引任务把 stdout/stderr 汇总到 status，并在进程退出后更新为成功或失败', async (t) => {
  const s = setup(t)
  const added = await s.center.dispatch({ action: 'addWorkspace', path: s.alpha })
  assert.equal(added.job.state, 'running')
  const child = s.spawnCalls[0].child
  child.stdout.emit('data', Buffer.from('索引文件 2/2\n'))
  child.stderr.emit('data', Buffer.from('warning: demo\n'))
  child.emit('close', 0)

  let status = await s.center.dispatch({ action: 'status' })
  assert.equal(status.jobs.length, 1)
  assert.equal(status.jobs[0].state, 'success')
  assert.equal(status.jobs[0].exitCode, 0)
  assert.match(status.jobs[0].output, /索引文件 2\/2/)
  assert.match(status.jobs[0].output, /warning: demo/)

  await s.center.dispatch({ action: 'addWorkspace', path: s.beta })
  const failing = s.spawnCalls[1].child
  failing.emit('close', 2)
  status = await s.center.dispatch({ action: 'status' })
  const betaJob = status.jobs.find((job) => job.root === s.beta)
  assert.equal(betaJob.state, 'error')
  assert.equal(betaJob.exitCode, 2)
  assert.match(betaJob.error, /退出码 2/)
})

test('新增工作区时即使没有可用运行时也保留配置，并报告自动索引未启动', async (t) => {
  const s = setup(t, { probe: () => ({ ok: false, version: '', major: 0, reason: 'No Java 21' }) })
  const added = await s.center.dispatch({ action: 'addWorkspace', path: s.alpha })
  assert.equal(added.ok, true)
  assert.equal(added.changed, true)
  assert.equal(added.name, 'alpha-service')
  assert.equal(added.indexStarted, false)
  assert.match(added.indexError, /Java|jindexer/i)
  assert.deepEqual(s.raw.projects, [{ name: 'alpha-service', root: s.alpha }])
  assert.equal(s.center.jobs.size, 0)
  assert.equal(s.spawnCalls.length, 0)
})

test('reconcileProjects 只自动索引新出现的根，移除后重新加入可再次索引', async (t) => {
  const s = setup(t)
  const runtimeProbe = () => ({ ok: true, version: '21.0.7', major: 21, reason: '' })
  const options = { env: {}, cwd: s.dir, platform: process.platform, arch: process.arch, homeDir: s.dir, dshHome: join(s.dir, '.dsh'), probe: runtimeProbe }
  // 单项目从 projectRoot 解析；先以初始解析结果为基线播种，再切换到多项目配置。
  s.raw.projectRoot = s.alpha
  let normalized = normalizeConfig(s.raw)
  let plan = resolveLaunchPlan(normalized, options)
  s.center.rememberPlan(plan)
  assert.equal(s.spawnCalls.length, 0, '基线项目不会仅因启动/重载就被自动索引')

  s.raw.projectRoot = ''
  s.raw.projects = [{ name: 'alpha', root: s.alpha }, { name: 'beta', root: s.beta }]
  normalized = normalizeConfig(s.raw)
  plan = resolveLaunchPlan(normalized, options)
  let outcome = await s.center.reconcileProjects(normalized, plan)
  assert.deepEqual(outcome.failed, [])
  assert.deepEqual(outcome.started.map((job) => job.root), [s.beta], 'alpha 已在基线中，只启动真正新增的 beta')
  assert.equal(s.spawnCalls.length, 1)
  outcome = await s.center.reconcileProjects(normalized, plan)
  assert.equal(outcome.started.length, 0)
  assert.equal(s.spawnCalls.length, 1)

  s.raw.projects = [{ name: 'beta', root: s.beta }]
  normalized = normalizeConfig(s.raw)
  plan = resolveLaunchPlan(normalized, options)
  await s.center.reconcileProjects(normalized, plan)
  s.raw.projects.push({ name: 'alpha', root: s.alpha })
  normalized = normalizeConfig(s.raw)
  plan = resolveLaunchPlan(normalized, options)
  outcome = await s.center.reconcileProjects(normalized, plan)
  assert.deepEqual(outcome.started.map((job) => job.root), [s.alpha], '移除后重新加入的目录再次触发索引')
  assert.equal(s.spawnCalls.length, 2)
})

test('downloadNative starts only on request, reports accepted progress and persists the native switch on success', async (t) => {
  const s = setup(t)
  assert.equal(s.download.started, 0)
  assert.deepEqual(await s.center.dispatch({ action: 'cancelDownload' }), { ok: true, cancelled: true })
  assert.equal(s.download.cancelled, 1)

  const accepted = await s.center.dispatch({ action: 'downloadNative' })
  assert.deepEqual(accepted, { ok: true, accepted: true, download: { phase: 'downloading', percent: 10, received: 3, total: 30 } })
  assert.equal(s.download.started, 1)
  assert.equal(s.raw.runtimeMode, 'java', 'runtime is not switched until the download reports done')
  s.download.finish({ phase: 'done', percent: 100 })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(s.raw.runtimeMode, 'native')
  assert.equal(s.raw.nativePath, '')
  assert.equal(s.state.edits, 1)
})

test('downloadNative failure does not switch runtime or crash the dispatch', async (t) => {
  const s = setup(t, {
    runtimeManager: {
      snapshot: () => ({ phase: 'error', message: 'boom' }),
      start: () => Promise.reject(new Error('boom')),
      cancel: () => false,
    },
  })
  const result = await s.center.dispatch({ action: 'downloadNative' })
  assert.equal(result.ok, true)
  assert.equal(result.accepted, true)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(s.raw.runtimeMode, 'java')
  assert.equal(s.state.edits, 0)
})
