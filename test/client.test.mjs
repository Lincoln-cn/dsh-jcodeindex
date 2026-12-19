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

  assert.equal(state.effects.length, 5)
  assert.equal(state.menus.length, 1)
  assert.equal(state.menus[0].target, 'workspace')
  assert.deepEqual(state.gets, ['dsh-jcodeindex'])
  assert.deepEqual(state.served, [['dsh-jcodeindex']])
  assert.deepEqual(state.injected, ['contextMenu.icon', 'sidebar.panellist', 'main', 'plugins.bundle.config'])
  assert.equal(state.registrations.length, 4)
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
  assert.equal((SOURCE.match(/styleSheet/g) || []).length, 4)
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
    toolLoading: 'on-demand',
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
  assert.equal(draftEquals(a, { ...a, toolLoading: 'eager' }), false)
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

test('validateDraft 拒绝非法 toolLoading，并汇总环境变量错误', () => {
  const { makeDraft, validateDraft } = loadClient().mod.__test
  const base = makeDraft({})
  assert.deepEqual(validateDraft({ ...base, toolLoading: 'lazy' }).errors.toolLoading, { key: 'error.toolLoading' })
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
    toolLoading: 'eager',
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
  assert.equal(configsEqual(normalized, { ...desired, toolLoading: 'eager' }), false)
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
