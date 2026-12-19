import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

import { createControlCenter, makeProjectName, normalizeConfig } from '../lib/index.js'

function setup(t, overrides = {}) {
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
    ...overrides,
  }
  const state = { edits: 0, raw, listeners: [], warnings: [] }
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
  const runtimeManager = overrides.runtimeManager ?? {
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
    probe: () => ({ ok: true, version: '21.0.7', major: 21, reason: '' }),
    probeNative: () => ({ ok: true, version: 'java-code-indexer v2.1.1', reason: '' }),
    runtimeManager,
  }
  const center = createControlCenter(ctx, raw, logger, options)
  return {
    dir, alpha, beta, gamma, raw, state, center, registry,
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
  assert.equal(result.version, '2.1.1')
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
  const again = await s.center.dispatch({ action: 'addWorkspace', path: s.alpha })
  assert.equal(again.changed, false)
  assert.equal(s.state.edits, 1, 'idempotent add does not write config')
  assert.equal((await s.center.dispatch({ action: 'membership', path: s.alpha })).tracked, true)
  const beta = await s.center.dispatch({ action: 'addWorkspace', path: s.beta, title: 'beta-service' })
  assert.equal(beta.changed, true)
  assert.deepEqual(s.raw.projects.map((project) => project.name), ['Alpha-服务', 'beta-service'])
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

test('reindex requires a tracked root and reports its jobs', async (t) => {
  const s = setup(t)
  await s.center.dispatch({ action: 'addWorkspace', path: s.alpha })
  await assert.rejects(() => s.center.dispatch({ action: 'reindex', path: s.beta }), /尚未加入 JCodeIndex/)
  assert.equal(s.center.jobs.size, 0)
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
