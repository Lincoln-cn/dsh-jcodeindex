import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  AUDIT_KINDS,
  DEFAULT_REPORTS_DIR,
  FACADE_TOOLS,
  HINT_SOURCE_KIND,
  ROUTING_ORDER,
  ROUTING_SECTION_NAME,
  STATUS_SOURCE_KIND,
  auditCliArgs,
  buildHintMessage,
  buildRoutingGuidance,
  buildStatusMessage,
  classifyHint,
  createHintTracker,
  ensureReportsIgnored,
  estimateTokens,
  isJavaWorkspace,
  listReports,
  normalizeAuditFormat,
  normalizeAuditKind,
  normalizeFacadeName,
  readReportText,
  resolveReportsDir,
  safeReportName,
} from '../lib/proactive.js'

function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-proactive-'))
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

test('routing guidance is short, names all six facades and key routing rules', () => {
  const text = buildRoutingGuidance()
  assert.equal(text, buildRoutingGuidance())
  for (const tool of FACADE_TOOLS) assert.ok(text.includes(tool), `missing ${tool}`)
  assert.match(text, /Java tasks only/)
  assert.match(text, /grep\/read/)
  assert.match(text, /next\.cursor/)
  assert.match(text, /refreshing/)
  assert.ok(estimateTokens(text) <= 250, `estimated ${estimateTokens(text)} tokens`)
  assert.ok(text.length <= 1000)
  assert.equal(ROUTING_ORDER > 0, true)
  assert.match(ROUTING_SECTION_NAME, /^[a-z0-9-]+$/)
  assert.equal(estimateTokens('abcd'), 1)
  assert.equal(estimateTokens('中文ab'), 3)
  assert.equal(estimateTokens(''), 0)
})

test('isJavaWorkspace detects build markers and nested Java sources, skipping build output', () => {
  const t = tempDir()
  try {
    assert.equal(isJavaWorkspace(''), false)
    assert.equal(isJavaWorkspace(join(t.dir, 'missing')), false)
    const marker = join(t.dir, 'marker')
    mkdirSync(marker)
    writeFileSync(join(marker, 'pom.xml'), '<project/>')
    assert.equal(isJavaWorkspace(marker, { cache: false }), true)

    const nested = join(t.dir, 'nested')
    mkdirSync(join(nested, 'src', 'main', 'java', 'demo'), { recursive: true })
    writeFileSync(join(nested, 'src', 'main', 'java', 'demo', 'App.java'), 'class App {}')
    assert.equal(isJavaWorkspace(nested, { cache: false }), true)

    const plain = join(t.dir, 'plain')
    mkdirSync(join(plain, 'docs'), { recursive: true })
    writeFileSync(join(plain, 'README.md'), '# notes')
    assert.equal(isJavaWorkspace(plain), false)
    // 非 Java 工作区不应被旧结论缓存挡住：会话期间新增 Java 文件后应变为 true。
    writeFileSync(join(plain, 'docs', 'Late.java'), 'class Late {}')
    assert.equal(isJavaWorkspace(plain), true)

    const ignoredOnly = join(t.dir, 'ignored')
    mkdirSync(join(ignoredOnly, 'target', 'generated'), { recursive: true })
    writeFileSync(join(ignoredOnly, 'target', 'generated', 'Gen.java'), 'class Gen {}')
    assert.equal(isJavaWorkspace(ignoredOnly, { cache: false }), false)

    const tooDeep = join(t.dir, 'deep')
    mkdirSync(join(tooDeep, 'a', 'b', 'c', 'd', 'e'), { recursive: true })
    writeFileSync(join(tooDeep, 'a', 'b', 'c', 'd', 'e', 'Deep.java'), 'class Deep {}')
    assert.equal(isJavaWorkspace(tooDeep, { cache: false, maxDepth: 2 }), false)
    assert.equal(isJavaWorkspace(tooDeep, { cache: false, maxDepth: 6 }), true)
  } finally {
    t.cleanup()
  }
})

test('report directory helpers resolve safely, list newest first and read only .md/.json files', () => {
  const t = tempDir()
  try {
    assert.equal(DEFAULT_REPORTS_DIR, '.jindexer/reports')
    assert.equal(resolveReportsDir(t.dir, ''), join(t.dir, DEFAULT_REPORTS_DIR))
    assert.equal(resolveReportsDir(t.dir, 'reports/out'), join(t.dir, 'reports/out'))
    const absolute = join(t.dir, 'absolute')
    assert.equal(resolveReportsDir(t.dir, absolute), absolute)

    const out = resolveReportsDir(t.dir, 'reports/audit')
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'old.md'), '# old')
    writeFileSync(join(out, 'new.json'), '{"report_schema_version":1}')
    writeFileSync(join(out, 'ignore.txt'), 'x')
    const past = new Date(Date.now() - 60_000)
    utimesSync(join(out, 'old.md'), past, past)
    const reports = listReports(out)
    assert.deepEqual(reports.map((item) => item.name), ['new.json', 'old.md'])
    assert.deepEqual(reports.map((item) => item.format), ['json', 'md'])
    assert.equal(reports[0].size, 27)
    assert.deepEqual(listReports(join(t.dir, 'nope')), [])
    assert.equal(readReportText(out, 'old.md'), '# old')
    assert.throws(() => safeReportName('../secret.md'), /非法报告文件名/)
    assert.throws(() => safeReportName('..\\secret.md'), /非法报告文件名/)
    assert.throws(() => safeReportName('report.txt'), /不支持的报告文件类型/)
    assert.throws(() => safeReportName(''), /缺少报告文件名/)
    assert.throws(() => readReportText(out, '../outside.md'), /非法报告文件名/)
  } finally {
    t.cleanup()
  }
})

test('ensureReportsIgnored only touches git worktrees and does not duplicate entries', () => {
  const t = tempDir()
  try {
    const plain = join(t.dir, 'plain')
    mkdirSync(plain)
    const out = resolveReportsDir(plain, '.jindexer/reports')
    assert.deepEqual(ensureReportsIgnored(plain, out), { changed: false, pattern: null, file: null })

    const repo = join(t.dir, 'repo')
    mkdirSync(join(repo, '.git'), { recursive: true })
    const reportDir = resolveReportsDir(repo, '.jindexer/reports')
    mkdirSync(reportDir, { recursive: true })
    writeFileSync(join(reportDir, 'a.json'), '{}')
    const first = ensureReportsIgnored(repo, reportDir)
    assert.equal(first.changed, true)
    assert.equal(first.pattern, '.jindexer/reports/')
    const content = readFileSync(join(repo, '.gitignore'), 'utf8')
    assert.equal(content, '.jindexer/reports/\n')
    const second = ensureReportsIgnored(repo, reportDir)
    assert.equal(second.changed, false)
    assert.equal(readFileSync(join(repo, '.gitignore'), 'utf8'), content)

    const already = join(t.dir, 'already')
    mkdirSync(join(already, '.git'), { recursive: true })
    writeFileSync(join(already, '.gitignore'), '.jindexer/\n!keep.txt\n')
    const r = ensureReportsIgnored(already, resolveReportsDir(already, '.jindexer/reports'))
    assert.equal(r.changed, false)
    assert.equal(readFileSync(join(already, '.gitignore'), 'utf8'), '.jindexer/\n!keep.txt\n')

    const negated = join(t.dir, 'negated')
    mkdirSync(join(negated, '.git'), { recursive: true })
    writeFileSync(join(negated, '.gitignore'), '!**/reports/\n')
    const rr = ensureReportsIgnored(negated, resolveReportsDir(negated, 'reports'))
    assert.equal(rr.changed, true)
    assert.match(readFileSync(join(negated, '.gitignore'), 'utf8'), /reports\/\n$/)
  } finally {
    t.cleanup()
  }
})

test('audit CLI helpers normalize kinds/formats and build the core audit argument vector', () => {
  assert.deepEqual([...AUDIT_KINDS], ['dead-code', 'half-wired', 'config', 'all'])
  assert.equal(normalizeAuditKind(' all '), 'all')
  assert.equal(normalizeAuditKind('dead-code'), 'dead-code')
  assert.throws(() => normalizeAuditKind('dead'), /无效的审计类型/)
  assert.throws(() => normalizeAuditKind(''), /无效的审计类型/)
  assert.equal(normalizeAuditFormat(' JSON '), 'json')
  assert.equal(normalizeAuditFormat('md'), 'md')
  assert.equal(normalizeAuditFormat('both'), 'both')
  assert.throws(() => normalizeAuditFormat('pdf'), /无效的报告格式/)
  assert.deepEqual(
    auditCliArgs({ jarPath: 'C:/j.jar', kind: 'half-wired', format: 'json', projectRoot: 'C:/p', dataDir: 'C:/p/.jindexer', outDir: 'C:/p/.jindexer/reports' }),
    ['-jar', 'C:/j.jar', 'audit', 'half-wired', '--project-root', 'C:/p', '--data-dir', 'C:/p/.jindexer', '--format', 'json', '--out', 'C:/p/.jindexer/reports'],
  )
  for (const missing of [{}, { jarPath: 'x', projectRoot: '', dataDir: 'd', outDir: 'o' }, { jarPath: 'x', projectRoot: 'p', dataDir: '', outDir: 'o' }, { jarPath: 'x', projectRoot: 'p', dataDir: 'd', outDir: '' }]) {
    assert.throws(() => auditCliArgs({ kind: 'all', format: 'md', ...missing }), /缺少/)
  }
})

test('normalizeFacadeName accepts wire names and rejects unknown tools', () => {
  assert.deepEqual([...FACADE_TOOLS].sort(), ['jcode_audit', 'jcode_beans', 'jcode_config', 'jcode_impact', 'jcode_index', 'jcode_routes'])
  assert.equal(normalizeFacadeName('mcp__jcodeindex__jcode_impact'), 'jcode_impact')
  assert.equal(normalizeFacadeName('jcode_audit'), 'jcode_audit')
  assert.equal(normalizeFacadeName('mcp__jcodeindex__search_code'), null)
  assert.equal(normalizeFacadeName(undefined), null)
})

test('classifyHint maps native Java/config/pom reads and greps to the right facade', () => {
  const routes = classifyHint('grep', { pattern: '@RequestMapping' }, { matches: [{ path: 'src/main/java/demo/OrderController.java', lineNumber: 10, line: '@RequestMapping("/orders")' }] })
  assert.equal(routes.facade, 'jcode_routes')
  assert.equal(routes.facadeTool, 'mcp__jcodeindex__jcode_routes')
  assert.match(routes.text, /jcode_routes/)

  const refs = classifyHint('grep', { pattern: 'OrderService' }, { matches: [{ path: 'src/main/java/demo/App.java', lineNumber: 5, line: 'OrderService service' }] })
  assert.equal(refs.facade, 'jcode_impact')
  assert.deepEqual(refs.suggested, { tool: 'jcode_impact', arguments: { mode: 'references', name: 'OrderService' } })
  assert.match(refs.text, /OrderService.*jcode_impact|jcode_impact.*OrderService/)

  const config = classifyHint('grep', { pattern: 'server.port' }, { matches: [{ path: 'src/main/resources/application-dev.yml', lineNumber: 2, line: '  port: 8080' }] })
  assert.equal(config.facade, 'jcode_config')
  assert.equal(config.key, 'server.port')
  assert.deepEqual(config.suggested.arguments, { mode: 'trace', config_key: 'server.port' })

  const configWord = classifyHint('grep', { pattern: '8080' }, { matches: [{ path: 'application.properties', lineNumber: 1, line: 'server.port=8080' }] })
  assert.equal(configWord.facade, 'jcode_config')
  assert.deepEqual(configWord.suggested.arguments, { mode: 'audit' })

  const pom = classifyHint('read', { file_path: '/repo/pom.xml' }, { path: '/repo/pom.xml', lines: [{ number: 1, text: '<project/>' }] })
  assert.equal(pom.facade, 'jcode_audit')
  assert.deepEqual(pom.suggested.arguments, { mode: 'all' })

  const readRoute = classifyHint('read', { file_path: '/repo/src/OrderController.java' }, { path: '/repo/src/OrderController.java', lines: [{ text: '@RestController' }, { text: 'class OrderController' }] })
  assert.equal(readRoute.facade, 'jcode_routes')

  const readService = classifyHint('read', { file_path: 'C:\\repo\\src\\OrderService.java' }, { path: 'C:\\repo\\src\\OrderService.java', lines: [{ text: 'class OrderService {}' }] })
  assert.equal(readService.facade, 'jcode_impact')
  assert.deepEqual(readService.suggested.arguments, { mode: 'references', name: 'OrderService' })

  const yaml = classifyHint('read', { file_path: '/repo/application.yml' }, { path: '/repo/application.yml', lines: [{ text: 'server:' }, { text: '  port: 8080' }] })
  assert.equal(yaml.facade, 'jcode_config')
  assert.equal(yaml.key, 'server.port')

  const props = classifyHint('read', { file_path: '/repo/application-prod.properties' }, { path: '/repo/application-prod.properties', lines: [{ text: '# c' }, { text: 'spring.datasource.url=jdbc:h2' }] })
  assert.equal(props.facade, 'jcode_config')
  assert.equal(props.key, 'spring.datasource.url')

  assert.equal(classifyHint('search_code', { pattern: 'OrderService' }, { matches: [] }), null)
  assert.equal(classifyHint('grep', { pattern: 'OrderService' }, { matches: [{ path: 'README.md', lineNumber: 1, line: 'OrderService' }] }), null)
  assert.equal(classifyHint('grep', { pattern: 'OrderService' }, {}), null)
  assert.equal(classifyHint('read', { file_path: '/repo/README.md' }, { path: '/repo/README.md', lines: [{ text: 'hello' }] }), null)
  const assumed = classifyHint('grep', { pattern: 'orderService' }, { matches: [] }, { assumeJava: true })
  assert.equal(assumed.facade, 'jcode_impact')
  assert.deepEqual(assumed.suggested.arguments, { mode: 'references', name: 'orderService' })
  assert.equal(classifyHint('grep', { pattern: 'ab' }, { matches: [] }, { assumeJava: true }), null)
  assert.equal(classifyHint('grep', { pattern: 'orderService' }, { matches: [] }, { assumeJava: false }), null)
})

test('hint tracker throttles per model step, counts conversions and ignores nested/failed calls', () => {
  const tracker = createHintTracker({ cooldownTurns: 3, conversionWindow: 3 })
  const agent = { id: 'a1' }
  const args = { pattern: 'OrderService' }
  const value = { matches: [{ path: 'src/App.java', lineNumber: 1, line: 'OrderService s' }] }
  const step = () => ({})
  const javaGrep = (ref, extra = {}) => ({ agent, name: 'grep', arguments: args, toolStep: ref, rootCallId: 'r1', ...extra })

  const s1 = step()
  assert.equal(tracker.observe(javaGrep(s1), { value }).facade, 'jcode_impact')
  // 同一 toolStep 的另一次工具调用不重复提示
  assert.equal(tracker.observe(javaGrep(s1), { value }), null)
  // 第 2、3 轮处于冷却期
  assert.equal(tracker.observe(javaGrep(step()), { value }), null)
  assert.equal(tracker.observe(javaGrep(step()), { value }), null)
  // 第 4 轮允许再次提示；随后第 5 轮调用对应 facade 记为转化
  assert.equal(tracker.observe(javaGrep(step()), { value }).facade, 'jcode_impact')
  assert.equal(tracker.observe({ agent, name: 'mcp__jcodeindex__jcode_impact', arguments: {}, toolStep: step(), rootCallId: 'r9' }, { value: {} }), null)
  assert.deepEqual(tracker.snapshot(), {
    hintsShown: 2,
    hintsConverted: 1,
    facadeCalls: 1,
    byFacade: { jcode_impact: { shown: 2, converted: 1 } },
  })
  // 不相干 facade 调用不记转化
  assert.equal(tracker.observe({ agent, name: 'mcp__jcodeindex__jcode_routes', toolStep: step(), rootCallId: 'r10' }, { value: {} }), null)
  assert.equal(tracker.snapshot().hintsConverted, 1)
  assert.equal(tracker.snapshot().facadeCalls, 2)
  assert.equal(tracker.pendingCount, 0)

  // 嵌套程序调用、错误结果、非匹配文件都不提示也不计数
  const noise = createHintTracker({ cooldownTurns: 0 })
  const noiseAgent = { id: 'noise' }
  assert.equal(noise.observe({ ...javaGrep(step()), agent: noiseAgent, parent: {} }, { value }), null)
  assert.equal(noise.observe({ ...javaGrep(step()), agent: noiseAgent }, { value, isError: true }), null)
  assert.equal(noise.observe({ ...javaGrep(step()), agent: noiseAgent, name: 'read' }, { value: { path: '/repo/README.md', lines: [] } }), null)
  assert.deepEqual(noise.snapshot(), { hintsShown: 0, hintsConverted: 0, facadeCalls: 0, byFacade: {} })

  // 每 agent 独立；forget 清理状态后重新计数
  const other = { id: 'a2' }
  assert.equal(tracker.observe({ ...javaGrep(step()), agent: other }, { value }).facade, 'jcode_impact')
  assert.equal(tracker.snapshot().hintsShown, 3)
  tracker.forget(other)
  assert.equal(tracker.observe({ ...javaGrep(step()), agent: other }, { value }).facade, 'jcode_impact')
  assert.equal(tracker.snapshot().hintsShown, 4)
  tracker.reset()
  assert.deepEqual(tracker.snapshot(), { hintsShown: 0, hintsConverted: 0, facadeCalls: 0, byFacade: {} })
  tracker.setCooldown(0)
  assert.equal(tracker.observe(javaGrep(step()), { value }).facade, 'jcode_impact')
  assert.equal(tracker.observe(javaGrep(step()), { value }).facade, 'jcode_impact')
})

test('notice message builders produce user-role notice sources with bounded summaries', () => {
  const hint = classifyHint('read', { file_path: '/repo/pom.xml' }, { path: '/repo/pom.xml', lines: [{ text: '<project/>' }] })
  const hm = buildHintMessage(hint, 'fixed-id')
  assert.equal(hm.id, 'fixed-id')
  assert.equal(hm.role, 'user')
  assert.equal(hm.source.kind, HINT_SOURCE_KIND)
  assert.equal(hm.source.form, 'notice')
  assert.ok(hm.source.summary.length <= 118)
  assert.deepEqual(hm.content, [{ type: 'text', text: hint.text }])
  assert.equal(hm.content[0].text.includes('\n'), false)

  const sm = buildStatusMessage('JCodeIndex 已就绪：abc12345 fresh\n第二行', 'sid')
  assert.equal(sm.source.kind, STATUS_SOURCE_KIND)
  assert.equal(sm.content[0].text, 'JCodeIndex 已就绪：abc12345 fresh 第二行')
  assert.ok(sm.source.summary.length <= 118)
  const long = buildStatusMessage('x'.repeat(300), 'lid')
  assert.equal(long.source.summary.length, 118)
})
