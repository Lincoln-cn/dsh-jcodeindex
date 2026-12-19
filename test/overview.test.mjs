import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import {
  createControlCenter, deriveProjectState, inspectIndexStorage, normalizeConfig, readIndexStats,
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
  assert.equal(result.version, '2.2.0')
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
