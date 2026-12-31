import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const SOURCE = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const fakeReact = {
  createElement: () => null,
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useEffect: () => {},
  useRef: (value) => ({ current: value }),
}

function loadClientModule() {
  let definition = null
  const window = {
    __ModuleLoader__: {
      load(value) {
        definition = value
      },
    },
  }
  // 用同一 realm 执行 classic 脚本，避免 vm 产生的跨 realm 数组/对象原型差异。
  new Function('window', SOURCE)(window)
  assert.ok(definition, 'client.js 应调用 window.__ModuleLoader__.load')
  return definition
}

function loadClient(react = fakeReact) {
  const definition = loadClientModule()
  const required = []
  const mod = definition.factory((name) => {
    required.push(name)
    if (name === 'react') return react
    throw new Error(`unexpected require: ${name}`)
  })
  return { definition, mod, required }
}

function makeForm() {
  const calls = []
  const form = {
    getSnapshot: () => ({ status: 'ready', value: {}, writable: true, revision: 'rev-1' }),
    subscribe: () => () => {},
    mutate: (...args) => {
      calls.push(args)
      return Promise.resolve(true)
    },
  }
  return { form, calls }
}

function makeApplyCtx(form) {
  const state = { effects: [], locales: [], gets: [], served: [], injected: [], registrations: [], menus: [], notes: [], panels: [] }
  const ctx = {
    get(name) {
      if (name === 'layout') return { selectPanel: (id) => { state.panels.push(id); return true } }
      return undefined
    },
    effect(callback, label) {
      const dispose = callback()
      state.effects.push({ label, dispose })
      return dispose
    },
    locale: {
      register(namespace, dictionaries) {
        state.locales.push({ namespace, dictionaries })
        return () => {}
      },
    },
    configForms: {
      get(id) {
        state.gets.push(id)
        return form
      },
      whileServed(namespaces, callback) {
        state.served.push(namespaces)
        return callback()
      },
    },
    slots: {
      inject(name, callback) {
        state.injected.push(name)
        return callback()
      },
      register(definition, component) {
        state.registrations.push({ definition, component })
        return () => {}
      },
    },
    contextMenus: {
      register(definition) {
        state.menus.push(definition)
        return () => {}
      },
      notify(text, ok) {
        state.notes.push({ text, ok })
      },
    },
  }
  return { ctx, state }
}

test('client.js 以包名注册 classic ModuleLoader 模块，并且只 require("react")', () => {
  const definition = loadClientModule()
  assert.equal(definition.id, 'dsh-jcodeindex')
  assert.equal(typeof definition.factory, 'function')
  const { mod, required } = loadClient()
  assert.deepEqual(required, ['react'])
  assert.deepEqual(mod.inject, ['slots', 'locale', 'configForms', 'contextMenus'])
  assert.equal(typeof mod.apply, 'function')
  for (const name of ['makeDraft', 'draftEquals', 'parseEnv', 'parseSeconds', 'validateDraft', 'canonicalConfig', 'configsEqual', 'desiredConfig', 'buildOps', 'isDownloadBusy', 'pathKey', 'jobForPath']) {
    assert.equal(typeof mod.__test[name], 'function', `__test.${name}`)
  }
})

test('client.js 源码不加载任何 DSH Client 包、不直接操作 DOM 或写死颜色', () => {
  assert.equal(/require\(\s*['"]@deepseek-ai\//.test(SOURCE), false)
  assert.equal(/document\.|querySelector|appendChild/.test(SOURCE), false)
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(SOURCE), false)
  assert.equal(/rgba?\(|hsla?\(/.test(SOURCE), false)
  assert.equal(/@media\b/.test(SOURCE), false)
  assert.equal(SOURCE.includes('plugins.bundle.config'), true)
  assert.equal(SOURCE.includes('__ModuleLoader__.load'), true)
})

test('apply 注册双语文典、循环令牌和 plugins.bundle.config 卡片，并转发带 revision 的 mutate', async () => {
  const { form, calls } = makeForm()
  const { ctx, state } = makeApplyCtx(form)
  const { mod } = loadClient()

  mod.apply(ctx)

  assert.equal(state.effects.length, 11)
  assert.equal(state.menus.length, 1)
  assert.equal(state.menus[0].target, 'workspace')
  assert.deepEqual(state.gets, ['dsh-jcodeindex'])
  assert.deepEqual(state.served, [['dsh-jcodeindex']])
  assert.deepEqual(state.injected, ['contextMenu.icon', 'sidebar.panellist', 'main', 'tool.call.toolview', 'tool.call.toolview', 'tool.call.toolview', 'tool.call.toolview', 'tool.call.toolview', 'tool.call.toolview', 'plugins.bundle.config'])
  assert.equal(state.registrations.length, 10)
  for (const toolName of ['jcode_impact', 'jcode_routes', 'jcode_beans', 'jcode_config', 'jcode_audit', 'jcode_index']) {
    const registration = state.registrations.find(({ definition }) => definition.name === 'tool.call.toolview' && definition.key === `mcp__jcodeindex__${toolName}`)
    assert.ok(registration, `应注册 ${toolName} 的工具结果视图`)
    assert.equal(registration.definition.locale, 'jcodeindexConfig')
    assert.equal(typeof registration.component, 'function')
  }
  const iconRegistration = state.registrations.find(({ definition }) => definition.name === 'contextMenu.icon')
  assert.ok(iconRegistration, '应注册 contextMenu.icon')
  assert.equal(iconRegistration.definition.key, 'dsh-jcodeindex.mark')
  assert.equal(typeof iconRegistration.component, 'function')
  const sidebarRegistration = state.registrations.find(({ definition }) => definition.name === 'sidebar.panellist')
  assert.ok(sidebarRegistration, '应注册左侧栏代码索引入口')
  assert.equal(sidebarRegistration.definition.id, 'jcodeindex')
  assert.equal(sidebarRegistration.definition.order, 80)
  assert.equal(sidebarRegistration.definition.label(), '代码索引')
  assert.equal(typeof sidebarRegistration.component, 'function')
  const mainRegistration = state.registrations.find(({ definition }) => definition.name === 'main')
  assert.ok(mainRegistration, '应注册同一 id 的主面板')
  assert.equal(mainRegistration.definition.key, 'jcodeindex')
  assert.equal(typeof mainRegistration.component, 'function')
  const panelInjected = mainRegistration.definition.inject()
  assert.equal(typeof panelInjected.openPlugins, 'function')
  assert.equal(panelInjected.openPlugins(), true)
  assert.deepEqual(state.panels, ['plugins'])
  const { definition, component } = state.registrations.find(({ definition }) => definition.name === 'plugins.bundle.config')
  assert.equal(definition.name, 'plugins.bundle.config')
  assert.equal(definition.key, 'dsh-jcodeindex')
  assert.equal(definition.locale, 'jcodeindexConfig')
  assert.equal(typeof component, 'function')

  assert.equal(state.locales.length, 1)
  const { namespace, dictionaries } = state.locales[0]
  assert.equal(namespace, 'jcodeindexConfig')
  const zhKeys = Object.keys(dictionaries.zh).sort()
  const enKeys = Object.keys(dictionaries.en).sort()
  assert.ok(zhKeys.length >= 60)
  assert.deepEqual(zhKeys, enKeys, '中英文字典键集合必须一致')
  for (const key of zhKeys) {
    assert.ok(dictionaries.zh[key].trim().length > 0, `zh.${key}`)
    assert.ok(dictionaries.en[key].trim().length > 0, `en.${key}`)
  }

  const injected = definition.inject()
  assert.equal(injected.configForm, form)
  const ops = [{ op: 'set', path: ['projectRoot'], value: 'D:\\work' }]
  assert.equal(await injected.onMutate(ops, 'rev-1'), true)
  assert.equal(await injected.onMutate(ops), true)
  assert.deepEqual(calls, [[ops, 'rev-1'], [ops]])
})

test('代码索引页统计卡片：从 overview.metrics 读取累计调用次数与召回文本字节，缺失或非法时显示占位信息', () => {
  const { summarizeUsage, formatBytes } = loadClient().mod.__test
  assert.deepEqual(summarizeUsage(null), { disabled: false, calls: null, bytes: null })
  assert.deepEqual(summarizeUsage({}), { disabled: false, calls: null, bytes: null })
  assert.deepEqual(summarizeUsage({ metrics: null }), { disabled: false, calls: null, bytes: null })
  assert.deepEqual(summarizeUsage({ metrics: { totals: 'nope' } }), { disabled: false, calls: null, bytes: null })
  // 新装用户 / 尚无调用：真实的 0 必须展示为 0，而不是占位符。
  assert.deepEqual(summarizeUsage({ metrics: { enabled: true, totals: { jcodeCalls: 0, jcodeBytes: 0 } } }), { disabled: false, calls: 0, bytes: 0 })
  assert.deepEqual(summarizeUsage({ metrics: { enabled: true, totals: { jcodeCalls: 12, jcodeBytes: 52428 } } }), { disabled: false, calls: 12, bytes: 52428 })
  assert.equal(formatBytes(summarizeUsage({ metrics: { enabled: true, totals: { jcodeCalls: 12, jcodeBytes: 52428 } } }).bytes), '51.2 KB')
  // 关闭统计后核心仍返回历史快照：数值保留，但标记 disabled，界面提示这是关闭前的累计值。
  assert.deepEqual(summarizeUsage({ metrics: { enabled: false, totals: { jcodeCalls: 3, jcodeBytes: 12 } } }), { disabled: true, calls: 3, bytes: 12 })
  // 非法值不能被当成 0、负数或字符串数字展示。
  assert.deepEqual(summarizeUsage({ metrics: { totals: { jcodeCalls: -1, jcodeBytes: '12' } } }), { disabled: false, calls: null, bytes: null })
  assert.deepEqual(summarizeUsage({ metrics: { totals: { jcodeCalls: NaN, jcodeBytes: Infinity } } }), { disabled: false, calls: null, bytes: null })
  assert.deepEqual(summarizeUsage({ metrics: { totals: { jcodeCalls: 2.9, jcodeBytes: 10.7 } } }), { disabled: false, calls: 2, bytes: 10 })
  // 界面接入：索引页统计行必须包含两张新卡片，且只在有 overview 时渲染。
  assert.equal(SOURCE.includes("'panel.stat.usageCalls'"), true)
  assert.equal(SOURCE.includes("'panel.stat.usageBytes'"), true)
  assert.equal(SOURCE.includes('const usage = summarizeUsage(overview)'), true)
  assert.equal(SOURCE.includes('.jci-index-stat-usage'), true)
})

test('代码索引面板派生：体积、耗时、筛选与汇总只统计新鲜可读的数据', () => {
  const { formatBytes, formatElapsed, formatIndexTime, formatDurationMs, summarizeProjects, filterOverviewProjects, phaseLabel, formatJobProgress, canScheduleIndex, overviewPollInterval, freshnessNotice, jobDiagnostics, maintenanceStatusLabel, maintenanceTriggerLabel, canCheckpointWal, autoMaintenanceNotice } = loadClient().mod.__test
  assert.equal(formatBytes(0), '0 B')
  assert.equal(formatBytes(-1), '—')
  assert.equal(formatBytes(1024), '1.0 KB')
  assert.equal(formatBytes(1536), '1.5 KB')
  assert.equal(formatBytes(1024 * 1024), '1.0 MB')
  assert.equal(formatBytes(5 * 1024 ** 3), '5.0 GB')
  assert.equal(formatBytes(undefined), '—')
  assert.equal(formatElapsed(500), '0s')
  assert.equal(formatElapsed(65_000), '1m 05s')
  assert.equal(formatElapsed(3_661_000), '1h 01m')
  assert.equal(formatIndexTime(0), '')
  assert.equal(formatIndexTime(null), '')
  assert.match(formatIndexTime(1797669037566), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
  assert.equal(formatDurationMs(0), '0 ms')
  assert.equal(formatDurationMs(182.6), '183 ms')
  assert.equal(formatDurationMs(1500), '1s')
  assert.equal(formatDurationMs(65_000), '1m 05s')
  assert.equal(formatDurationMs(-1), '—')
  assert.equal(formatDurationMs('n/a'), '—')
  const projects = [
    { state: 'ready', storage: { totalBytes: 2048, walBytes: 128, freeBytesEstimate: 64 }, stats: { available: true, symbols: 10, files: 2 } },
    { state: 'indexing', storage: { totalBytes: 512 }, stats: { available: true, symbols: 5, files: 1 } },
    { state: 'stale', storage: { totalBytes: 700, walBytes: 200, freeBytesEstimate: 100 }, stats: { available: true, symbols: 100, files: 20 } },
    { state: 'unknown', storage: { totalBytes: 300, walBytes: 8 }, stats: { available: true, symbols: 3, files: 1 } },
    { state: 'unavailable', storage: { totalBytes: 50, walBytes: 2 }, stats: { available: true, symbols: 8, files: 2 } },
    { state: 'error', storage: { totalBytes: 100 }, stats: { available: true, symbols: 4, files: 1 } },
    { state: 'unindexed', storage: { totalBytes: 0 }, stats: { available: false, symbols: 0, files: 0 } },
    { state: 'empty', storage: { totalBytes: 100, walBytes: 16, freeBytesEstimate: 32 }, stats: { available: true, symbols: 0, files: 0 } },
    null,
  ]
  assert.deepEqual(summarizeProjects(projects), { total: 8, ready: 1, indexing: 1, stale: 1, unavailable: 2, unindexed: 2, error: 1, totalBytes: 3810, totalWalBytes: 354, totalFreeBytes: 196, totalSymbols: 10, totalFiles: 2 })
  // 数据可读但不再新鲜的统计不能进入“已就绪符号/文件”总数；磁盘占用仍按实际文件汇总。
  assert.equal(summarizeProjects([{ state: 'ready', stats: { available: false, symbols: 99, files: 8 } }]).totalSymbols, 0)
  assert.equal(filterOverviewProjects(projects, 'all').length, 8)
  assert.deepEqual(filterOverviewProjects(projects, 'ready').map((p) => p.state), ['ready'])
  assert.deepEqual(filterOverviewProjects(projects, 'indexing').map((p) => p.state), ['indexing'])
  assert.deepEqual(filterOverviewProjects(projects, 'stale').map((p) => p.state), ['stale'])
  assert.deepEqual(filterOverviewProjects(projects, 'unavailable').map((p) => p.state), ['unknown', 'unavailable'])
  assert.deepEqual(filterOverviewProjects(projects, 'unindexed').map((p) => p.state), ['unindexed', 'empty'])
  assert.deepEqual(filterOverviewProjects(projects, 'error').map((p) => p.state), ['error'])
  assert.equal(filterOverviewProjects(null, 'all').length, 0)
  const translate = (key) => `T:${key}`
  assert.equal(phaseLabel('queued', translate), 'T:panel.phase.queued')
  assert.equal(phaseLabel('扫描文件', translate), 'T:panel.phase.scan')
  assert.equal(phaseLabel('解析文件', translate), 'T:panel.phase.parse')
  assert.equal(phaseLabel('自定义阶段', translate), '自定义阶段')
  assert.equal(phaseLabel('', translate), '')
  assert.equal(formatJobProgress({ backend: 'core', state: 'running', current: 7, total: 22 }), '7 / 22')
  assert.equal(formatJobProgress({ backend: 'core', state: 'running', current: 30, total: 22 }), '22 / 22')
  assert.equal(formatJobProgress({ backend: 'core', state: 'running', current: 0, total: 0 }), '')
  assert.equal(formatJobProgress({ backend: 'core', state: 'running', current: -1, total: 22 }), '')
  assert.equal(formatJobProgress({ backend: 'cli', state: 'running', current: 7, total: 22 }), '')
  assert.equal(formatJobProgress({ backend: 'core', state: 'success', current: 7, total: 22 }), '')
  assert.equal(canScheduleIndex(null), false)
  assert.equal(canScheduleIndex({ runtimeReady: false }), false)
  assert.equal(canScheduleIndex({ runtimeReady: true }), true)
  assert.equal(canScheduleIndex({ runtimeReady: true, service: { available: true } }), true)
  assert.equal(canScheduleIndex({ runtimeReady: true, service: { available: false, legacyFallback: true } }), true)
  assert.equal(canScheduleIndex({ runtimeReady: true, service: { available: false, legacyFallback: false } }), false)
  // 启动竞态：首次请求失败/核心尚未就绪时必须持续轮询，避免永久停在“服务不可用”。
  assert.equal(overviewPollInterval(null, ''), 2000)
  assert.equal(overviewPollInterval({ service: { available: true }, projects: [] }, 'network down'), 2000)
  assert.equal(overviewPollInterval({ service: { available: false, legacyFallback: false }, projects: [] }, ''), 2500)
  assert.equal(overviewPollInterval({ service: { available: false, legacyFallback: true }, projects: [] }, ''), 2500)
  assert.equal(overviewPollInterval({ service: { available: true }, projects: [{ state: 'ready' }] }, ''), 0)
  assert.equal(overviewPollInterval({ service: { available: true }, projects: [{ state: 'indexing' }] }, ''), 1500)
  assert.equal(overviewPollInterval({ service: { available: false }, projects: [{ state: 'indexing' }] }, ''), 1500)
  assert.equal(overviewPollInterval({ service: { available: true }, projects: [{ state: 'ready', maintenance: { state: 'checkpointing' } }] }, ''), 1500)
  assert.equal(overviewPollInterval({ service: { available: true }, projects: [{ state: 'ready', maintenance: { state: 'idle' } }] }, ''), 0)

  const tv = (key, vars) => vars ? `${key}[${JSON.stringify(vars)}]` : key
  assert.equal(freshnessNotice({ state: 'ready' }, tv), '')
  const scope = freshnessNotice({ state: 'stale', freshness: { detection: 'scope_changed', reason: 'includes changed' } }, tv)
  assert.match(scope, /^panel\.fresh\.scopeChanged\npanel\.fresh\.detail\[/)
  assert.match(scope, /includes changed/)
  assert.equal(freshnessNotice({ state: 'stale', freshness: { detection: 'legacy' } }, tv), 'panel.fresh.legacy')
  assert.equal(freshnessNotice({ state: 'stale' }, tv), 'panel.staleNotice')
  assert.equal(freshnessNotice({ state: 'unavailable' }, tv), 'panel.unavailableNotice')
  assert.equal(freshnessNotice({ state: 'unknown' }, tv), 'panel.unknownNotice')
  const configReason = freshnessNotice({ state: 'unknown', freshness: { detection: 'config_error', reason: 'bad include pattern' } }, tv)
  assert.match(configReason, /^panel\.fresh\.configError\[/)
  assert.match(configReason, /bad include pattern/)
  assert.match(freshnessNotice({ state: 'unknown', freshness: { detection: 'config_error' } }, tv), /panel\.fresh\.configErrorFallback/)
  assert.equal(maintenanceStatusLabel({ status: 'done' }, tv), 'panel.maintenance.status.done')
  assert.equal(maintenanceStatusLabel({ status: 'partial' }, tv), 'panel.maintenance.status.partial')
  assert.equal(maintenanceStatusLabel({ status: 'failed' }, tv), 'panel.maintenance.status.failed')
  assert.equal(maintenanceStatusLabel({ status: 'custom' }, tv), 'custom')
  assert.equal(maintenanceStatusLabel(null, tv), 'panel.unknown')
  assert.equal(maintenanceTriggerLabel('auto_reindex', tv), 'panel.maintenance.trigger.auto_reindex')
  assert.equal(maintenanceTriggerLabel('manual', tv), 'panel.maintenance.trigger.manual')
  assert.match(maintenanceTriggerLabel('watcher', tv), /^panel\.maintenance\.trigger\.other\[/)
  assert.equal(canCheckpointWal(null), false)
  assert.equal(canCheckpointWal({ state: 'ready', maintenance: { state: 'idle' } }), true)
  assert.equal(canCheckpointWal({ state: 'stale', maintenance: { state: 'idle' } }), true)
  assert.equal(canCheckpointWal({ state: 'indexing', maintenance: { state: 'idle' } }), false)
  assert.equal(canCheckpointWal({ state: 'unavailable', maintenance: { state: 'idle' } }), false)
  assert.equal(canCheckpointWal({ state: 'ready', maintenance: { state: 'checkpointing' } }), false)
  assert.equal(canCheckpointWal({ state: 'ready', maintenance: null }), false)
  const checkDone = autoMaintenanceNotice({ status: 'done', reclaimedBytes: 2048 }, tv)
  assert.equal(checkDone.kind, 'success')
  assert.match(checkDone.text, /panel\.maintenance\.autoDone.*2\.0 KB/)
  const checkPartial = autoMaintenanceNotice({ status: 'partial', reclaimedBytes: 1024 }, tv)
  assert.equal(checkPartial.kind, 'warning')
  assert.match(checkPartial.text, /panel\.maintenance\.autoPartial.*1\.0 KB/)
  const checkFailed = autoMaintenanceNotice({ status: 'failed', message: 'disk is busy' }, tv)
  assert.equal(checkFailed.kind, 'error')
  assert.match(checkFailed.text, /disk is busy/)
  assert.equal(autoMaintenanceNotice(null, tv), null)
  // —— 2.6.3：AST 用法证据状态（ast_usage_missing / ast_usage_incomplete）——
  const astMissing = freshnessNotice({ state: 'stale', freshness: { detection: 'ast_usage_missing', astUsageVersion: null, astUsageExpectedVersion: '1', astUsageComplete: false, astUsagePendingFiles: null, astUsagePendingSample: [], reason: 'ast_usage_version 缺失' } }, tv)
  assert.match(astMissing, /^panel\.fresh\.astUsageMissing\[/)
  assert.match(astMissing, /"version":"panel\.unknown"/)
  assert.match(astMissing, /"expected":"1"/)
  assert.match(astMissing, /panel\.fresh\.detail/)
  const astMismatch = freshnessNotice({ state: 'stale', freshness: { detection: 'ast_usage_version_mismatch', astUsageVersion: '2', astUsageExpectedVersion: '1', astUsageComplete: false, reason: '版本不匹配' } }, tv)
  assert.match(astMismatch, /^panel\.fresh\.astUsageMissing\[.*"version":"2"/)
  const astPending = freshnessNotice({ state: 'stale', freshness: { detection: 'ast_usage_incomplete', astUsageComplete: false, astUsagePendingFiles: 3, astUsagePendingSample: ['src/A.java', 'src/B.java'], reason: '有 3 个文件解析失败' } }, tv)
  assert.match(astPending, /^panel\.fresh\.astUsageIncomplete\[/)
  assert.match(astPending, /"count":3/)
  assert.match(astPending, /panel\.fresh\.pendingSample\[.*src\/A\.java、src\/B\.java/)
  assert.match(astPending, /panel\.fresh\.detail/)
  const astPendingUnknownCount = freshnessNotice({ state: 'stale', freshness: { detection: 'ast_usage_incomplete', astUsageComplete: false, astUsagePendingFiles: null } }, tv)
  assert.equal(astPendingUnknownCount, 'panel.fresh.astUsageIncompleteFallback')
  // 即使核心只返回 fresh + ast_usage_complete:false，也不显示通用“已过期”文案，而是明示 AST 证据不完整。
  assert.equal(freshnessNotice({ state: 'stale', freshness: { detection: 'fresh', astUsageComplete: false } }, tv), 'panel.fresh.astUsageEvidenceIncomplete')
  // 旧核心没有 AST 字段：原有语义不变。
  assert.equal(freshnessNotice({ state: 'stale', freshness: { detection: 'legacy' } }, tv), 'panel.fresh.legacy')
  assert.equal(freshnessNotice({ state: 'stale', freshness: { astUsageComplete: null } }, tv), 'panel.staleNotice')
  assert.deepEqual(jobDiagnostics({ warnings: ['w1', 3, '  '], errors: ['A.java: 解析失败'], astUsagePendingFiles: ['A.java'] }), { warnings: ['w1'], errors: ['A.java: 解析失败'], pending: ['A.java'] })
  assert.deepEqual(jobDiagnostics({ warnings: 'n/a', errors: null, astUsagePendingFiles: undefined }), { warnings: [], errors: [], pending: [] })
  assert.deepEqual(jobDiagnostics(null), { warnings: [], errors: [], pending: [] })
})

test('代码索引面板只展示核心报告的真实阶段/计数，并在运行时缺失或控制面不可用时禁用重建', () => {
  // 下载进度是主机真实提供的百分比；索引任务本身没有百分比推算。
  assert.equal(SOURCE.includes('function formatJobProgress(job)'), true)
  assert.equal(SOURCE.includes('function overviewPollInterval(overview, error)'), true)
  assert.equal(SOURCE.includes("role: project.state === 'stale' ? 'status' : 'alert'"), true)
  assert.equal(SOURCE.includes("const stateKey = configError ? 'panel.state.configError' : astEvidenceStale ? 'panel.state.staleAst' : `panel.state.${project.state || 'unindexed'}`"), true)
  assert.equal(SOURCE.includes('function jobDiagnostics(job)'), true)
  assert.equal(SOURCE.includes("`jci-index-job${hasRemarks ? ' jci-index-job-warn' : ''}`"), true)
  assert.equal(SOURCE.includes("panel.finishedPending"), true)
  assert.equal(SOURCE.includes("panel.finishedWithWarnings"), true)
  assert.equal(SOURCE.includes("panel.jobDetails"), true)
  assert.equal(SOURCE.includes("panel.job.warnings"), true)
  assert.equal(SOURCE.includes("panel.job.errors"), true)
  assert.equal(SOURCE.includes("panel.job.pending"), true)
  assert.equal(SOURCE.includes("panel.state.staleAst"), true)
  assert.equal(SOURCE.includes("remarks.pending.length > 0"), true)
  assert.equal(SOURCE.includes("'panel.staleNotice'"), true)
  assert.equal(SOURCE.includes("'panel.unavailableNotice'"), true)
  assert.equal(SOURCE.includes("'panel.unknownNotice'"), true)
  assert.equal(SOURCE.includes('disabled: running || !canSchedule || Boolean(busy) || Boolean(confirmRemove)'), true)
  assert.equal(SOURCE.includes("action: 'overview'"), true)
  assert.equal(SOURCE.includes("action: 'reindex'"), true)
  assert.equal(SOURCE.includes("action: 'addWorkspace'"), true)
  assert.equal(SOURCE.includes("action: 'removeWorkspace'"), true)
  assert.equal(SOURCE.includes("action: 'checkpointWal'"), true)
  assert.equal(SOURCE.includes("const automatic = autoMaintenanceNotice(job && job.maintenance, t)"), true)
  assert.equal(SOURCE.includes("const freshnessText = freshnessNotice(project, t)"), true)
  assert.equal(SOURCE.includes("!canCheckpointWal(project)"), true)
  assert.equal(SOURCE.includes("mode: 'reindex'"), false)
  assert.equal(SOURCE.includes("const styleSheet = h('style', null, CSS)"), true)
  assert.equal((SOURCE.match(/styleSheet/g) || []).length, 9)
  // 主面板根容器必须自己成为滚动区：DSH 的 main 槽位会裁剪超出视口的内容。
  const pageRule = SOURCE.match(/\.jci-index-page \{([^}]*)\}/)
  assert.ok(pageRule)
  assert.match(pageRule[1], /height: 100%/)
  assert.match(pageRule[1], /min-height: 0/)
  assert.match(pageRule[1], /overflow-y: auto/)
})

test('工作区右键菜单项带 JCodeIndex 品牌图标，图标槽渲染同一内嵌 SVG', async () => {
  const recordingReact = {
    ...fakeReact,
    createElement: (type, props, ...children) => ({ type, props, children }),
  }
  const { mod } = loadClient(recordingReact)
  const { ctx, state } = makeApplyCtx(makeForm().form)
  mod.apply(ctx)

  const iconRegistration = state.registrations.find(({ definition }) => definition.name === 'contextMenu.icon')
  assert.ok(iconRegistration)
  assert.equal(iconRegistration.definition.key, 'dsh-jcodeindex.mark')

  let tracked = false
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    assert.equal(url, '/api/jcodeindex/rpc')
    assert.equal(JSON.parse(init.body).action, 'membership')
    return { ok: true, status: 200, json: async () => ({ ok: true, tracked }) }
  }
  try {
    const untracked = await state.menus[0].resolve({ path: 'E:\\work\\demo', displayTitle: 'demo' })
    assert.deepEqual(untracked.map(({ id }) => id), ['dsh-jcodeindex.enable'])
    for (const action of untracked) {
      assert.equal(action.icon.key, 'dsh-jcodeindex.mark')
      assert.match(action.icon.src, /^data:image\/svg\+xml;base64,/)
    }

    const rendered = iconRegistration.component({ icon: untracked[0].icon })
    assert.equal(rendered.type, 'img')
    assert.equal(rendered.props.src, untracked[0].icon.src)
    assert.equal(rendered.props.width, 14)
    assert.equal(rendered.props.height, 14)
    assert.equal(rendered.props.alt, '')
    assert.equal(rendered.props.draggable, false)
    assert.equal(rendered.props['aria-hidden'], 'true')

    tracked = true
    const indexed = await state.menus[0].resolve({ kind: 'workspace', value: { path: 'E:\\work\\demo' } })
    assert.deepEqual(indexed.map(({ id }) => id), ['dsh-jcodeindex.reindex', 'dsh-jcodeindex.remove'])
    for (const action of indexed) assert.deepEqual(action.icon, untracked[0].icon)

    const decoded = Buffer.from(untracked[0].icon.src.split(',')[1], 'base64').toString('utf8')
    assert.equal(decoded, readFileSync(new URL('../icon.svg', import.meta.url), 'utf8'), '内嵌图标应与插件品牌图标一致')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('工作区右键“启用索引”自动提示后台索引已启动或为何未启动', async () => {
  const { mod } = loadClient()
  const originalFetch = globalThis.fetch
  let addResponse = { ok: true, changed: true, name: 'demo', indexStarted: true }
  const calls = []
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    calls.push(body)
    if (body.action === 'membership') return { ok: true, status: 200, json: async () => ({ ok: true, tracked: false }) }
    if (body.action === 'addWorkspace') return { ok: true, status: 200, json: async () => addResponse }
    throw new Error(`unexpected action: ${body.action}`)
  }
  try {
    const started = makeApplyCtx(makeForm().form)
    mod.apply(started.ctx)
    const enable = (await started.state.menus[0].resolve({ path: 'E:\\work\\demo', displayTitle: 'demo' }))[0]
    await enable.run()
    assert.deepEqual(calls.at(-1), { action: 'addWorkspace', path: 'E:\\work\\demo', title: 'demo' })
    assert.equal(started.state.notes.length, 1)
    assert.equal(started.state.notes[0].ok, true)
    assert.match(started.state.notes[0].text, /已启用 JCodeIndex 索引并开始后台索引：demo/)

    addResponse = { ok: true, changed: true, name: 'demo', indexStarted: false, indexError: '未找到可用的 Java 21+ 运行时' }
    const failed = makeApplyCtx(makeForm().form)
    mod.apply(failed.ctx)
    const retry = (await failed.state.menus[0].resolve({ path: 'E:\\work\\demo', displayTitle: 'demo' }))[0]
    await retry.run()
    assert.equal(failed.state.notes.length, 1)
    assert.equal(failed.state.notes[0].ok, false)
    assert.match(failed.state.notes[0].text, /已启用 JCodeIndex 索引，但未能自动开始索引：demo/)
    assert.match(failed.state.notes[0].text, /未找到可用的 Java 21\+ 运行时/)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('apply 在 configForms 缺失、get 抛错或返回空值时安静降级，不抛异常', () => {
  const { mod } = loadClient()

  assert.doesNotThrow(() => mod.apply({ locale: { register: () => () => {} }, effect: (cb) => cb() }))

  const throwing = makeApplyCtx(null)
  throwing.ctx.configForms.get = () => {
    throw new Error('row not ready')
  }
  assert.doesNotThrow(() => mod.apply(throwing.ctx))
  assert.equal(throwing.state.registrations.some(({ definition }) => definition.name === 'plugins.bundle.config'), false)

  const missingForm = makeApplyCtx(null)
  assert.doesNotThrow(() => mod.apply(missingForm.ctx))
  assert.equal(missingForm.state.registrations.some(({ definition }) => definition.name === 'plugins.bundle.config'), false)
})

test('makeDraft 默认值、多项目推导、环境变量排序与秒换算', () => {
  const { makeDraft } = loadClient().mod.__test
  const empty = makeDraft(undefined)
  assert.deepEqual(empty, {
    mode: 'single',
    projectRoot: '',
    projects: [{ name: '', root: '' }],
    javaPath: '',
    nativePath: '',
    runtimeMode: 'auto',
    jarPath: '',
    toolProfile: 'core',
    toolLoading: 'eager',
    autoIndex: true,
    proactiveHints: true,
    promptGuidance: true,
    metricsEnabled: true,
    reportsDir: '',
    startup: '60',
    toolCall: '600',
    envText: '',
  })

  const multi = makeDraft({
    projectRoot: 'ignored-while-projects-exist',
    projects: [{ name: 'alpha', root: 'D:\\alpha' }, { name: 'beta', root: 'D:\\beta' }],
    javaPath: 'C:\\jdk-21\\bin\\java.exe',
    jarPath: 'D:\\custom.jar',
    toolLoading: 'eager',
    startupTimeoutMs: 1500,
    toolCallTimeoutMs: 900000,
    env: { ZED: 'last', ALPHA: 'first' },
  })
  assert.equal(multi.mode, 'multi')
  assert.equal(multi.toolProfile, 'core')
  assert.equal(makeDraft({ toolLoading: 'eager' }).toolLoading, 'eager')
  assert.equal(makeDraft({ toolProfile: 'full' }).toolProfile, 'full')
  assert.equal(makeDraft({ toolProfile: 'full' }).toolLoading, 'on-demand')
  assert.equal(makeDraft({ toolProfile: 'full', toolLoading: 'eager' }).toolLoading, 'eager')
  assert.equal(makeDraft({ toolProfile: 'bogus' }).toolProfile, 'core')
  assert.equal(makeDraft({ toolLoading: 'bogus' }).toolLoading, 'eager')
  assert.deepEqual(multi.projects, [{ name: 'alpha', root: 'D:\\alpha' }, { name: 'beta', root: 'D:\\beta' }])
  assert.equal(multi.toolLoading, 'eager')
  assert.equal(multi.startup, '1.5')
  assert.equal(multi.toolCall, '900')
  assert.equal(multi.envText, 'ALPHA=first\nZED=last')

  const single = makeDraft({ projectRoot: 'D:\\solo', projects: [] })
  assert.equal(single.mode, 'single')
  assert.equal(single.projectRoot, 'D:\\solo')
  assert.deepEqual(single.projects, [{ name: '', root: '' }])
})

test('draftEquals 比较全部字段及项目行', () => {
  const { makeDraft, draftEquals } = loadClient().mod.__test
  const a = makeDraft({ projectRoot: 'D:\\solo', projects: [] })
  assert.equal(draftEquals(a, makeDraft({ projectRoot: 'D:\\solo' })), true)
  assert.equal(draftEquals(a, null), false)
  assert.equal(draftEquals(a, { ...a, projectRoot: 'D:\\other' }), false)
  assert.equal(draftEquals(a, { ...a, toolLoading: 'on-demand' }), false)
  assert.equal(draftEquals(a, { ...a, toolProfile: 'full' }), false)
  assert.equal(draftEquals(a, { ...a, nativePath: 'D:\\bin\\jindexer.exe' }), false)
  assert.equal(draftEquals(a, { ...a, runtimeMode: 'native' }), false)
  assert.equal(draftEquals(a, { ...a, envText: 'A=1' }), false)
  const m = makeDraft({ projects: [{ name: 'a', root: 'r' }, { name: 'b', root: 's' }] })
  assert.equal(draftEquals(m, { ...m, projects: [...m.projects] }), true)
  assert.equal(draftEquals(m, { ...m, projects: [m.projects[0], { ...m.projects[1], root: 'changed' }] }), false)
  assert.equal(draftEquals(m, { ...m, projects: [m.projects[0]] }), false)
})

test('parseSeconds 只接受非负数、最多三位小数', () => {
  const { parseSeconds } = loadClient().mod.__test
  assert.equal(parseSeconds('60'), 60)
  assert.equal(parseSeconds(' 1.5 '), 1.5)
  assert.equal(parseSeconds('0.001'), 0.001)
  assert.equal(parseSeconds('3600'), 3600)
  for (const bad of ['', 'abc', '-1', '1.', '.5', '1.2345', '1e2', 'NaN', 'Infinity', '1,5']) {
    assert.equal(Number.isNaN(parseSeconds(bad)), true, `应拒绝 ${JSON.stringify(bad)}`)
  }
})

test('parseEnv 解析 KEY=VALUE，保留值里的等号，并按行报告错误', () => {
  const { parseEnv } = loadClient().mod.__test
  const ok = parseEnv('# 注释\n\nINDEXER_THREADS = 4 \nJAVA_OPTS=-Xmx1g -Dname=a=b\n  QUOTED = "hello"  \n')
  assert.deepEqual(ok.errors, [])
  assert.deepEqual(ok.env, { INDEXER_THREADS: '4', JAVA_OPTS: '-Xmx1g -Dname=a=b', QUOTED: '"hello"' })

  const bad = parseEnv('A=1\nBAD LINE\n1BAD=x\nA=2\n=oops\nGOOD=ok')
  assert.deepEqual(bad.env, { A: '1', GOOD: 'ok' })
  assert.deepEqual(bad.errors, [
    { key: 'error.envFormat', vars: { line: 2 } },
    { key: 'error.envKey', vars: { line: 3 } },
    { key: 'error.envDuplicate', vars: { key: 'A' } },
    { key: 'error.envFormat', vars: { line: 5 } },
  ])
})

test('validateDraft 默认 draft 有效并换算默认毫秒值', () => {
  const { makeDraft, validateDraft } = loadClient().mod.__test
  const result = validateDraft(makeDraft({}))
  assert.equal(result.valid, true)
  assert.deepEqual(result.errors, {})
  assert.equal(result.startupMs, 60000)
  assert.equal(result.toolCallMs, 600000)
  assert.deepEqual(result.env, {})
})

test('validateDraft 校验启动超时 1–300 秒与调用超时 1–3600 秒', () => {
  const { makeDraft, validateDraft } = loadClient().mod.__test
  const base = makeDraft({})
  for (const bad of ['', '0', '0.5', '301', '1.2345', '60s', '-1', '1e2']) {
    const result = validateDraft({ ...base, startup: bad })
    assert.equal(result.valid, false, bad)
    assert.deepEqual(result.errors.startup, { key: 'error.timeoutRange', vars: { min: 1, max: 300 } })
    assert.equal(result.startupMs, null)
  }
  for (const [value, ms] of [['1', 1000], ['1.234', 1234], ['300', 300000]]) {
    assert.equal(validateDraft({ ...base, startup: value }).valid, true, value)
    assert.equal(validateDraft({ ...base, startup: value }).startupMs, ms, value)
  }
  for (const bad of ['', '0', '0.5', '3601', '600.1234', 'abc']) {
    const result = validateDraft({ ...base, toolCall: bad })
    assert.equal(result.valid, false, bad)
    assert.deepEqual(result.errors.toolCall, { key: 'error.timeoutRange', vars: { min: 1, max: 3600 } })
  }
  assert.equal(validateDraft({ ...base, toolCall: '3600' }).toolCallMs, 3600000)
  assert.equal(validateDraft({ ...base, toolCall: '600' }).toolCallMs, 600000)
})

test('validateDraft 校验多项目名称非空且唯一、根目录非空，并裁剪首尾空白', () => {
  const { makeDraft, validateDraft } = loadClient().mod.__test
  const valid = makeDraft({
    projects: [{ name: ' alpha ', root: ' D:\\alpha ' }, { name: 'beta', root: 'D:\\beta' }],
  })
  assert.equal(validateDraft(valid).valid, true)

  const bad = makeDraft({
    projects: [
      { name: '', root: '' },
      { name: 'dup', root: 'D:\\a' },
      { name: ' dup ', root: 'D:\\b' },
      { name: 'ok', root: '   ' },
    ],
  })
  const result = validateDraft(bad)
  assert.equal(result.valid, false)
  assert.deepEqual(result.errors['projects.0.name'], { key: 'error.projectNameRequired' })
  assert.deepEqual(result.errors['projects.0.root'], { key: 'error.projectRootRequired' })
  assert.deepEqual(result.errors['projects.1.name'], { key: 'error.projectDuplicate' })
  assert.deepEqual(result.errors['projects.2.name'], { key: 'error.projectDuplicate' })
  assert.equal(result.errors['projects.3.name'], undefined)
  assert.deepEqual(result.errors['projects.3.root'], { key: 'error.projectRootRequired' })

  const empty = { ...makeDraft({}), mode: 'multi', projects: [] }
  assert.deepEqual(validateDraft(empty).errors.projects, { key: 'error.projectsEmpty' })

  // 单项目模式忽略残留的 projects 草稿
  const single = { ...makeDraft({ projectRoot: 'D:\\solo' }), projects: [{ name: '', root: '' }] }
  assert.equal(validateDraft(single).valid, true)
})

test('validateDraft 拒绝非法 toolLoading 与 toolProfile，并汇总环境变量错误', () => {
  const { makeDraft, validateDraft } = loadClient().mod.__test
  const base = makeDraft({})
  assert.deepEqual(validateDraft({ ...base, toolLoading: 'lazy' }).errors.toolLoading, { key: 'error.toolLoading' })
  assert.deepEqual(validateDraft({ ...base, toolProfile: 'minimal' }).errors.toolProfile, { key: 'error.toolProfile' })
  const envBad = validateDraft({ ...base, envText: 'GOOD=1\nnot a pair' })
  assert.equal(envBad.valid, false)
  assert.deepEqual(envBad.errors.env, { key: 'error.envFormat', vars: { line: 2 } })
  assert.deepEqual(envBad.env, { GOOD: '1' })
})

test('desiredConfig 生成裁剪后、环境变量键有序的完整配置值', () => {
  const { makeDraft, validateDraft, desiredConfig } = loadClient().mod.__test
  const draft = {
    ...makeDraft({}),
    projectRoot: '  D:\\solo  ',
    javaPath: ' C:\\jdk-21\\bin\\java.exe ',
    nativePath: ' D:\\bin\\jindexer.exe ',
    runtimeMode: 'native',
    jarPath: ' D:\\custom.jar ',
    toolProfile: 'full',
    toolLoading: 'eager',
    startup: '1.5',
    toolCall: '900',
    envText: 'ZED=last\nALPHA = first ',
  }
  const desired = desiredConfig(draft, validateDraft(draft))
  assert.deepEqual(desired, {
    projectRoot: 'D:\\solo',
    projects: [],
    javaPath: 'C:\\jdk-21\\bin\\java.exe',
    nativePath: 'D:\\bin\\jindexer.exe',
    runtimeMode: 'native',
    jarPath: 'D:\\custom.jar',
    toolProfile: 'full',
    toolLoading: 'eager',
    autoIndex: true,
    proactiveHints: true,
    promptGuidance: true,
    metricsEnabled: true,
    reportsDir: '.jindexer/reports',
    startupTimeoutMs: 1500,
    toolCallTimeoutMs: 900000,
    env: { ALPHA: 'first', ZED: 'last' },
  })
  assert.deepEqual(Object.keys(desired.env), ['ALPHA', 'ZED'])

  const multi = {
    ...makeDraft({ projects: [{ name: ' alpha ', root: ' D:\\alpha ' }, { name: 'beta', root: ' D:\\beta ' }] }),
    projectRoot: 'ignored',
  }
  const multiDesired = desiredConfig(multi, validateDraft(multi))
  assert.equal(multiDesired.projectRoot, '')
  assert.deepEqual(multiDesired.projects, [{ name: 'alpha', root: 'D:\\alpha' }, { name: 'beta', root: 'D:\\beta' }])
})

test('canonicalConfig 归一化默认值并按 key 排序 env，可与 desiredConfig 比较', () => {
  const { makeDraft, validateDraft, desiredConfig, canonicalConfig, configsEqual } = loadClient().mod.__test
  const draft = { ...makeDraft({}), projectRoot: ' D:\\new ', envText: 'B=2\nA=1' }
  const desired = desiredConfig(draft, validateDraft(draft))
  const normalized = canonicalConfig({ projectRoot: 'D:\\new', env: { B: '2', A: '1' } })
  assert.deepEqual(Object.keys(normalized.env), ['A', 'B'])
  assert.equal(configsEqual(normalized, desired), true)
  assert.equal(configsEqual(normalized, { ...desired, toolLoading: 'on-demand' }), false)
  assert.equal(configsEqual(normalized, { ...desired, toolProfile: 'full' }), false)
  assert.equal(configsEqual(normalized, { ...desired, startupTimeoutMs: 60001 }), false)
  assert.equal(configsEqual(normalized, { ...desired, projects: [{ name: 'x', root: 'y' }] }), false)
})

test('buildOps 无变化返回空 ops；只发送与基线不同的字段', () => {
  const { makeDraft, validateDraft, buildOps } = loadClient().mod.__test
  const values = {
    projectRoot: 'D:\\solo',
    projects: [],
    javaPath: '',
    jarPath: '',
    toolLoading: 'on-demand',
    startupTimeoutMs: 60000,
    toolCallTimeoutMs: 600000,
    env: {},
  }
  const unchanged = buildOps(values, makeDraft(values))
  assert.equal(unchanged.ok, true)
  assert.deepEqual(unchanged.ops, [])

  const edited = {
    ...makeDraft(values),
    projectRoot: ' D:\\moved ',
    javaPath: ' C:\\jdk\\bin\\java.exe ',
    nativePath: ' D:\\bin\\jindexer.exe ',
    runtimeMode: 'native',
    jarPath: ' D:\\custom.jar ',
    toolLoading: 'eager',
    startup: '75',
    toolCall: '900',
    envText: '# threads\nINDEXER_THREADS=4\nA=1',
  }
  const result = buildOps(values, edited)
  assert.equal(result.ok, true)
  const byPath = Object.fromEntries(result.ops.map((op) => [op.path.join('.'), op.value]))
  assert.deepEqual(Object.keys(byPath).sort(), ['env', 'jarPath', 'javaPath', 'nativePath', 'projectRoot', 'runtimeMode', 'startupTimeoutMs', 'toolCallTimeoutMs', 'toolLoading'])
  assert.deepEqual(byPath, {
    projectRoot: 'D:\\moved',
    javaPath: 'C:\\jdk\\bin\\java.exe',
    nativePath: 'D:\\bin\\jindexer.exe',
    runtimeMode: 'native',
    jarPath: 'D:\\custom.jar',
    toolLoading: 'eager',
    startupTimeoutMs: 75000,
    toolCallTimeoutMs: 900000,
    env: { A: '1', INDEXER_THREADS: '4' },
  })
  for (const op of result.ops) {
    assert.equal(op.op, 'set')
    assert.equal(op.path.length, 1)
  }
  assert.deepEqual(result.desired, desiredConfigWith(edited))
  function desiredConfigWith(d) {
    const { desiredConfig } = loadClient().mod.__test
    return desiredConfig(d, validateDraft(d))
  }
})

test('buildOps 忽略环境变量书写顺序与首尾空白差异', () => {
  const { makeDraft, buildOps, validateDraft, desiredConfig, canonicalConfig, configsEqual } = loadClient().mod.__test
  const values = {
    projectRoot: 'D:\\solo',
    projects: [],
    toolLoading: 'on-demand',
    startupTimeoutMs: 60000,
    toolCallTimeoutMs: 600000,
    env: { B: '2', A: '1' },
  }
  const draft = { ...makeDraft(values), envText: 'B=2\nA=1', projectRoot: '  D:\\solo  ' }
  const result = buildOps(values, draft)
  assert.equal(result.ok, true)
  assert.deepEqual(result.ops, [], '仅顺序或空白不同不应产生写入')
  const normalized = canonicalConfig({ ...values, projectRoot: 'D:\\solo' })
  assert.equal(configsEqual(normalized, desiredConfig(draft, validateDraft(draft))), true)
})

test('buildOps 单项目 <-> 多项目切换写入 projects 并清空或设置 projectRoot', () => {
  const { makeDraft, buildOps } = loadClient().mod.__test
  const singleValues = {
    projectRoot: 'D:\\solo',
    projects: [],
    javaPath: '',
    jarPath: '',
    toolLoading: 'on-demand',
    startupTimeoutMs: 60000,
    toolCallTimeoutMs: 600000,
    env: {},
  }
  const toMulti = {
    ...makeDraft(singleValues),
    mode: 'multi',
    projects: [{ name: ' alpha ', root: ' D:\\alpha ' }, { name: 'beta', root: 'D:\\beta' }],
  }
  const multiResult = buildOps(singleValues, toMulti)
  assert.equal(multiResult.ok, true)
  const multiOps = Object.fromEntries(multiResult.ops.map((op) => [op.path[0], op.value]))
  assert.deepEqual(multiOps, {
    projectRoot: '',
    projects: [{ name: 'alpha', root: 'D:\\alpha' }, { name: 'beta', root: 'D:\\beta' }],
  })

  const multiValues = {
    projectRoot: '',
    projects: [{ name: 'alpha', root: 'D:\\alpha' }, { name: 'beta', root: 'D:\\beta' }],
    javaPath: '',
    jarPath: '',
    toolLoading: 'on-demand',
    startupTimeoutMs: 60000,
    toolCallTimeoutMs: 600000,
    env: {},
  }
  const toSingle = {
    ...makeDraft(multiValues),
    mode: 'single',
    projectRoot: '  D:\\new-solo  ',
  }
  const singleResult = buildOps(multiValues, toSingle)
  assert.equal(singleResult.ok, true)
  const singleOps = Object.fromEntries(singleResult.ops.map((op) => [op.path[0], op.value]))
  assert.deepEqual(singleOps, { projectRoot: 'D:\\new-solo', projects: [] })
})

test('buildOps 遇到无效草稿返回 ok:false、errors 且绝不生成 ops', () => {
  const { makeDraft, buildOps } = loadClient().mod.__test
  const base = makeDraft({})
  const invalidStartup = { ...base, startup: '301' }
  const result = buildOps({}, invalidStartup)
  assert.equal(result.ok, false)
  assert.deepEqual(result.ops, [])
  assert.equal(result.desired, null)
  assert.deepEqual(result.errors.startup, { key: 'error.timeoutRange', vars: { min: 1, max: 300 } })

  const invalidProjects = { ...base, mode: 'multi', projects: [{ name: 'a', root: 'r' }, { name: 'a', root: 's' }] }
  const result2 = buildOps({}, invalidProjects)
  assert.equal(result2.ok, false)
  assert.deepEqual(result2.ops, [])
  assert.equal(result2.errors['projects.0.name'].key, 'error.projectDuplicate')
  assert.equal(result2.errors['projects.1.name'].key, 'error.projectDuplicate')
})

test('buildOps 切换工具档位时写入 toolProfile，并按新档位推导 toolLoading 默认值', () => {
  const { makeDraft, buildOps } = loadClient().mod.__test
  const values = { projectRoot: 'D:\\solo', projects: [], jarPath: '', toolProfile: 'core', toolLoading: 'eager', startupTimeoutMs: 60000, toolCallTimeoutMs: 600000, env: {} }
  const draft = makeDraft(values)
  // 模拟卡片点击 full：onPick 同时把 toolLoading 设为 full 的默认值 on-demand。
  const edited = { ...draft, toolProfile: 'full', toolLoading: 'on-demand' }
  const result = buildOps(values, edited)
  assert.equal(result.ok, true)
  assert.deepEqual(Object.fromEntries(result.ops.map((op) => [op.path[0], op.value])), { toolProfile: 'full', toolLoading: 'on-demand' })
  // 沿用旧默认 on-demand 的既有配置保持可比：等价归一化后无差异。
  const legacy = { projectRoot: 'D:\\solo', projects: [], env: {}, toolLoading: 'on-demand' }
  assert.deepEqual(buildOps(legacy, makeDraft(legacy)).ops, [])
  // 缺省 toolProfile 的旧配置归一化为 core；显式 full 产生一次档位写入。
  assert.deepEqual(buildOps({ projectRoot: 'D:\\solo' }, { ...makeDraft({ projectRoot: 'D:\\solo' }), toolProfile: 'full', toolLoading: 'on-demand' }).ops.map((op) => op.path[0]), ['toolProfile', 'toolLoading'])
})

test('facade 解析层：brief 信封、verbose 平铺结果、错误与未知输出', () => {
  const { parseFacadePayload, facadeRawText, facadeErrorHintKey, summarizeFacadeReport, FACADE_WIRE_NAMES } = loadClient().mod.__test
  assert.deepEqual(FACADE_WIRE_NAMES, ['jcode_impact', 'jcode_routes', 'jcode_beans', 'jcode_config', 'jcode_audit', 'jcode_index'].map((n) => `mcp__jcodeindex__${n}`))
  assert.equal(facadeRawText({ content: [{ type: 'text', text: 'hello' }, { type: 'text', text: 'world' }] }), 'hello\nworld')
  assert.equal(facadeRawText({ content: 'not-an-array' }), 'not-an-array')

  const brief = {
    answer: '找到 13 条引用（本页 2 条，用 next.cursor 继续）。',
    evidence: [
      { file: 'src/Main.java', line: 12, symbol: 'add', kind: 'CALL' },
      { file: 'src/Util.java', line: 3, symbol: 'add', kind: 'CALL', note: 'test' },
      { file: 'src/Third.java', line: 7, symbol: 'add', kind: 'CALL' },
    ],
    next: { cursor: 'eyJ0IjoiamNvZGVfaW1wYWN0In0' },
    index: { state: 'ready', commit: 'abc', head: 'def', committed_line: null, refreshing: false },
    truncated: true,
    report: { total: 13, pagination: { total: 13, returned: 2, offset: 0, limit: 2, has_more: true, next_offset: 2 } },
  }
  const parsed = parseFacadePayload(JSON.stringify(brief))
  assert.equal(parsed.kind, 'envelope')
  assert.equal(parsed.answer, brief.answer)
  assert.equal(parsed.evidence.length, 3)
  assert.equal(parsed.nextCursor, 'eyJ0IjoiamNvZGVfaW1wYWN0In0')
  assert.equal(parsed.truncated, true)
  assert.equal(parsed.verbose, false)
  assert.equal(parsed.index.state, 'ready')
  assert.equal(parsed.index.refreshing, false)
  assert.equal(parsed.report.total, 13)

  // verbose：信封键之外还有底层平铺字段。
  const verbose = parseFacadePayload(JSON.stringify({ ...brief, truncated: false, next: null, total: 13, references: [{ file: 'x' }], hint_codes: [] }))
  assert.equal(verbose.kind, 'envelope')
  assert.equal(verbose.verbose, true)
  assert.equal(verbose.truncated, false)
  assert.equal(verbose.nextCursor, null)

  // 末页不再显示“继续”。
  const lastPage = parseFacadePayload(JSON.stringify({ ...brief, answer: '找到 13 条引用（本页 1 条）。', next: null, truncated: false }))
  assert.equal(lastPage.kind, 'envelope')
  assert.equal(lastPage.nextCursor, null)
  assert.equal(lastPage.truncated, false)

  // 顶层 JSON-RPC error 与 MCP isError 文本。
  const parsedError = parseFacadePayload(JSON.stringify({ error: { code: -32603, message: 'Tool execution failed: 参数无效: limit 必须是大于 0 的整数' } }))
  assert.equal(parsedError.kind, 'error')
  assert.equal(parsedError.code, -32603)
  assert.equal(parsedError.message, 'Tool execution failed: 参数无效: limit 必须是大于 0 的整数')
  assert.equal(parseFacadePayload('Tool execution failed: invalid_fields: fields 包含未知字段 [x]').kind, 'error')
  assert.equal(parseFacadePayload('{"code":-32602,"message":"tool_not_available_in_full_profile: jcode_index"}').kind, 'error')
  assert.equal(parseFacadePayload('').kind, 'empty')
  assert.equal(parseFacadePayload('plain legacy text').kind, 'raw')
  assert.equal(parseFacadePayload('[1,2,3]').kind, 'raw')
  assert.equal(parseFacadePayload('{"answer":"缺少其它信封键"}').kind, 'raw')
  assert.equal(parseFacadePayload(JSON.stringify({ answer: 'x', evidence: [], next: null, index: {}, truncated: false, report: {} })).kind, 'envelope')

  assert.equal(facadeErrorHintKey('Tool execution failed: tool_not_available_in_core_profile: search_code'), 'view.error.coreUnavailable')
  assert.equal(facadeErrorHintKey('tool_not_available_in_full_profile: jcode_index'), 'view.error.fullUnavailable')
  assert.equal(facadeErrorHintKey('Tool execution failed: invalid_fields: fields 包含未知字段 [nope]'), 'view.error.invalidFields')
  assert.equal(facadeErrorHintKey('Tool execution failed: cursor 与当前工具或查询条件不匹配'), 'view.error.cursor')
  assert.equal(facadeErrorHintKey('Tool execution failed: 无效的 cursor'), 'view.error.cursor')
  assert.equal(facadeErrorHintKey('Tool execution failed: 什么都没说'), 'view.error.generic')

  assert.deepEqual(summarizeFacadeReport({ total: 13, pagination: { total: 13, returned: 2, next_offset: 2, has_more: true } }), [
    { label: 'total', value: '13' }, { label: 'returned', value: '2' }, { label: 'next_offset', value: '2' }, { label: 'has_more', value: 'true' },
  ])
  const auditBits = summarizeFacadeReport(JSON.parse(JSON.stringify({ summary: { total_candidates: 2, uncertain_total: 1, usage_status: 'complete', usage_evidence_complete: true }, total: 2 })))
  assert.ok(auditBits.some((b) => b.label === 'usage_status' && b.value === 'complete'))
  assert.ok(auditBits.some((b) => b.label === 'total' && b.value === '2'))
  assert.deepEqual(auditBits.filter((b) => b.label === 'total').length, 1, '顶层与 pagination 的 total 只显示一次')
  assert.deepEqual(summarizeFacadeReport({ total: 5, pagination: { total: 5, returned: 2, offset: 2, limit: 2, next_offset: 4, has_more: true } }).map((b) => b.label), ['total', 'returned', 'offset', 'limit', 'next_offset', 'has_more'])
  assert.deepEqual(summarizeFacadeReport(null), [])
  assert.deepEqual(summarizeFacadeReport({}), [])
})

test('facade 工具视图用卡片呈现 brief 与错误，未知形态降级为原文', () => {
  const recordingReact = {
    ...fakeReact,
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
  }
  const { mod } = loadClient(recordingReact)
  const View = mod.__test.JCodeIndexFacadeView
  const t = (key) => ({
    'view.title': 'JCodeIndex', 'view.truncated': '当前页不完整', 'view.evidence': '证据', 'view.next': '下一页游标',
    'view.nextHint': '把 next.cursor 原样回传', 'view.nextAbsent': '还有更多但无游标', 'view.index': '索引', 'view.report': '摘要',
    'view.verboseNote': '含 verbose 完整结果', 'view.raw': '原始 JSON', 'view.rawFallback': '原始输出', 'view.errorTitle': '调用失败',
    'view.error.coreUnavailable': '当前 core 档不含该底层工具', 'view.error.fullUnavailable': 'full 档不含 facade', 'view.error.invalidFields': 'fields 有未知字段',
    'view.error.cursor': 'cursor 已失效', 'view.error.generic': '通用错误', 'view.preparing': '准备中', 'view.running': '执行中', 'view.indexRefreshing': '刷新中',
  }[key] || key)
  const wire = 'mcp__jcodeindex__jcode_impact'

  const pending = View({ phase: 'preparing', toolName: wire, t })
  assert.equal(pending.type, 'div')
  assert.equal(pending.props.className, 'jci-fv jci-fv-pending')
  assert.ok(JSON.stringify(pending).includes('准备中'))

  const brief = { answer: '找到 13 条引用（本页 2 条，用 next.cursor 继续）。', evidence: [{ file: 'src/Main.java', line: 12, symbol: 'add', kind: 'CALL' }], next: { cursor: 'next-cursor-token' }, index: { state: 'ready', committed_line: 'HEAD abc', refreshing: false }, truncated: true, report: { total: 13 } }
  const tree = View({ phase: 'result', toolName: wire, t, block: { kind: 'tool-result', isError: false, content: [{ type: 'text', text: JSON.stringify(brief) }] } })
  const json = JSON.stringify(tree)
  assert.equal(tree.props.className, 'jci-fv')
  for (const token of ['JCodeIndex', 'jcode_impact', brief.answer, 'src/Main.java:12', 'add', 'CALL', 'next-cursor-token', '把 next.cursor 原样回传', '当前页不完整', 'HEAD abc', 'total=13', '原始 JSON']) {
    assert.ok(json.includes(token), `卡片应包含 ${token}`)
  }

  const last = View({ phase: 'result', toolName: wire, t, block: { kind: 'tool-result', content: [{ type: 'text', text: JSON.stringify({ ...brief, answer: '找到 13 条引用（本页 1 条）', next: null, truncated: false }) }] } })
  assert.equal(JSON.stringify(last).includes('把 next.cursor 原样回传'), false, '末页无 next.cursor 时不显示继续提示')
  assert.equal(JSON.stringify(last).includes('next-cursor-token'), false)
  assert.equal(last.props.className, 'jci-fv')

  const verboseTree = View({ phase: 'result', toolName: wire, t, block: { kind: 'tool-result', content: [{ type: 'text', text: JSON.stringify({ ...brief, next: null, truncated: false, total: 13, references: [] }) }] } })
  assert.ok(JSON.stringify(verboseTree).includes('含 verbose 完整结果'))
  assert.ok(JSON.stringify(verboseTree).includes('原始 JSON'))

  const errorTree = View({ phase: 'result', toolName: 'mcp__jcodeindex__jcode_index', t, block: { kind: 'tool-result', isError: true, content: [{ type: 'text', text: 'Tool execution failed: tool_not_available_in_core_profile: reindex' }] } })
  assert.equal(errorTree.props.className, 'jci-fv jci-fv-error')
  const errorJson = JSON.stringify(errorTree)
  assert.ok(errorJson.includes('调用失败'))
  assert.ok(errorJson.includes('当前 core 档不含该底层工具'))
  assert.ok(errorJson.includes('tool_not_available_in_core_profile'))

  const rawTree = View({ phase: 'result', toolName: wire, t, block: { kind: 'tool-result', content: [{ type: 'text', text: 'plain legacy output' }] } })
  assert.ok(JSON.stringify(rawTree).includes('原始输出'))
  assert.ok(JSON.stringify(rawTree).includes('plain legacy output'))

  const rpcTree = View({ phase: 'result', toolName: wire, t, block: { kind: 'tool-result', content: [{ type: 'text', text: JSON.stringify({ error: { code: -32603, message: 'Tool execution failed: invalid_fields: fields 包含未知字段 [nope_xyz]' } }) }] } })
  assert.equal(rpcTree.props.className, 'jci-fv jci-fv-error')
  assert.ok(JSON.stringify(rpcTree).includes('fields 有未知字段'))
})

test('M2 配置字段：autoIndex/proactiveHints/promptGuidance/reportsDir 默认值、校验与变更操作', () => {
  const { makeDraft, draftEquals, validateDraft, desiredConfig, canonicalConfig, configsEqual, buildOps } = loadClient().mod.__test
  const draft = makeDraft({})
  assert.equal(draft.autoIndex, true)
  assert.equal(draft.proactiveHints, true)
  assert.equal(draft.promptGuidance, true)
  assert.equal(draft.reportsDir, '')
  assert.equal(draftEquals(draft, { ...draft, autoIndex: false }), false)
  assert.equal(draftEquals(draft, { ...draft, proactiveHints: false }), false)
  assert.equal(draftEquals(draft, { ...draft, promptGuidance: false }), false)
  assert.equal(draftEquals(draft, { ...draft, reportsDir: 'build/reports' }), false)

  assert.equal(validateDraft({ ...draft, reportsDir: 'build/reports' }).valid, true)
  assert.equal(validateDraft({ ...draft, reportsDir: '.jindexer/reports' }).valid, true)
  for (const bad of ['/abs/reports', 'C:\\reports', 'a/../b', '..', 'a/..', 'a\\..\\b']) {
    const checked = validateDraft({ ...draft, reportsDir: bad })
    assert.equal(checked.valid, false, `应拒绝 reportsDir=${bad}`)
    assert.deepEqual(checked.errors.reportsDir, { key: 'm2.reportsDir.error' })
  }

  const defaults = desiredConfig(draft, validateDraft(draft))
  assert.equal(defaults.autoIndex, true)
  assert.equal(defaults.proactiveHints, true)
  assert.equal(defaults.promptGuidance, true)
  assert.equal(defaults.reportsDir, '.jindexer/reports')
  const explicit = desiredConfig({ ...draft, autoIndex: false, proactiveHints: false, promptGuidance: false, reportsDir: ' build/reports ' }, validateDraft(draft))
  assert.equal(explicit.autoIndex, false)
  assert.equal(explicit.proactiveHints, false)
  assert.equal(explicit.promptGuidance, false)
  assert.equal(explicit.reportsDir, 'build/reports')
  assert.equal(configsEqual(canonicalConfig({ projectRoot: '' }), defaults), true)

  const values = { projectRoot: '', projects: [], javaPath: '', nativePath: '', runtimeMode: 'auto', jarPath: '', toolProfile: 'core', toolLoading: 'eager', startupTimeoutMs: 60000, toolCallTimeoutMs: 600000, env: {} }
  const unchanged = buildOps(values, makeDraft(values))
  assert.equal(unchanged.ok, true)
  assert.deepEqual(unchanged.ops, [])
  const ops = buildOps(values, { ...makeDraft(values), autoIndex: false, proactiveHints: false, promptGuidance: false, reportsDir: ' build/reports ' })
  assert.equal(ops.ok, true)
  const byPath = Object.fromEntries(ops.ops.map((op) => [op.path.join('.'), op.value]))
  assert.deepEqual(byPath, { autoIndex: false, proactiveHints: false, promptGuidance: false, reportsDir: 'build/reports' })
  for (const op of ops.ops) {
    assert.equal(op.op, 'set')
    assert.equal(op.path.length, 1)
  }
})

test('facade 解析 3.1.0 index_notice 并在 stale/empty/refreshing 时渲染提示', () => {
  const recordingReact = {
    ...fakeReact,
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
  }
  const { mod } = loadClient(recordingReact)
  const { parseFacadePayload, JCodeIndexFacadeView: View } = mod.__test
  const wire = 'mcp__jcodeindex__jcode_impact'
  const hasClass = (node, cls) => {
    if (!node || typeof node !== 'object') return false
    if (Array.isArray(node)) return node.some((item) => hasClass(item, cls))
    if (node.props && typeof node.props.className === 'string' && node.props.className.split(/\s+/).includes(cls)) return true
    return hasClass(node.children, cls)
  }
  const t = (key) => ({
    'view.title': 'JCodeIndex', 'view.truncated': '当前页不完整', 'view.evidence': '证据', 'view.next': '下一页游标',
    'view.nextHint': '把 next.cursor 原样回传', 'view.nextAbsent': '还有更多但无游标', 'view.index': '索引', 'view.report': '摘要',
    'view.verboseNote': '含 verbose 完整结果', 'view.raw': '原始 JSON', 'view.rawFallback': '原始输出', 'view.errorTitle': '调用失败',
    'view.error.coreUnavailable': '当前 core 档不含该底层工具', 'view.error.fullUnavailable': 'full 档不含 facade', 'view.error.invalidFields': 'fields 有未知字段',
    'view.error.cursor': 'cursor 已失效', 'view.error.generic': '通用错误', 'view.preparing': '准备中', 'view.running': '执行中', 'view.indexRefreshing': '刷新中',
    'view.indexNoticeStale': '索引已过期，后台自动刷新中，结果可能不含刚发生的变更。',
    'view.indexNoticeEmpty': '索引为空或尚未构建，后台正在准备索引，当前结果可能不完整。',
    'view.indexNoticeGeneric': '索引未就绪，结果可能不完整或已过期。',
  }[key] || key)
  const base = { answer: '找到 0 条引用。', evidence: [], next: null, index: { state: 'fresh', refreshing: false, commit: 'abc', head: 'abc', committed_line: 'HEAD abc' }, truncated: false, report: { total: 0 } }
  const stalePayload = {
    ...base,
    index: { state: 'stale', refreshing: true, committed_line: 'HEAD abc' },
    index_notice: { state: 'stale', indexing: false, detection: 'worktree_changed', message: '索引已过期，后台正在自动刷新', index_commit_line: 'HEAD abc' },
  }
  const parsed = parseFacadePayload(JSON.stringify(stalePayload))
  assert.equal(parsed.kind, 'envelope')
  assert.deepEqual(parsed.indexNotice, { state: 'stale', indexing: false, detection: 'worktree_changed', message: '索引已过期，后台正在自动刷新', commitLine: 'HEAD abc' })
  assert.equal(parsed.verbose, false)
  const staleTree = View({ phase: 'result', toolName: wire, t, block: { kind: 'tool-result', content: [{ type: 'text', text: JSON.stringify(stalePayload) }] } })
  const staleJson = JSON.stringify(staleTree)
  assert.equal(hasClass(staleTree, 'jci-fv-notice'), true)
  assert.ok(staleJson.includes('索引已过期，后台自动刷新中'))

  const emptyPayload = { ...base, index: { state: 'empty', refreshing: true }, index_notice: { state: 'empty', indexing: true, detection: 'auto_refresh', message: '正在自动建立索引' } }
  const emptyJson = JSON.stringify(View({ phase: 'result', toolName: wire, t, block: { kind: 'tool-result', content: [{ type: 'text', text: JSON.stringify(emptyPayload) }] } }))
  assert.equal(hasClass(View({ phase: 'result', toolName: wire, t, block: { kind: 'tool-result', content: [{ type: 'text', text: JSON.stringify(emptyPayload) }] } }), 'jci-fv-notice'), true)
  assert.ok(emptyJson.includes('索引为空或尚未构建'))

  const freshTree = View({ phase: 'result', toolName: wire, t, block: { kind: 'tool-result', content: [{ type: 'text', text: JSON.stringify(base) }] } })
  assert.equal(hasClass(freshTree, 'jci-fv-notice'), false, 'fresh 且无 index_notice 时不显示刷新提示')
  assert.deepEqual(parseFacadePayload(JSON.stringify(base)).indexNotice, null)
})

test('M3 配置字段与本地度量导出：metricsEnabled 默认值/显式关闭/变更操作与离线 JSON 链接', () => {
  const { makeDraft, draftEquals, validateDraft, desiredConfig, canonicalConfig, configsEqual, buildOps, formatMetricsRate, metricsExportLink } = loadClient().mod.__test
  const draft = makeDraft({})
  assert.equal(draft.metricsEnabled, true)
  assert.equal(draftEquals(draft, { ...draft, metricsEnabled: false }), false)
  assert.equal(desiredConfig(draft, validateDraft(draft)).metricsEnabled, true)
  const explicit = desiredConfig({ ...draft, metricsEnabled: false }, validateDraft(draft))
  assert.equal(explicit.metricsEnabled, false)
  assert.equal(configsEqual(canonicalConfig({ projectRoot: '' }), desiredConfig(draft, validateDraft(draft))), true)
  assert.equal(configsEqual(explicit, desiredConfig(draft, validateDraft(draft))), false)
  const values = { projectRoot: '', projects: [], javaPath: '', nativePath: '', runtimeMode: 'auto', jarPath: '', toolProfile: 'core', toolLoading: 'eager', startupTimeoutMs: 60000, toolCallTimeoutMs: 600000, env: {} }
  const ops = buildOps(values, { ...makeDraft(values), metricsEnabled: false })
  assert.deepEqual(ops.ops.map((op) => [op.op, op.path.join('.'), op.value]), [['set', 'metricsEnabled', false]])

  assert.equal(formatMetricsRate(null), '—')
  assert.equal(formatMetricsRate(undefined), '—')
  assert.equal(formatMetricsRate(0), '0%')
  assert.equal(formatMetricsRate(1 / 3), '33.3%')
  assert.equal(formatMetricsRate(1), '100%')
  const snapshot = { schema_version: 1, enabled: true, generated_at: '2026-12-25T03:30:00.123Z', totals: { sessions: 1, jcodeCalls: 2 }, sessions: [{ session: 's-0123456789ab' }], audits: { reportsGenerated: 1 } }
  const link = metricsExportLink(snapshot)
  assert.equal(link.fileName, 'jcodeindex-metrics-2026-12-25T033000123Z.json')
  assert.equal(link.href.startsWith('data:application/json;charset=utf-8,'), true)
  assert.deepEqual(JSON.parse(decodeURIComponent(link.href.slice('data:application/json;charset=utf-8,'.length))), snapshot)
  assert.equal(link.json, `${JSON.stringify(snapshot, null, 2)}\n`)
  const emptyLink = metricsExportLink(null)
  assert.equal(emptyLink.fileName, 'jcodeindex-metrics-export.json')
})

test('M4 facade：summary_only counts/verify 与 index.fresh/negative_claim_safe 安全标记', () => {
  const recordingReact = {
    ...fakeReact,
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
  }
  const { mod } = loadClient(recordingReact)
  const { parseFacadePayload, summarizeFacadeCounts, JCodeIndexFacadeView: View } = mod.__test
  const wire = 'mcp__jcodeindex__jcode_impact'
  const hasClass = (node, cls) => {
    if (!node || typeof node !== 'object') return false
    if (Array.isArray(node)) return node.some((item) => hasClass(item, cls))
    if (node.props && typeof node.props.className === 'string' && node.props.className.split(/\s+/).includes(cls)) return true
    return hasClass(node.children, cls)
  }
  const t = (key) => ({
    'view.title': 'JCodeIndex', 'view.counts': '计数', 'view.verify': '建议核实', 'view.negativeUnsafe': '零结果与未使用结论不可靠，请核实。',
    'view.indexNoticeStale': '索引已过期提示', 'view.index': '索引', 'view.report': '摘要', 'view.raw': '原始 JSON',
  }[key] || key)
  const counts = {
    total: 15, returned: 5, has_more: true,
    summary: { exact_count: 12, ambiguous_count: 3, uncertain_total: 'n/a' },
    pagination: { total: 15, returned: 5, offset: 0, limit: 5, has_more: true, next_offset: 5 },
  }
  const summaryOnly = {
    answer: '找到 15 条引用（用 next.cursor 继续）。',
    counts,
    verify: ["git grep -n -F 'helper'", 'read src/main/java/com/example/Demo.java:12'],
    next: { cursor: 'cursor-page-2' },
    index: { state: 'stale', refreshing: true, fresh: false, negative_claim_safe: false, committed_line: '索引对应提交 abc（过期）' },
    truncated: true,
  }
  const parsed = parseFacadePayload(JSON.stringify(summaryOnly))
  assert.equal(parsed.kind, 'envelope')
  assert.equal(parsed.verbose, false, '3.3 brief 的 counts/verify 不应当被误判为 verbose 平铺字段')
  assert.equal(parsed.report, undefined)
  assert.deepEqual(parsed.evidence, [])
  assert.equal(parsed.counts.total, 15)
  assert.equal(parsed.counts.returned, 5)
  assert.equal(parsed.counts.hasMore, true)
  assert.equal(parsed.counts.summary.exact_count, 12)
  assert.deepEqual(parsed.verify, summaryOnly.verify)
  assert.equal(parsed.nextCursor, 'cursor-page-2')
  assert.equal(parsed.index.fresh, false)
  assert.equal(parsed.index.negativeClaimSafe, false)
  assert.deepEqual(summarizeFacadeCounts(parsed.counts), [
    { label: 'total', value: '15' }, { label: 'returned', value: '5' }, { label: 'offset', value: '0' }, { label: 'limit', value: '5' },
    { label: 'next_offset', value: '5' }, { label: 'has_more', value: 'true' }, { label: 'exact_count', value: '12' }, { label: 'ambiguous_count', value: '3' }, { label: 'uncertain_total', value: 'n/a' },
  ])
  const tree = View({ phase: 'result', toolName: wire, t, block: { kind: 'tool-result', content: [{ type: 'text', text: JSON.stringify(summaryOnly) }] } })
  const json = JSON.stringify(tree)
  for (const token of [summaryOnly.answer, '计数', 'total=15', 'returned=5', 'has_more=true', 'exact_count=12', 'ambiguous_count=3', '建议核实', "git grep -n -F 'helper'", 'read src/main/java/com/example/Demo.java:12', 'cursor-page-2', '零结果与未使用结论不可靠']) {
    assert.ok(json.includes(token), `summary_only 卡片应包含 ${token}`)
  }
  assert.equal(hasClass(tree, 'jci-fv-notice'), true)

  const fresh = { ...summaryOnly, verify: [], next: null, truncated: false, index: { state: 'fresh', refreshing: false, fresh: true, negative_claim_safe: true, committed_line: '一致' } }
  const freshParsed = parseFacadePayload(JSON.stringify(fresh))
  assert.equal(freshParsed.index.fresh, true)
  assert.equal(freshParsed.index.negativeClaimSafe, true)
  assert.deepEqual(freshParsed.verify, [])
  const freshTree = View({ phase: 'result', toolName: wire, t, block: { kind: 'tool-result', content: [{ type: 'text', text: JSON.stringify(fresh) }] } })
  assert.equal(hasClass(freshTree, 'jci-fv-notice'), false)
  assert.equal(JSON.stringify(freshTree).includes('零结果与未使用结论不可靠'), false)
  assert.equal(JSON.stringify(freshTree).includes('建议核实'), false)
  // 3.2 旧 brief 没有新布尔时保持未知（null），不误报否定性告警。
  const legacy = parseFacadePayload(JSON.stringify({ answer: 'x', evidence: [], next: null, index: { state: 'fresh', refreshing: false }, truncated: false, report: {} }))
  assert.equal(legacy.index.fresh, null)
  assert.equal(legacy.index.negativeClaimSafe, null)
  assert.equal(legacy.verbose, false)
})

test('使用统计页派生模型：采用度 KPI、索引份额与工具分布只由已有计数器推导', () => {
  const { summarizeUsageDashboard, formatMetricsRate, formatMetricsInterval, formatMetricsVersions } = loadClient().mod.__test
  const empty = summarizeUsageDashboard(null)
  assert.equal(empty.available, false)
  assert.equal(empty.calls, null)
  assert.equal(empty.jcodeShare, null)
  assert.deepEqual(empty.tools, [])
  assert.equal(empty.byMode, null)

  const dash = summarizeUsageDashboard({
    metrics: {
      enabled: true, generated_at: '2026-12-26T00:00:00Z',
      retention: { max_sessions: 200 },
      audits: { reportsGenerated: 2, reportsOpened: 1, auditsCompleted: 1, auditsFailed: 0 },
      totals: {
        sessions: 2, jcodeCalls: 10, jcodeBytes: 1000, jcodeBytesPerCall: 100, summaryOnlyCalls: 2,
        summaryOnlyFacadeCalls: 4, summaryOnlyDrilldowns: 1, summaryDrilldownRate: 0.25,
        hintsShown: 4, hintsConverted: 1, hintConversionRate: 0.25, hintConversionInterval: [0.0456, 0.6994],
        adoptionEligible: 4, adoptionAdopted: 1, adoptionRate: 0.25, adoptionUsed: 2, adoptionEdited: 1, adoptionVerifyRun: 1,
        adoptionIntervals: { read: [0.0956, 0.9054], edited: [0.0456, 0.6994], verifyRun: [0.0456, 0.6994], used: [0.0956, 0.9054] },
        versions: [{ version: '1.14.0', sessions: 2 }],
        native: { grep: 2, read: 3 }, nativeFollowup: { grep: 1, read: 2 },
        jcodeByTool: { jcode_impact: 6, jcode_routes: 4 }, jcodeBytesByTool: { jcode_impact: 700, jcode_routes: 300 },
        byMode: { eager: { sessions: 1, jcodeCalls: 7 }, 'on-demand': { sessions: 1, jcodeCalls: 3 } },
      },
    },
  })
  assert.equal(dash.available, true)
  assert.equal(dash.calls, 10)
  assert.equal(dash.bytes, 1000)
  assert.equal(dash.bytesPerCall, 100)
  assert.equal(dash.avgCallsPerSession, 5)
  assert.equal(dash.summaryOnlyCalls, 2)
  assert.equal(dash.summaryOnlyRate, 0.2)
  assert.equal(dash.nativeTotal, 5)
  assert.equal(dash.observedToolCalls, 15)
  assert.equal(dash.jcodeShare, 10 / 15)
  assert.equal(dash.nativeFollowupTotal, 3)
  assert.equal(dash.nativeFollowupRate, 0.3)
  assert.equal(dash.hintConversionRate, 0.25)
  assert.equal(dash.adoptionEligible, 4)
  assert.equal(dash.adoptionAdopted, 1)
  assert.equal(dash.adoptionRate, 0.25)
  assert.equal(dash.summaryOnlyFacadeCalls, 4)
  assert.equal(dash.summaryOnlyDrilldowns, 1)
  assert.equal(dash.summaryDrilldownRate, 0.25)
  assert.equal(dash.adoptionUsed, 2)
  assert.equal(dash.adoptionEdited, 1)
  assert.equal(dash.adoptionVerifyRun, 1)
  assert.deepEqual(dash.hintConversionInterval, [0.0456, 0.6994])
  assert.deepEqual(dash.adoptionIntervals.verifyRun, [0.0456, 0.6994])
  assert.deepEqual(dash.versions, [{ version: '1.14.0', sessions: 2 }])
  assert.deepEqual(dash.byMode, { eager: { sessions: 1, calls: 7 }, onDemand: { sessions: 1, calls: 3 } })
  assert.equal(dash.tools.length, 2)
  assert.equal(dash.tools[0].name, 'jcode_impact')
  assert.equal(dash.tools[0].calls, 6)
  assert.equal(dash.tools[0].share, 0.6)
  assert.equal(dash.tools[0].bytes, 700)
  assert.equal(dash.tools[0].bytesPerCall, 700 / 6)
  assert.equal(dash.retention.maxSessions, 200)
  assert.equal(dash.audits.reportsGenerated, 2)
  assert.equal(dash.disabled, false)

  // 旧版 totals（没有新派生字段）也能算出来；未知的保持 null，不伪造 0。
  const legacy = summarizeUsageDashboard({ metrics: { enabled: false, totals: { sessions: 1, jcodeCalls: 2, jcodeBytes: 40, jcodeByTool: { jcode_audit: 2 }, native: { grep: 1, read: 1 } } } })
  assert.equal(legacy.available, true)
  assert.equal(legacy.disabled, true)
  assert.equal(legacy.bytesPerCall, 20)
  assert.equal(legacy.jcodeShare, 0.5)
  assert.equal(legacy.nativeTotal, 2)
  assert.equal(legacy.tools[0].name, 'jcode_audit')
  assert.equal(legacy.tools[0].share, 1)
  assert.equal(legacy.adoptionRate, null)
  assert.equal(legacy.summaryOnlyRate, null)
  assert.equal(legacy.nativeFollowupRate, null)
  assert.equal(legacy.summaryOnlyFacadeCalls, null)
  assert.equal(legacy.summaryDrilldownRate, null)
  assert.equal(legacy.adoptionIntervals, null)
  assert.equal(legacy.versions, null)
  // 非法值不得变成貌似可信的数字。
  const bad = summarizeUsageDashboard({ metrics: { totals: { jcodeCalls: '12', jcodeBytes: -1, jcodeByTool: { x: '3' } } } })
  assert.equal(bad.calls, null)
  assert.equal(bad.bytes, null)
  assert.deepEqual(bad.tools, [])
  assert.equal(bad.jcodeShare, null)
  assert.equal(bad.hintConversionInterval, null)
  // 格式化：0.256→26%，非有限值为破折号。
  assert.equal(formatMetricsRate(0.256), '25.6%')
  assert.equal(formatMetricsRate(null), '—')
  assert.equal(formatMetricsInterval([0.06149, 0.7924]), '6.1%–79.2%')
  assert.equal(formatMetricsInterval(null), '—')
  assert.equal(formatMetricsInterval([0.9, 0.1]), '—')
  assert.equal(formatMetricsInterval([0, 1.2]), '—')
  assert.equal(formatMetricsVersions([{ version: '1.14.0', sessions: 2 }, { version: '1.14.0', sessions: 1 }]), '1.14.0 × 2 · 1.14.0 × 1')
  assert.equal(formatMetricsVersions(null), '')

  // 页面确实接入两个视图与以下渲染节点（防止只加模型不渲染）。
  for (const needle of ['summarizeUsageDashboard(overview)', 'usage.title', 'usage.kpi.calls', 'usage.kpi.adoption', 'usage.share.jcode', "view === 'usage' ? usageNode : statsRow", 'jci-index-tabs', 'jci-usage-kpis']) {
    assert.equal(SOURCE.includes(needle), true, `client.js 应包含 ${needle}`)
  }
})
