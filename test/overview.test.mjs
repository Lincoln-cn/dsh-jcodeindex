import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import {
  corePresentationState, createControlCenter, deriveProjectState, inspectIndexStorage, normalizeConfig, normalizeCoreJob,
  normalizeCoreMaintenance, normalizeCoreReceipt, normalizeCoreStorage, readIndexStats,
} from '../lib/index.js'

function seedIndex(root, counts = {}) {
  const dir = join(root, '.jindexer')
  mkdirSync(dir, { recursive: true })
  const db = new DatabaseSync(join(dir, 'index.db'))
  db.exec('CREATE TABLE symbols (id INTEGER); CREATE TABLE file_meta (path TEXT, last_indexed_at INTEGER); CREATE TABLE chunks (id INTEGER); CREATE TABLE code_references (id INTEGER)')
  for (let i = 0; i < (counts.symbols ?? 0); i += 1) db.exec(`INSERT INTO symbols VALUES (${i})`)
  for (let i = 0; i < (counts.files ?? 0); i += 1) db.exec(`INSERT INTO file_meta VALUES ('f${i}.java', ${counts.lastIndexedAt ?? 1000})`)
  for (let i = 0; i < (counts.chunks ?? 0); i += 1) db.exec(`INSERT INTO chunks VALUES (${i})`)
  for (let i = 0; i < (counts.references ?? 0); i += 1) db.exec(`INSERT INTO code_references VALUES (${i})`)
  db.close()
  writeFileSync(join(dir, 'index.db-wal'), 'wal')
  writeFileSync(join(dir, 'index.db-shm'), 'shm')
  return dir
}

test('overview stats: missing, corrupt and real SQLite databases stay read-only and non-throwing', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-overview-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))

  const missing = join(root, 'missing')
  assert.deepEqual(inspectIndexStorage(missing), { exists: false, dbBytes: 0, walBytes: 0, shmBytes: 0, totalBytes: 0 })
  const none = await readIndexStats(missing)
  assert.equal(none.available, false)
  assert.match(none.reason, /不存在/)

  const corrupt = join(root, 'corrupt')
  mkdirSync(corrupt)
  writeFileSync(join(corrupt, 'index.db'), 'not a database')
  const broken = await readIndexStats(corrupt)
  assert.equal(broken.available, false)
  assert.equal(broken.symbols, 0)
  assert.ok(broken.reason.length > 0)

  const project = join(root, 'alpha')
  mkdirSync(project)
  const dir = seedIndex(project, { symbols: 3, files: 2, chunks: 4, references: 5, lastIndexedAt: 1797669037566 })
  const storage = inspectIndexStorage(dir)
  assert.equal(storage.exists, true)
  assert.ok(storage.dbBytes > 0)
  assert.equal(storage.walBytes, 3)
  assert.equal(storage.shmBytes, 3)
  assert.equal(storage.totalBytes, storage.dbBytes + 6)
  assert.deepEqual(await readIndexStats(dir), {
    available: true, symbols: 3, files: 2, chunks: 4, references: 5, lastIndexedAt: 1797669037566, reason: '',
  })
})

test('overview asks core /v1/refresh for a stale project and never forces full reindex', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-overview-refresh-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const alpha = join(root, 'alpha')
  mkdirSync(alpha)
  const raw = normalizeConfig({ runtimeMode: 'java', javaPath: join(root, 'fake-java.exe'), autoIndex: false, projects: [{ name: 'alpha', root: alpha }] })
  const calls = []
  const reindexed = []
  const coreOverview = {
    version: '3.4.2', mode: 'single', default_project: 'alpha',
    projects: [{ name: 'alpha', root: alpha, state: 'stale', detection: 'git_commit_and_mtime', symbols: 3, files: 2, chunks: 1, indexing: false }],
  }
  const reply = {
    status: 'accepted', decision: 'incremental_refresh', mode: 'incremental', trigger: 'control_refresh', changed_files: 1,
    job: { job_id: 'job-refresh-1', project: 'alpha', trigger: 'control_refresh', mode: 'incremental', status: 'running', phase: 'queued', current: 0, total: 0 },
    message: '已提交增量刷新任务，索引已在后台更新。',
  }
  const options = {
    env: {}, cwd: root, platform: process.platform, arch: process.arch, homeDir: root, dshHome: join(root, '.dsh'),
    probe: () => ({ ok: true, version: '21.0.7', major: 21, reason: '' }),
    runtimeManager: { snapshot: () => ({ phase: 'idle' }), start() {}, cancel() {} },
    spawn: () => { throw new Error('overview must not spawn a CLI process') },
    coreClient: {
      overview: async () => coreOverview,
      refresh: async (dataDir, requestOptions) => { calls.push([dataDir, requestOptions]); return reply },
      reindex: async () => { reindexed.push(1); return reply },
      status: async () => ({}),
    },
  }
  const center = createControlCenter({}, raw, null, options)
  t.after(() => center.dispose())
  const view = await center.dispatch({ action: 'overview' })
  assert.equal(view.ok, true)
  assert.equal(calls.length, 1, 'stale 项目应且仅应向核心申请一次策略刷新')
  assert.deepEqual(calls[0][1], { project: 'alpha' })
  assert.equal(reindexed.length, 0, '插件不得再直接调用强制全量的 reindex')
  const project = view.projects[0]
  assert.equal(project.state, 'indexing', JSON.stringify({ state: project.state, job: project.job, autoRepair: project.autoRepair }))
  assert.equal(project.job.id, 'job-refresh-1')
  assert.equal(project.job.state, 'running')
  assert.equal(project.autoRepair.status, 'accepted')
  assert.equal(project.autoRepair.decision, 'incremental_refresh')
  assert.equal(project.autoRepair.mode, 'incremental')
  assert.equal(project.autoRepair.jobId, 'job-refresh-1')
})

test('deriveProjectState gives running jobs priority and distinguishes empty, broken and missing indexes', () => {
  const ready = { available: true, symbols: 2, files: 1, chunks: 1, references: 1, lastIndexedAt: 10 }
  assert.equal(deriveProjectState({ storage: { exists: true }, stats: ready, job: { state: 'running' } }), 'indexing')
  assert.equal(deriveProjectState({ storage: { exists: true }, stats: ready, job: { state: 'error' } }), 'error')
  assert.equal(deriveProjectState({ storage: { exists: true }, stats: ready, job: { state: 'success' } }), 'ready')
  assert.equal(deriveProjectState({ storage: { exists: true }, stats: { ...ready, symbols: 0, files: 0, chunks: 0, references: 0, lastIndexedAt: null } }), 'empty')
  assert.equal(deriveProjectState({ storage: { exists: true }, stats: { available: false } }), 'error')
  assert.equal(deriveProjectState({ storage: { exists: false }, stats: { available: false } }), 'unindexed')
})

test('overview returns real statistics, jobs and workspaces, and survives a missing runtime', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-overview-center-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const alpha = join(root, 'alpha')
  const beta = join(root, 'beta')
  mkdirSync(alpha); mkdirSync(beta)
  seedIndex(alpha, { symbols: 7, files: 3, chunks: 9, references: 11, lastIndexedAt: 1797669037566 })
  const raw = normalizeConfig({ runtimeMode: 'java', javaPath: join(root, 'fake-java.exe'), projects: [{ name: 'alpha', root: alpha }, { name: 'beta', root: beta }] })
  const runtimeManager = { snapshot: () => ({ phase: 'idle' }), start() {}, cancel() {} }
  const options = {
    env: {}, cwd: root, platform: process.platform, arch: process.arch, homeDir: root, dshHome: join(root, '.dsh'),
    probe: () => ({ ok: true, version: '21.0.7', major: 21, reason: '' }), runtimeManager,
    spawn: () => { throw new Error('not used by overview') },
    controlReadyTimeoutMs: 1,
    coreClient: { overview: async () => { const error = new Error('core not installed in legacy fallback test'); error.code = 'CONTROL_UNAVAILABLE'; throw error } },
  }
  const center = createControlCenter({}, raw, null, options)
  t.after(() => center.dispose())
  const result = await center.dispatch({ action: 'overview' })
  assert.equal(result.ok, true)
  assert.equal(result.version, '3.4.2')
  assert.equal(result.runtimeReady, true)
  assert.equal(result.error, '')
  assert.equal(result.runtime.active.kind, 'java')
  assert.deepEqual(result.download, { phase: 'idle' })
  // 只有磁盘数据库、但实时控制面不可用：统计可读也绝不能冒充“已就绪”。
  assert.deepEqual(result.projects.map((p) => [p.name, p.state, p.stats.symbols, p.stats.files, p.stats.references]), [
    ['alpha', 'unavailable', 7, 3, 11],
    ['beta', 'unindexed', 0, 0, 0],
  ])
  assert.equal(result.service.available, false)
  assert.equal(result.projects[0].freshness, null)
  assert.equal(result.projects[0].serviceError.length > 0, true)
  assert.equal(result.projects[0].root, alpha)
  assert.equal(result.projects[0].job, null)
  assert.equal(result.projects[1].stats.available, false)

  const offline = createControlCenter({}, raw, null, { ...options, probe: () => ({ ok: false, version: '', major: 0, reason: '未找到 Java 21+' }) })
  const denied = await offline.dispatch({ action: 'overview' })
  assert.equal(denied.ok, true)
  assert.equal(denied.runtimeReady, false)
  assert.ok(denied.error.length > 0)
  assert.equal(denied.projects.length, 2)
})

test('core 2.5.0 normalizers preserve storage, maintenance receipts, triggers and job progress fields', () => {
  const receipt = {
    project: 'alpha', action: 'checkpoint_truncate', trigger: 'auto_reindex', status: 'done', busy: false,
    logFrames: 12, checkpointedFrames: 12, durationMs: 3,
    before: { dbBytes: 300000, walBytes: 12000, totalBytes: 312000 },
    after: { dbBytes: 300000, walBytes: 0, totalBytes: 300000 },
    reclaimedBytes: 12000, finishedAt: 1797672600000, message: '',
  }
  assert.deepEqual(normalizeCoreReceipt(receipt, { name: 'ignored-when-receipt-has-project' }), receipt)
  const partial = { ...receipt, project: '', status: 'partial', busy: true, message: 'database is busy', trigger: 'manual' }
  const named = normalizeCoreReceipt(partial, { name: 'beta' })
  assert.equal(named.project, 'beta')
  assert.equal(named.status, 'partial')
  assert.equal(named.busy, true)
  assert.equal(named.message, 'database is busy')
  assert.equal(named.trigger, 'manual')
  assert.equal(normalizeCoreReceipt(null), null)
  assert.equal(normalizeCoreReceipt({}, {}).reclaimedBytes, 0)
  assert.equal(normalizeCoreReceipt({}, {}).durationMs, null)

  assert.deepEqual(normalizeCoreMaintenance({ state: 'idle', last: receipt }, { name: 'alpha' }), { state: 'idle', last: receipt })
  assert.deepEqual(normalizeCoreMaintenance({ last: null }), { state: 'idle', last: null })
  assert.equal(normalizeCoreMaintenance(undefined), null)
  assert.equal(normalizeCoreMaintenance(null), null)

  const fallback = { exists: true, dbBytes: 100, walBytes: 10, shmBytes: 5, totalBytes: 115 }
  assert.deepEqual(normalizeCoreStorage({ dbBytes: 300000, walBytes: 12000, shmBytes: 32768, totalBytes: 344768, pageSize: 4096, pageCount: 80, freelistPages: 4, freeBytesEstimate: 16384 }, fallback), {
    exists: true, source: 'core', dbBytes: 300000, walBytes: 12000, shmBytes: 32768, totalBytes: 344768,
    pageSize: 4096, pageCount: 80, freelistPages: 4, freeBytesEstimate: 16384,
  })
  assert.deepEqual(normalizeCoreStorage(undefined, fallback), { ...fallback, source: 'disk' })
  assert.equal(normalizeCoreStorage({ dbBytes: 0, walBytes: 0, shmBytes: 0 }, { exists: false }).exists, false)

  const job = normalizeCoreJob({
    job_id: 'job-2.5', project: 'alpha', trigger: 'manual', status: 'succeeded', phase: 'completed_embedding',
    current: 1055, total: 1055, started_at: 100, finished_at: 250, duration_ms: 150,
    files_processed: 1055, files_updated: 12, symbols_count: 1706, message: '写入索引',
    maintenance: partial,
  }, { name: 'alpha', root: 'D:/alpha', key: 'd:/alpha' })
  assert.equal(job.state, 'success')
  assert.equal(job.backend, 'core')
  assert.equal(job.trigger, 'manual')
  assert.equal(job.phase, 'completed_embedding')
  assert.equal(job.current, 1055)
  assert.equal(job.total, 1055)
  assert.equal(job.filesUpdated, 12)
  assert.equal(job.symbolsCount, 1706)
  assert.equal(job.maintenance.status, 'partial')
  assert.equal(job.maintenance.trigger, 'manual')
  assert.equal(job.maintenance.busy, true)
  assert.equal(normalizeCoreJob({ state: 'running', started_at: 1 }, { root: 'D:/old' }).maintenance, null)
  // 旧核心没有 diagnostics 字段：归一化仍提供空数组，展示层无需额外判断。
  assert.deepEqual(job.warnings, [])
  assert.deepEqual(job.errors, [])
  assert.deepEqual(job.astUsagePendingFiles, [])
  // 2.6.3：warnings / Java 解析 errors / 待重试 AST 文件只作为诊断保留，状态仍是成功。
  const remarkJob = normalizeCoreJob({
    job_id: 'job-263', project: 'alpha', trigger: 'manual', status: 'succeeded', phase: 'done',
    current: 20, total: 20, started_at: 100, finished_at: 260, files_processed: 20, files_updated: 3,
    warnings: ['解析器提示', '  '], errors: ['src/Broken.java: 解析失败'],
    ast_usage_pending_files: ['src/Broken.java', 'src/Other.java'],
  }, { name: 'alpha', root: 'D:/alpha' })
  assert.equal(remarkJob.state, 'success')
  assert.equal(remarkJob.error, '')
  assert.deepEqual(remarkJob.warnings, ['解析器提示'])
  assert.deepEqual(remarkJob.errors, ['src/Broken.java: 解析失败'])
  assert.deepEqual(remarkJob.astUsagePendingFiles, ['src/Broken.java', 'src/Other.java'])
  const garbageJob = normalizeCoreJob({ status: 'succeeded', warnings: 'n/a', errors: [1], ast_usage_pending_files: {} })
  assert.deepEqual([garbageJob.warnings, garbageJob.errors, garbageJob.astUsagePendingFiles], [[], [], []])
})

test('overview trusts a live 2.5 core for freshness, scope, storage, maintenance and terminal job receipt', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-overview-250-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const alpha = join(root, 'alpha')
  const beta = join(root, 'beta')
  const gamma = join(root, 'gamma')
  mkdirSync(alpha); mkdirSync(beta); mkdirSync(gamma)
  seedIndex(alpha, { symbols: 7, files: 3, chunks: 9, references: 11, lastIndexedAt: 1797669037566 })
  const rawReceipt = {
    project: 'beta', action: 'checkpoint_truncate', trigger: 'auto_reindex', status: 'partial', busy: true,
    logFrames: 20, checkpointedFrames: 12, durationMs: 107,
    before: { dbBytes: 2048, walBytes: 1024, totalBytes: 3072 }, after: { dbBytes: 2048, walBytes: 333, totalBytes: 2381 },
    reclaimedBytes: 691, finishedAt: 1797672600000, message: 'database is busy; retry later',
  }
  const coreOverview = {
    version: '2.5.0', mode: 'multi', default_project: 'alpha',
    projects: [
      {
        name: 'alpha', root: alpha, state: 'fresh', detection: 'fresh', symbols: 7, files: 3, chunks: 9,
        last_indexed_at: 1797669037566, index_format_version: 3, indexing: false,
        scope_fingerprint: 'scope-v1:aaa', current_scope_fingerprint: 'scope-v1:aaa',
        storage: { dbBytes: 6246400, walBytes: 28872, shmBytes: 32768, totalBytes: 6308040, pageSize: 4096, pageCount: 1525, freelistPages: 12, freeBytesEstimate: 49152 },
        maintenance: { state: 'idle', last: { ...rawReceipt, project: 'alpha', trigger: 'manual', status: 'done', busy: false, reclaimedBytes: 28872, message: '' } },
        job: null,
      },
      {
        name: 'beta', root: beta, state: 'stale', detection: 'scope_changed', symbols: 10, files: 2, chunks: 3,
        last_indexed_at: 1797669000000, index_format_version: 3, indexing: false,
        scope_fingerprint: 'scope-v1:old', current_scope_fingerprint: 'scope-v1:new',
        storage: { dbBytes: 2048, walBytes: 333, shmBytes: 32768, totalBytes: 35149, pageSize: 4096, pageCount: 1, freelistPages: 0, freeBytesEstimate: 0 },
        maintenance: { state: 'idle', last: rawReceipt },
        job: { job_id: 'job-beta', project: 'beta', trigger: 'auto_reindex', status: 'succeeded', phase: 'completed', current: 20, total: 20, started_at: 100, finished_at: 207, duration_ms: 107, maintenance: rawReceipt },
      },
      {
        name: 'gamma', root: gamma, state: 'unknown', detection: 'config_error', symbols: 0, files: 0, chunks: 0,
        message: '扫描范围配置非法：include_patterns 必须是字符串列表；沿用上一次有效配置。',
        storage: { dbBytes: 0, walBytes: 0, shmBytes: 0, totalBytes: 0, pageSize: 4096, pageCount: 0, freelistPages: 0, freeBytesEstimate: 0 },
        maintenance: { state: 'idle', last: null }, job: null,
      },
    ],
  }
  const raw = normalizeConfig({ runtimeMode: 'java', javaPath: join(root, 'fake-java.exe'), projects: [{ name: 'alpha', root: alpha }, { name: 'beta', root: beta }, { name: 'gamma', root: gamma }] })
  const options = {
    env: {}, cwd: root, platform: process.platform, arch: process.arch, homeDir: root, dshHome: join(root, '.dsh'),
    probe: () => ({ ok: true, version: '21.0.7', major: 21, reason: '' }),
    runtimeManager: { snapshot: () => ({ phase: 'idle' }), start() {}, cancel() {} },
    spawn: () => { throw new Error('overview must not spawn a CLI process') },
    coreClient: { overview: async () => coreOverview },
  }
  const center = createControlCenter({}, raw, null, options)
  t.after(() => center.dispose())
  const view = await center.dispatch({ action: 'overview' })
  assert.equal(view.ok, true)
  assert.equal(view.version, '2.5.0')
  assert.equal(view.service.available, true)
  assert.equal(view.service.version, '2.5.0')
  assert.equal(view.service.mode, 'multi')
  assert.deepEqual(view.projects.map((project) => project.state), ['ready', 'stale', 'unknown'])

  const [a, b, g] = view.projects
  assert.equal(a.storage.source, 'core')
  assert.equal(a.storage.dbBytes, 6246400)
  assert.equal(a.storage.walBytes, 28872)
  assert.equal(a.storage.totalBytes, 6308040)
  assert.equal(a.storage.pageCount, 1525)
  assert.equal(a.storage.freelistPages, 12)
  assert.equal(a.storage.freeBytesEstimate, 49152)
  assert.equal(a.maintenance.state, 'idle')
  assert.equal(a.maintenance.last.status, 'done')
  assert.equal(a.maintenance.last.trigger, 'manual')
  assert.equal(a.freshness.detection, 'fresh')
  assert.equal(a.freshness.scopeFingerprint, 'scope-v1:aaa')
  assert.equal(a.stats.symbols, 7)
  assert.equal(a.job, null)

  assert.equal(b.maintenance.last.status, 'partial')
  assert.equal(b.maintenance.last.busy, true)
  assert.equal(b.maintenance.last.message, 'database is busy; retry later')
  assert.equal(b.job.state, 'success')
  assert.equal(b.job.maintenance.status, 'partial')
  assert.equal(b.job.maintenance.reclaimedBytes, 691)
  assert.equal(b.freshness.detection, 'scope_changed')
  assert.equal(b.freshness.scopeFingerprint, 'scope-v1:old')
  assert.equal(b.freshness.currentScopeFingerprint, 'scope-v1:new')

  assert.equal(g.freshness.detection, 'config_error')
  assert.match(g.freshness.reason, /扫描范围配置非法/)
  assert.match(g.stats.reason, /扫描范围配置非法/)
  assert.equal(g.maintenance.last, null)
})

test('checkpointWal routes to the live core only, targets the right project and never falls back to CLI', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-overview-maintenance-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const alpha = join(root, 'alpha')
  mkdirSync(alpha)
  seedIndex(alpha, { symbols: 1, files: 1 })
  const raw = normalizeConfig({ runtimeMode: 'java', javaPath: join(root, 'fake-java.exe'), projects: [{ name: 'alpha', root: alpha }] })
  const calls = []
  const receipt = { project: 'alpha', action: 'checkpoint_truncate', trigger: 'manual', status: 'done', busy: false, logFrames: 4, checkpointedFrames: 4, durationMs: 2, before: { dbBytes: 100, walBytes: 20, totalBytes: 120 }, after: { dbBytes: 100, walBytes: 0, totalBytes: 100 }, reclaimedBytes: 20, finishedAt: 123, message: '' }
  let failure = null
  const options = {
    env: {}, cwd: root, platform: process.platform, arch: process.arch, homeDir: root, dshHome: join(root, '.dsh'),
    probe: () => ({ ok: true, version: '21.0.7', major: 21, reason: '' }),
    runtimeManager: { snapshot: () => ({ phase: 'idle' }), start() {}, cancel() {} },
    spawn: () => { throw new Error('maintenance must never spawn a legacy jindexer') },
    controlReadyTimeoutMs: 20,
    coreClient: {
      overview: async (dataDir) => { calls.push(['overview', dataDir]); return { projects: [{ name: 'alpha', root: alpha }] } },
      maintenance: async (dataDir, options) => { calls.push(['maintenance', dataDir, options]); if (failure) throw failure; return receipt },
      reindex: async () => { throw new Error('checkpointWal must not reindex') },
    },
  }
  const center = createControlCenter({}, raw, null, options)
  t.after(() => center.dispose())
  const done = await center.dispatch({ action: 'checkpointWal', path: alpha })
  assert.equal(done.ok, true)
  assert.deepEqual(done.receipt, receipt)
  assert.equal(calls.length, 2)
  assert.equal(calls[0][0], 'overview')
  assert.equal(calls[1][0], 'maintenance')
  assert.deepEqual(calls[1][2], { action: 'checkpoint_truncate', project: 'alpha' })
  assert.equal(typeof calls[1][1], 'string')

  await assert.rejects(center.dispatch({ action: 'checkpointWal', path: join(root, 'not-tracked') }), /该目录尚未加入 JCodeIndex/)
  await assert.rejects(center.dispatch({ action: 'checkpointWal' }), /缺少要清理 WAL 的项目目录/)

  failure = Object.assign(new Error('JCodeIndex 控制面请求失败：project_busy：busy'), { code: 'CONTROL_BUSY', httpStatus: 409, serviceCode: 'project_busy', busy: true })
  await assert.rejects(center.dispatch({ action: 'checkpointWal', path: alpha }), (error) => {
    assert.equal(error.code, 'CONTROL_BUSY')
    assert.equal(error.busy, true)
    return true
  })
})

test('2.6.3 的 AST 用法证据元数据进入 overview freshness，证据不完整的项目绝不呈现为就绪', async (t) => {
  // 纯函数判定：元数据在顶层或 health 内、或仅 detection 标明不完整时，都按 stale 呈现；旧核心不受影响。
  assert.equal(corePresentationState({ state: 'fresh' }, null), 'ready')
  assert.equal(corePresentationState({ state: 'fresh', ast_usage_complete: false }, null), 'stale')
  assert.equal(corePresentationState({ state: 'fresh', health: { ast_usage_complete: false } }, null), 'stale')
  assert.equal(corePresentationState({ state: 'fresh', detection: 'ast_usage_incomplete' }, null), 'stale')
  assert.equal(corePresentationState({ state: 'fresh', health: { detection: 'ast_usage_missing' } }, null), 'stale')
  assert.equal(corePresentationState({ state: 'fresh', indexing: true, ast_usage_complete: false }, null), 'indexing')
  assert.equal(corePresentationState({ state: 'fresh', ast_usage_complete: null }, null), 'ready')

  const root = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-overview-263-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dirs = {}
  for (const name of ['ok', 'missing', 'pending', 'indexing']) {
    dirs[name] = join(root, name)
    mkdirSync(dirs[name])
  }
  const base = (name, extra) => ({
    name, root: dirs[name], state: 'fresh', detection: 'fresh', indexing: false, symbols: 5, files: 2, chunks: 7,
    index_format_version: 4, ast_usage_version: '1', ast_usage_expected_version: '1', ast_usage_complete: true,
    ast_usage_pending_files: 0, ast_usage_pending_sample: [], ...extra,
  })
  const pendingJob = {
    job_id: 'job-pending', project: 'pending', trigger: 'manual', status: 'succeeded', phase: 'done',
    current: 20, total: 20, started_at: 100, finished_at: 260, files_processed: 20, files_updated: 3, symbols_count: 5,
    errors: ['src/Broken.java: 解析失败'], warnings: ['解析器提示'], ast_usage_pending_files: ['src/Broken.java'],
  }
  const coreOverview = {
    version: '2.9.0', mode: 'multi', default_project: 'ok',
    projects: [
      base('ok', {}),
      base('missing', { state: 'stale', detection: 'ast_usage_missing', ast_usage_version: null, ast_usage_complete: false, ast_usage_pending_files: null, notice: '缺少 AST 用法证据，请重建索引' }),
      base('pending', { state: 'stale', detection: 'ast_usage_incomplete', ast_usage_complete: false, ast_usage_pending_files: 1, ast_usage_pending_sample: ['src/Broken.java'], notice: '有 1 个 Java 文件 AST 用法提取失败', job: pendingJob }),
      base('indexing', { indexing: true, ast_usage_complete: false, ast_usage_pending_files: null, job: { ...pendingJob, job_id: 'job-running', status: 'running', started_at: 300, finished_at: null, errors: [], warnings: [], ast_usage_pending_files: [] } }),
    ],
  }
  const raw = normalizeConfig({
    runtimeMode: 'java', javaPath: join(root, 'fake-java.exe'),
    projects: ['ok', 'missing', 'pending', 'indexing'].map((name) => ({ name, root: dirs[name] })),
  })
  const options = {
    env: {}, cwd: root, platform: process.platform, arch: process.arch, homeDir: root, dshHome: join(root, '.dsh'),
    probe: () => ({ ok: true, version: '21.0.7', major: 21, reason: '' }),
    runtimeManager: { snapshot: () => ({ phase: 'idle' }), start() {}, cancel() {} },
    spawn: () => { throw new Error('overview must not spawn a CLI process') },
    coreClient: { overview: async () => coreOverview },
  }
  const center = createControlCenter({}, raw, null, options)
  t.after(() => center.dispose())
  const view = await center.dispatch({ action: 'overview' })
  assert.equal(view.ok, true)
  assert.equal(view.version, '2.9.0')
  assert.deepEqual(view.projects.map((project) => project.state), ['ready', 'stale', 'stale', 'indexing'])

  const [okProject, missingProject, pendingProject, indexingProject] = view.projects
  assert.equal(okProject.freshness.detection, 'fresh')
  assert.equal(okProject.freshness.astUsageVersion, '1')
  assert.equal(okProject.freshness.astUsageExpectedVersion, '1')
  assert.equal(okProject.freshness.astUsageComplete, true)
  assert.equal(okProject.freshness.astUsagePendingFiles, 0)
  assert.deepEqual(okProject.freshness.astUsagePendingSample, [])
  assert.equal(okProject.job, null)

  assert.equal(missingProject.freshness.detection, 'ast_usage_missing')
  assert.equal(missingProject.freshness.astUsageVersion, null)
  assert.equal(missingProject.freshness.astUsageExpectedVersion, '1')
  assert.equal(missingProject.freshness.astUsageComplete, false)
  assert.equal(missingProject.freshness.astUsagePendingFiles, null)
  assert.deepEqual(missingProject.freshness.astUsagePendingSample, [])
  assert.match(missingProject.freshness.reason, /AST 用法证据/)

  assert.equal(pendingProject.freshness.detection, 'ast_usage_incomplete')
  assert.equal(pendingProject.freshness.astUsageComplete, false)
  assert.equal(pendingProject.freshness.astUsagePendingFiles, 1)
  assert.deepEqual(pendingProject.freshness.astUsagePendingSample, ['src/Broken.java'])
  assert.match(pendingProject.freshness.reason, /AST 用法提取失败/)
  // 成功但有告警/待重试：job 仍是 success，诊断字段完整透传给面板。
  assert.equal(pendingProject.job.state, 'success')
  assert.equal(pendingProject.job.error, '')
  assert.deepEqual(pendingProject.job.warnings, ['解析器提示'])
  assert.deepEqual(pendingProject.job.errors, ['src/Broken.java: 解析失败'])
  assert.deepEqual(pendingProject.job.astUsagePendingFiles, ['src/Broken.java'])

  // 后台索引进行中：即使 AST 元数据暂不完整也呈现“索引中”，不判失败。
  assert.equal(indexingProject.state, 'indexing')
  assert.equal(indexingProject.job.state, 'running')
})

test('2.7.0 的工作区摘要、脏文件计数与核心提交行进入 overview freshness，并透传 worktree_changed 过期判定', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-overview-270-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dirs = {}
  for (const name of ['top', 'health']) {
    dirs[name] = join(root, name)
    mkdirSync(dirs[name])
  }
  const base = (name, extra) => ({
    name, root: dirs[name], state: 'fresh', detection: 'git_commit_and_mtime', indexing: false, symbols: 5, files: 2, chunks: 7,
    index_format_version: 4, ast_usage_version: '1', ast_usage_expected_version: '1', ast_usage_complete: true,
    ast_usage_pending_files: 0, ast_usage_pending_sample: [], ...extra,
  })
  const coreOverview = {
    version: '2.9.0', mode: 'multi', default_project: 'top',
    projects: [
      // index_status 顶层直接带工作区字段（git 工作区）。
      base('top', {
        index_worktree_digest: 'aaaa1111', current_worktree_digest: 'bbbb2222',
        indexed_worktree_dirty_files: 1, current_worktree_dirty_files: 3,
        index_commit_line: ' 索引对应提交 abc1234（脏文件 1 个/摘要 aaaa1111） vs 当前 HEAD def5678（脏文件 3 个/摘要 bbbb2222） ',
      }),
      // health.project_stats[] 只在 health 对象里给出这些字段；detection=worktree_changed 表示脏摘要已偏离。
      base('health', {
        state: 'stale', detection: 'worktree_changed',
        health: {
          index_worktree_digest: 'cccc3333', current_worktree_digest: 'dddd4444',
          indexed_worktree_dirty_files: 4, current_worktree_dirty_files: 6,
          index_commit_line: '索引对应提交 abc1234（脏文件 4 个/摘要 cccc3333） vs 当前 HEAD def5678（脏文件 6 个/摘要 dddd4444）',
          message: '工作区有未入索引的改动',
        },
        notice: '工作区摘要变化，请重建索引',
      }),
    ],
  }
  const raw = normalizeConfig({
    runtimeMode: 'java', javaPath: join(root, 'fake-java.exe'),
    projects: ['top', 'health'].map((name) => ({ name, root: dirs[name] })),
  })
  const options = {
    env: {}, cwd: root, platform: process.platform, arch: process.arch, homeDir: root, dshHome: join(root, '.dsh'),
    probe: () => ({ ok: true, version: '21.0.7', major: 21, reason: '' }),
    runtimeManager: { snapshot: () => ({ phase: 'idle' }), start() {}, cancel() {} },
    spawn: () => { throw new Error('overview must not spawn a CLI process') },
    coreClient: { overview: async () => coreOverview },
  }
  const center = createControlCenter({}, raw, null, options)
  t.after(() => center.dispose())
  const view = await center.dispatch({ action: 'overview' })
  assert.equal(view.ok, true)
  assert.equal(view.version, '2.9.0')
  assert.deepEqual(view.projects.map((project) => project.state), ['ready', 'stale'])

  const [topProject, healthProject] = view.projects
  const top = topProject.freshness
  assert.equal(top.indexWorktreeDigest, 'aaaa1111')
  assert.equal(top.currentWorktreeDigest, 'bbbb2222')
  assert.equal(top.indexedWorktreeDirtyFiles, 1)
  assert.equal(top.currentWorktreeDirtyFiles, 3)
  assert.equal(top.commitLine, '索引对应提交 abc1234（脏文件 1 个/摘要 aaaa1111） vs 当前 HEAD def5678（脏文件 3 个/摘要 bbbb2222）')
  assert.equal(top.detection, 'git_commit_and_mtime')

  const health = healthProject.freshness
  assert.equal(healthProject.state, 'stale')
  assert.equal(health.detection, 'worktree_changed')
  assert.equal(health.indexWorktreeDigest, 'cccc3333')
  assert.equal(health.currentWorktreeDigest, 'dddd4444')
  assert.equal(health.indexedWorktreeDirtyFiles, 4)
  assert.equal(health.currentWorktreeDirtyFiles, 6)
  assert.match(health.commitLine, /脏文件 4 个\/摘要 cccc3333.*脏文件 6 个\/摘要 dddd4444/)
  assert.match(health.reason, /工作区有未入索引的改动/)

})

function staleCoreProject(name, root, extra = {}) {
  return {
    name, root: join(root, name), state: 'stale', detection: 'git_commit_and_mtime', symbols: 3, files: 2, chunks: 1, indexing: false, ...extra,
  }
}

function makeRefreshCenter(t, root, names, { now, refresh, projects }) {
  const raw = normalizeConfig({
    runtimeMode: 'java', javaPath: join(root, 'fake-java.exe'), autoIndex: false,
    projects: names.map((name) => ({ name, root: join(root, name) })),
  })
  for (const name of names) mkdirSync(join(root, name), { recursive: true })
  const calls = []
  let reindexed = 0
  const options = {
    env: {}, cwd: root, platform: process.platform, arch: process.arch, homeDir: root, dshHome: join(root, '.dsh'), now,
    probe: () => ({ ok: true, version: '21.0.7', major: 21, reason: '' }),
    runtimeManager: { snapshot: () => ({ phase: 'idle' }), start() {}, cancel() {} },
    spawn: () => { throw new Error('overview must not spawn a CLI process') },
    coreClient: {
      overview: async () => ({ version: '3.4.2', mode: 'multi', default_project: names[0], projects: typeof projects === 'function' ? projects() : projects }),
      refresh: async (dataDir, requestOptions) => { calls.push([dataDir, requestOptions]); return refresh(calls.length, requestOptions) },
      reindex: async () => { reindexed += 1; throw new Error('overview must not force /v1/reindex') },
      status: async () => ({}),
    },
  }
  const center = createControlCenter({}, raw, null, options)
  t.after(() => center.dispose())
  return { center, calls, reindexed: () => reindexed }
}

test('overview shows core cooldown as a non-error decision and asks again only after retry_after_ms', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-overview-cooldown-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  let clock = 1_000_000
  let reply = {
    status: 'cooldown', decision: 'cooldown', trigger: 'control_refresh', retry_after_ms: 15000,
    message: '刷新冷却中，稍后再试。',
  }
  const h = makeRefreshCenter(t, root, ['alpha'], { now: () => clock, refresh: () => reply, projects: () => [staleCoreProject('alpha', root)] })

  let view = await h.center.dispatch({ action: 'overview' })
  assert.equal(h.calls.length, 1)
  assert.deepEqual(h.calls[0][1], { project: 'alpha' })
  let project = view.projects[0]
  assert.equal(project.state, 'stale')
  assert.equal(project.job, null)
  assert.equal(project.autoRepair.status, 'cooldown')
  assert.equal(project.autoRepair.retryAfterMs, 15000)
  assert.equal(project.autoRepair.retryAt, clock + 15000)
  assert.equal(project.autoRepair.decision, 'cooldown')
  assert.equal(project.autoRepair.trigger, 'control_refresh')
  assert.equal(project.autoRepair.message, '刷新冷却中，稍后再试。')
  assert.equal('error' in project.autoRepair, false, 'cooldown 不是失败，不能写成 error 状态')
  assert.equal(project.error, '')

  // 面板下一次轮询：仍在冷却窗口内，不得再请求核心，也不能把状态改坏。
  view = await h.center.dispatch({ action: 'overview' })
  assert.equal(h.calls.length, 1, '冷却期间面板轮询不得再次请求 /v1/refresh')
  project = view.projects[0]
  assert.equal(project.state, 'stale')
  assert.equal(project.job, null)
  assert.equal(project.autoRepair.status, 'cooldown')
  assert.equal(project.autoRepair.retryAt, clock + 15000)
  assert.equal(project.autoRepair.requestedAt, 1_000_000)

  clock += 14999
  await h.center.dispatch({ action: 'overview' })
  assert.equal(h.calls.length, 1, 'retry_after_ms 未到期前不得重试')

  // 到核心给出的 retry_after_ms 后才再问一次；是否接受仍由核心决定。
  clock += 1
  reply = {
    status: 'accepted', decision: 'incremental_refresh', mode: 'incremental', trigger: 'control_refresh', changed_files: 1,
    job: { job_id: 'job-after-cooldown', project: 'alpha', trigger: 'control_refresh', status: 'running', phase: 'queued' },
  }
  view = await h.center.dispatch({ action: 'overview' })
  assert.equal(h.calls.length, 2)
  project = view.projects[0]
  assert.equal(project.state, 'indexing')
  assert.equal(project.job.id, 'job-after-cooldown')
  assert.equal(project.job.trigger, 'control_refresh')
  assert.equal(project.autoRepair.status, 'accepted')
  assert.equal(project.autoRepair.mode, 'incremental')
  assert.equal(project.autoRepair.changedFiles, 1)
  assert.equal(project.autoRepair.jobId, 'job-after-cooldown')
  assert.equal(project.autoRepair.retryAt, null)
  assert.equal(h.reindexed(), 0)
})

test('overview shows disabled as a stable non-error decision and hands the project back to core once its state changes', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-overview-disabled-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const oldJob = { job_id: 'job-old', project: 'alpha', trigger: 'auto_reindex', status: 'succeeded', phase: 'done' }
  let coreProjects = [staleCoreProject('alpha', root, { job: oldJob })]
  let reply = {
    status: 'disabled', decision: 'auto_refresh_disabled', trigger: 'control_refresh',
    message: '核心配置 auto_refresh=false，未排队自动刷新。',
  }
  const h = makeRefreshCenter(t, root, ['alpha'], { now: () => 1_000_000, refresh: () => reply, projects: () => coreProjects })

  let view = await h.center.dispatch({ action: 'overview' })
  assert.equal(h.calls.length, 1)
  let project = view.projects[0]
  assert.equal(project.state, 'stale', 'disabled 不得改变核心给出的新鲜度')
  assert.equal(project.job.id, 'job-old', 'disabled 不得覆盖已有任务')
  assert.equal(project.job.state, 'success')
  assert.equal(project.autoRepair.status, 'disabled')
  assert.equal(project.autoRepair.decision, 'auto_refresh_disabled')
  assert.equal(project.autoRepair.message, '核心配置 auto_refresh=false，未排队自动刷新。')
  assert.equal('error' in project.autoRepair, false, 'disabled 是核心策略，不是失败')

  view = await h.center.dispatch({ action: 'overview' })
  assert.equal(h.calls.length, 1, 'disabled 后不得每个轮询都请求 refresh')
  project = view.projects[0]
  assert.equal(project.autoRepair.status, 'disabled')
  assert.equal(project.state, 'stale')
  assert.equal(project.job.id, 'job-old')

  // 核心说已经就绪：项目就绪、不再请求，旧的 disabled 裁决被清掉。
  coreProjects = [staleCoreProject('alpha', root, { state: 'fresh', detection: 'fresh', job: oldJob })]
  view = await h.center.dispatch({ action: 'overview' })
  assert.equal(view.projects[0].state, 'ready')
  assert.equal(h.calls.length, 1, '就绪的项目不请求 refresh')
  assert.equal(view.projects[0].autoRepair, undefined)

  // 之后再次过期：核心重新成为唯一决策者，插件可以再次申请刷新。
  coreProjects = [staleCoreProject('alpha', root)]
  reply = {
    status: 'accepted', decision: 'incremental_refresh', mode: 'incremental', trigger: 'control_refresh',
    job: { job_id: 'job-new', project: 'alpha', trigger: 'control_refresh', status: 'running' },
  }
  view = await h.center.dispatch({ action: 'overview' })
  assert.equal(h.calls.length, 2)
  assert.equal(view.projects[0].state, 'indexing')
  assert.equal(view.projects[0].job.id, 'job-new')
  assert.equal(view.projects[0].autoRepair.status, 'accepted')
})

test('overview shows manual_attention_required without retrying it, and isolates transport errors from project state and jobs', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-overview-manual-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  let coreProjects = [{
    name: 'alpha', root: join(root, 'alpha'), state: 'unknown', detection: 'config_error', symbols: 0, files: 0, chunks: 0, indexing: false,
    message: '扫描范围配置非法',
  }]
  let refreshImpl = () => ({
    status: 'manual_attention_required', decision: 'manual_attention_required', trigger: 'control_refresh',
    message: '索引健康状态无法自动判定，请人工处理。',
  })
  const h = makeRefreshCenter(t, root, ['alpha'], { now: () => 1_000_000, refresh: (attempt) => refreshImpl(attempt), projects: () => coreProjects })

  let view = await h.center.dispatch({ action: 'overview' })
  assert.equal(h.calls.length, 1)
  let project = view.projects[0]
  assert.equal(project.state, 'unknown', 'manual_attention_required 时项目仍是需要人工处理的状态')
  assert.equal(project.job, null)
  assert.equal(project.autoRepair.status, 'manual_attention_required')
  assert.equal(project.autoRepair.message, '索引健康状态无法自动判定，请人工处理。')
  assert.equal('error' in project.autoRepair, false, '需要人工处理是核心裁决，不应写成传输失败')

  view = await h.center.dispatch({ action: 'overview' })
  assert.equal(h.calls.length, 1, 'manual_attention_required 后不得每轮重复请求')
  assert.equal(view.projects[0].autoRepair.status, 'manual_attention_required')
  assert.equal(view.projects[0].state, 'unknown')

  // 核心状态变成明确的错误任务（不同 stateBefore）：重新交给核心判断。
  const failedJob = {
    job_id: 'job-fail', project: 'alpha', trigger: 'manual', status: 'failed', phase: 'error', started_at: 10, finished_at: 20, error: '索引数据库损坏',
  }
  coreProjects = [staleCoreProject('alpha', root, { job: failedJob })]
  refreshImpl = () => { throw new Error('ECONNREFUSED 127.0.0.1:39217') }
  view = await h.center.dispatch({ action: 'overview' })
  assert.equal(h.calls.length, 2)
  project = view.projects[0]
  assert.equal(project.state, 'error', '传输错误不得把项目状态改成别的')
  assert.equal(project.job.id, 'job-fail')
  assert.equal(project.job.state, 'error')
  assert.match(project.autoRepair.error, /ECONNREFUSED/)
  assert.equal('status' in project.autoRepair, false, '没有核心裁决时不能伪造 status')
  assert.equal(project.autoRepair.stateBefore, 'error')

  // 传输错误不进入策略抑制：失败后的下一次轮询仍可再次申请；核心给出 manual_attention_required 后停止。
  refreshImpl = () => ({ status: 'manual_attention_required', decision: 'manual_attention_required', message: '需要人工处理' })
  view = await h.center.dispatch({ action: 'overview' })
  assert.equal(h.calls.length, 3, '上一次请求失败后应允许再次向核心申请')
  assert.equal(view.projects[0].autoRepair.status, 'manual_attention_required')
  assert.equal(view.projects[0].state, 'error')
  assert.equal(view.projects[0].job.id, 'job-fail')
  await h.center.dispatch({ action: 'overview' })
  assert.equal(h.calls.length, 3, 'manual_attention_required 后不得重复请求')
  assert.equal(h.reindexed(), 0)
})

test('overview applies only explicit core refresh decisions and never mutates state for fresh, already_running-without-job, or malformed replies', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-overview-decisions-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const replies = [
    null,
    { status: 'something_new', decision: 'mystery' },
    { status: 'fresh', decision: 'fresh', trigger: 'control_refresh', message: '索引已是新鲜的。' },
    { status: 'already_running', decision: 'already_running', trigger: 'control_refresh' },
    { status: 'accepted', decision: 'incremental_refresh', mode: 'incremental', trigger: 'control_refresh' },
    {
      status: 'already_running', decision: 'already_running', trigger: 'control_refresh',
      job: { job_id: 'job-running', project: 'alpha', trigger: 'control_refresh', status: 'running', phase: 'incremental' },
    },
  ]
  let coreProjects = [staleCoreProject('alpha', root)]
  const h = makeRefreshCenter(t, root, ['alpha'], {
    now: () => 1_000_000, refresh: (attempt) => replies[attempt - 1], projects: () => coreProjects,
  })

  // 1) 非对象响应、2) 未知 status：不得改状态/任务，只记录错误。
  for (const [attempt, pattern] of [[1, /无法识别/], [2, /something_new/]]) {
    const view = await h.center.dispatch({ action: 'overview' })
    assert.equal(h.calls.length, attempt)
    const project = view.projects[0]
    assert.equal(project.state, 'stale', '不明确的响应不得更新项目状态')
    assert.equal(project.job, null, '不明确的响应不得创建任务')
    assert.equal('status' in project.autoRepair, false)
    assert.match(project.autoRepair.error, pattern)
    assert.equal(project.autoRepair.stateBefore, 'stale')
  }

  // 3) fresh：不改状态、不建任务；插件当次没有自己的刷新记录，下一次仍由核心裁决。
  let view = await h.center.dispatch({ action: 'overview' })
  assert.equal(h.calls.length, 3)
  let project = view.projects[0]
  assert.equal(project.state, 'stale', 'fresh 时不改状态')
  assert.equal(project.job, null, 'fresh 时不创建任务')
  assert.equal(project.autoRepair.status, 'fresh')
  assert.equal('error' in project.autoRepair, false)

  // 4) already_running 但没有 job：不改状态，不伪造任务；记录空 jobId。
  view = await h.center.dispatch({ action: 'overview' })
  assert.equal(h.calls.length, 4)
  project = view.projects[0]
  assert.equal(project.state, 'stale')
  assert.equal(project.job, null)
  assert.equal(project.autoRepair.status, 'already_running')
  assert.equal(project.autoRepair.jobId, '')

  // 5) accepted 但核心未带回 job：不崩、不编造任务、不提前宣称 indexing。
  view = await h.center.dispatch({ action: 'overview' })
  assert.equal(h.calls.length, 5)
  project = view.projects[0]
  assert.equal(project.state, 'stale')
  assert.equal(project.job, null)
  assert.equal(project.autoRepair.status, 'accepted')
  assert.equal(project.autoRepair.mode, 'incremental')

  // 6) already_running 带回运行中的 control_refresh 任务：关联任务并进入 indexing。
  view = await h.center.dispatch({ action: 'overview' })
  assert.equal(h.calls.length, 6)
  project = view.projects[0]
  assert.equal(project.state, 'indexing')
  assert.equal(project.job.id, 'job-running')
  assert.equal(project.job.state, 'running')
  assert.equal(project.job.trigger, 'control_refresh')
  assert.equal(project.autoRepair.status, 'already_running')
  assert.equal(project.autoRepair.jobId, 'job-running')
  assert.equal(h.reindexed(), 0)

  // 任务运行中：后续轮询不再申请刷新，只让核心 overview 驱动进度（真实核心会在 overview 带回该任务）。
  coreProjects = [staleCoreProject('alpha', root, { job: replies[5].job })]
  view = await h.center.dispatch({ action: 'overview' })
  assert.equal(view.projects[0].state, 'indexing')
  assert.equal(view.projects[0].job.id, 'job-running')
  assert.equal(h.calls.length, 6, '有运行中任务时不得再请求 /v1/refresh')
})
