import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createControlCenter, normalizeConfig } from '../lib/index.js'

function setup(t, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-audit-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const root = join(dir, '订单 demo')
  mkdirSync(root, { recursive: true })
  mkdirSync(join(root, '.git'), { recursive: true })
  mkdirSync(join(root, 'src', 'main', 'java', 'demo'), { recursive: true })
  writeFileSync(join(root, 'src', 'main', 'java', 'demo', 'App.java'), 'package demo; class App {}')
  writeFileSync(join(root, 'pom.xml'), '<project/>')
  const jar = join(dir, 'fake java-code-indexer.jar')
  writeFileSync(jar, 'not really a jar')
  const raw = normalizeConfig({
    projectRoot: root,
    javaPath: join(dir, 'fake-java.exe'),
    jarPath: jar,
    runtimeMode: 'java',
    reportsDir: '.jindexer/reports',
    ...options.raw,
  })
  const spawnCalls = []
  const spawn = (command, args, opts) => {
    const child = new EventEmitter()
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    child.pid = 50_000 + spawnCalls.length
    child.killed = false
    child.kill = () => { child.killed = true }
    spawnCalls.push({ command, args, opts, child })
    return child
  }
  const ctx = { fiber: { entry: { id: 'include:dsh-jcodeindex' } }, get: () => undefined }
  const logger = { info() {}, warn() {}, error() {} }
  const center = createControlCenter(ctx, raw, logger, {
    env: {}, cwd: dir, platform: process.platform, arch: process.arch, homeDir: dir, dshHome: join(dir, '.dsh'),
    probe: () => ({ ok: true, version: '21.0.8', major: 21, reason: '' }),
    spawn, runtimeManager: { snapshot: () => ({ phase: 'idle' }), cancel: () => {} },
    coreClient: { overview: async () => ({ version: '3.3.0', projects: [] }) },
    controlReadyTimeoutMs: 50,
    ...options.centerOptions,
  })
  t.after(() => { try { center.dispose() } catch { /* already disposed */ } })
  return { dir, root, jar, raw, center, spawnCalls }
}

async function waitFor(predicate, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise((resolveWait) => setTimeout(resolveWait, 10))
  }
  throw new Error('waitFor timeout')
}

async function startAudit(center, request = {}) {
  return await center.dispatch({ action: 'audit', ...request })
}

test('audit starts the core CLI in the background with both formats, parses its receipt, lists reports and opens them', async (t) => {
  const s = setup(t)
  const started = await startAudit(s.center, { kind: 'dead-code' })
  assert.equal(started.ok, true)
  assert.equal(started.accepted, true)
  assert.equal(started.audit.kind, 'dead-code')
  assert.equal(started.audit.kindLabel, '死代码审计')
  assert.equal(started.audit.state, 'running')
  assert.equal(started.audit.format, 'both')
  assert.equal(started.audit.total, 1)
  await waitFor(() => s.spawnCalls.length === 1)
  const call = s.spawnCalls[0]
  assert.equal(call.command, s.raw.javaPath)
  const reportDir = join(s.root, '.jindexer', 'reports')
  assert.deepEqual(call.args, [
    '-jar', s.jar, 'audit', 'dead-code',
    '--project-root', s.root, '--data-dir', join(s.root, '.jindexer'),
    '--format', 'both', '--out', reportDir,
  ])
  assert.equal(call.opts.windowsHide, true)
  assert.equal(call.opts.cwd, s.root)
  assert.equal(call.opts.env.JINDEX_TOOL_PROFILE, 'core')
  assert.equal(started.audit.pid, call.child.pid)
  // 报告目录在运行前创建并写入 .gitignore
  assert.equal(existsSync(reportDir), true)
  assert.match(readFileSync(join(s.root, '.gitignore'), 'utf8'), /\.jindexer\/reports\//)

  // 同一项目并发审计被拒绝
  await assert.rejects(() => startAudit(s.center, { kind: 'config' }), /已有审计任务正在运行/)

  const jsonName = '20261225-021500-123-dead-code.json'
  const mdName = '20261225-021500-123-dead-code.md'
  const jsonContent = JSON.stringify({
    report_schema_version: 1,
    kind: 'dead-code',
    metadata: { tool_version: '3.3.0', index: { state: 'fresh', detection: 'git_commit_and_mtime' } },
    summary: { findings_total: 3, by_type: { dead_code: 2, dead_code_uncertain: 1 } },
  })
  writeFileSync(join(reportDir, jsonName), jsonContent)
  writeFileSync(join(reportDir, mdName), '# JCodeIndex 审计报告（dead-code）\n')
  const receipt = {
    ok: true, exit_code: 0, kind: 'dead-code', format: 'both', report_schema_version: 1,
    files: [join(reportDir, jsonName).replace(/\\/g, '/'), join(reportDir, mdName).replace(/\\/g, '/')],
    findings_total: 3, message: '',
  }
  call.child.stdout.emit('data', Buffer.from(`some log line\n${JSON.stringify(receipt)}\n`))
  call.child.emit('close', 0, null)
  await waitFor(() => s.center.auditJobs.get(started.audit.id)?.state === 'success')
  const job = s.center.auditJobs.get(started.audit.id)
  assert.equal(job.exitCode, 0)
  assert.equal(job.completed, 1)
  assert.equal(job.findingsTotal, 3)
  assert.equal(job.indexState, 'fresh')
  assert.equal(job.stale, false)
  assert.equal(job.stage, '完成')
  assert.deepEqual(job.reports.map((report) => report.name), [jsonName, mdName])
  assert.deepEqual(job.reports.map((report) => report.format), ['json', 'md'])

  const overview = await s.center.dispatch({ action: 'overview' })
  assert.equal(overview.audits.length, 1)
  assert.equal(overview.audits[0].id, started.audit.id)
  assert.equal(overview.audits[0].findingsTotal, 3)
  assert.deepEqual(overview.audits[0].reports.map((report) => report.name), [jsonName, mdName])
  assert.equal(overview.hintMetrics.hintsShown, 0)

  const openedJson = await s.center.dispatch({ action: 'readReport', name: jsonName })
  assert.equal(openedJson.ok, true)
  assert.equal(openedJson.format, 'json')
  assert.equal(openedJson.name, jsonName)
  assert.equal(openedJson.content, jsonContent)
  assert.equal(openedJson.reports.length, 2)
  const openedMd = await s.center.dispatch({ action: 'readReport', name: mdName })
  assert.equal(openedMd.format, 'md')
  assert.match(openedMd.content, /JCodeIndex 审计报告/)
  await assert.rejects(() => s.center.dispatch({ action: 'readReport', name: '../evil.md' }), /非法报告文件名/)
  await assert.rejects(() => s.center.dispatch({ action: 'readReport', name: 'missing.json' }), /报告不存在/)
  await assert.rejects(() => s.center.dispatch({ action: 'audit', kind: 'bogus' }), /无效的审计类型/)
})

test('audit exit code 3 marks the job as needing an index and gives guidance without reports', async (t) => {
  const s = setup(t)
  const started = await startAudit(s.center, { kind: 'all' })
  assert.equal(started.audit.kindLabel, '全部审计')
  await waitFor(() => s.spawnCalls.length === 1)
  const call = s.spawnCalls[0]
  assert.equal(call.args.includes('all'), true)
  assert.equal(call.args[call.args.indexOf('--format') + 1], 'both')
  const message = '索引不可用：数据库文件不存在 (D:/demo/.jindexer/index.db)。请先完成 initialize/reindex'
  call.child.stderr.emit('data', Buffer.from(`[audit] ${message}\n`))
  call.child.stdout.emit('data', Buffer.from(`${JSON.stringify({ ok: false, exit_code: 3, kind: 'all', format: 'both', report_schema_version: 1, files: [], error: 'index_unavailable', message })}\n`))
  call.child.emit('close', 3, null)
  await waitFor(() => s.center.auditJobs.get(started.audit.id)?.state === 'error')
  const job = s.center.auditJobs.get(started.audit.id)
  assert.equal(job.exitCode, 3)
  assert.equal(job.needsIndex, true)
  assert.match(job.hint, /先构建索引/)
  assert.match(job.hint, /重建索引/)
  assert.match(job.error, /索引不可用（退出码 3）/)
  assert.match(job.error, /数据库文件不存在/)
  assert.deepEqual(job.reports, [])
  assert.deepEqual(job.error.includes('[audit]'), false)
  // 失败后允许重试
  const retry = await startAudit(s.center, { kind: 'dead-code' })
  assert.equal(retry.accepted, true)
  await waitFor(() => s.spawnCalls.length === 2)
})

test('audit reports stale index state as a warning on success; exit 2 surfaces argument/config error', async (t) => {
  const s = setup(t)
  const reportDir = join(s.root, '.jindexer', 'reports')
  mkdirSync(reportDir, { recursive: true })
  const started = await startAudit(s.center, { kind: 'half-wired' })
  await waitFor(() => s.spawnCalls.length === 1)
  const call = s.spawnCalls[0]
  const jsonName = '20261225-030000-001-half-wired.json'
  const mdName = '20261225-030000-001-half-wired.md'
  writeFileSync(join(reportDir, jsonName), JSON.stringify({
    report_schema_version: 1, kind: 'half-wired',
    metadata: { index: { state: 'stale', detection: 'git_commit_and_mtime' } },
    summary: { findings_total: 2, by_type: { read_write_asymmetry: 2 } },
  }))
  writeFileSync(join(reportDir, mdName), '# stale report\n')
  call.child.stdout.emit('data', Buffer.from(`${JSON.stringify({ ok: true, exit_code: 0, kind: 'half-wired', format: 'both', report_schema_version: 1, files: [join(reportDir, jsonName), join(reportDir, mdName)], findings_total: 2, message: '' })}\n`))
  call.child.emit('close', 0, null)
  await waitFor(() => s.center.auditJobs.get(started.audit.id)?.state === 'success')
  const job = s.center.auditJobs.get(started.audit.id)
  assert.equal(job.indexState, 'stale')
  assert.equal(job.stale, true)
  assert.match(job.stage, /非最新/)
  assert.equal(job.findingsTotal, 2)

  const second = await startAudit(s.center, { kind: 'config' })
  await waitFor(() => s.spawnCalls.length === 2)
  const call2 = s.spawnCalls[1]
  call2.child.stderr.emit('data', Buffer.from('[audit] 参数错误: 未知参数 --bogus\n'))
  call2.child.emit('close', 2, null)
  await waitFor(() => s.center.auditJobs.get(second.audit.id)?.state === 'error')
  const failed = s.center.auditJobs.get(second.audit.id)
  assert.equal(failed.exitCode, 2)
  assert.equal(failed.needsIndex, false)
  assert.match(failed.error, /审计参数或配置错误（退出码 2）/)
  assert.match(failed.error, /未知参数 --bogus/)
  assert.match(failed.hint, /检查审计类型/)
})

test('audit timeout cancels the child process and dispose marks running audits cancelled', async (t) => {
  const s = setup(t, { centerOptions: { auditTimeoutMs: 120 } })
  const started = await startAudit(s.center, { kind: 'config' })
  await waitFor(() => s.spawnCalls.length === 1)
  await waitFor(() => s.center.auditJobs.get(started.audit.id)?.state === 'error')
  const job = s.center.auditJobs.get(started.audit.id)
  assert.match(job.error, /审计超时/)
  assert.equal(s.spawnCalls[0].child.killed, true)

  const second = await startAudit(s.center, { kind: 'config' })
  await waitFor(() => s.spawnCalls.length === 2)
  s.center.dispose()
  const cancelled = s.center.auditJobs.get(second.audit.id)
  assert.equal(cancelled.state, 'error')
  assert.match(cancelled.error, /已取消/)
  assert.equal(s.spawnCalls[1].child.killed, true)
})

test('metrics control actions: overview/status carry snapshot, exportMetrics returns local JSON without code or raw ids, clearMetrics resets', async (t) => {
  const s = setup(t)
  const agent = { id: 'metric-agent', session: { id: 'raw-session-identifier', header: { cwd: s.root } } }
  s.center.metrics.beginSession({ sessionId: agent.session.id, toolProfile: 'core', toolLoading: 'eager' })
  s.center.metrics.observe(
    { name: 'mcp__jcodeindex__jcode_impact', agent, toolStep: {} },
    { value: { answer: 'x', evidence: [{ file: 'src/Secret.java', line: 'String token = "LEAK"', symbol: 'secret' }] } },
    { tracked: true, root: s.root, toolProfile: 'core', toolLoading: 'eager' },
  )
  s.center.metrics.recordHintShown({ name: 'grep', agent, toolStep: {} }, 'jcode_impact', { root: s.root })
  const overview = await s.center.dispatch({ action: 'overview' })
  assert.equal(overview.metrics.schema_version, 1)
  assert.equal(overview.metrics.totals.jcodeCalls, 1)
  assert.equal(overview.metrics.totals.hintsShown, 1)
  const status = await s.center.dispatch({ action: 'status' })
  assert.deepEqual(status.metrics.totals, overview.metrics.totals)
  const plain = await s.center.dispatch({ action: 'metrics' })
  assert.equal(plain.ok, true)
  assert.deepEqual(plain.metrics.totals, overview.metrics.totals)

  const exported = await s.center.dispatch({ action: 'exportMetrics' })
  assert.equal(exported.ok, true)
  assert.match(exported.fileName, /^jcodeindex-metrics-\d{4}-\d{2}-\d{2}T[0-9-]+Z\.json$/)
  assert.deepEqual(JSON.parse(exported.json), exported.metrics)
  for (const forbidden of ['LEAK', 'raw-session-identifier', 'Secret.java', s.root.replace(/\\/g, '\\\\')]) {
    assert.equal(exported.json.includes(forbidden), false)
  }
  // 禁用后采集停止：再次导出不会增加会话/调用，也不会写入新数据文件。
  s.center.metrics.setEnabled(false)
  s.center.metrics.observe({ name: 'grep', agent, arguments: { pattern: 'x' }, toolStep: {} }, { value: {} }, { tracked: true, root: s.root })
  s.center.metrics.recordAuditGenerated(5)
  const afterDisable = await s.center.dispatch({ action: 'exportMetrics' })
  assert.equal(afterDisable.metrics.enabled, false)
  assert.equal(afterDisable.metrics.totals.jcodeCalls, 1)
  assert.equal(afterDisable.metrics.totals.native.grep, 0)
  assert.equal(afterDisable.metrics.audits.reportsGenerated, 0)
  assert.equal(existsSync(s.center.metrics.filePath), true)

  const cleared = await s.center.dispatch({ action: 'clearMetrics' })
  assert.equal(cleared.ok, true)
  assert.equal(cleared.metrics.totals.sessions, 0)
  assert.equal(cleared.metrics.totals.jcodeCalls, 0)
  assert.equal(existsSync(s.center.metrics.filePath), false)
  const afterClear = await s.center.dispatch({ action: 'status' })
  assert.equal(afterClear.metrics.totals.sessions, 0)
})
