/**
 * dsh-jcodeindex — DSH client plug-in (browser half).
 *
 * Contributes a configuration card to the bundle detail page in DSH's plugin
 * manager. The card edits this bundle's own row config through the official
 * `configForms` client service, so host-side schema validation, revision
 * checks and atomic writes stay authoritative. No private client packages are
 * imported: this file is a plain ModuleLoader script with a single lazily
 * constructed React element tree.
 *
 * Model helpers are exposed on the module's `__test` property only so the
 * pure draft/validation/op-builder logic can be unit tested in plain Node.
 */
window.__ModuleLoader__.load({
  id: 'dsh-jcodeindex',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'jcodeindexConfig'
    const ENTRY_ID = 'dsh-jcodeindex'

    // —— 运行时 UI 字典（中文 / English，key 集合完全一致）——
    const zh = {
      'card.heading': '项目与索引设置',
      'card.subtitle': '选择要索引的 Java 项目并调整运行参数。保存后由宿主校验并热应用配置。',
      'mode.legend': '索引范围',
      'mode.single': '单个项目',
      'mode.single.desc': '直接索引一个 Java 项目；工具不带 project 参数。',
      'mode.multi': '多个项目',
      'mode.multi.desc': '每个项目保留独立索引；工具可带 project 参数，项目名即调用时使用的标识。',
      'projectRoot.label': '项目根目录',
      'projectRoot.placeholder': '例如 D:\\IdeaProjects\\MyProject',
      'projectRoot.hint': '填写 Java 项目根目录（含 pom.xml 或 build.gradle）。留空时依次读取环境变量 JCODEINDEX_PROJECT_ROOT 与旧版配置文件 ~/.dsh/jcodeindex/config.json；都未提供则 MCP 不会启动。',
      'projects.hint': '每个项目使用自己的 <root>/.jindexer 存放索引。即使只有一个项目，多项目模式也会启用 project 参数。',
      'projects.name': '项目名',
      'projects.name.placeholder': '例如 order-service',
      'projects.root': '项目根目录',
      'projects.root.placeholder': '例如 D:\\IdeaProjects\\order-service',
      'projects.add': '+ 添加项目',
      'projects.remove': '移除',
      'projects.removeAria': '移除第 {index} 个项目',
      'toolLoading.legend': '工具加载方式',
      'toolLoading.onDemand.title': '按需加载',
      'toolLoading.recommended': '推荐',
      'toolLoading.onDemand.desc': '工具默认不占用每轮上下文；模型先调用 mcp__jcodeindex__load_tools，再使用需要的索引工具。',
      'toolLoading.eager.title': '全部加载',
      'toolLoading.eager.desc': '启动后直接暴露全部索引工具（单项目 29 个，多项目 31 个），每轮占用更多上下文。',
      'advanced.summary': '高级设置',
      'advanced.javaPath.label': 'Java 21+ 可执行文件',
      'advanced.javaPath.placeholder': '例如 D:\\Java\\jdk-21\\bin\\java.exe',
      'advanced.javaPath.hint': '留空自动探测（JCODEINDEX_JAVA → JAVA_HOME → PATH）。显式填写时只使用该路径，不合格不会回退。',
      'advanced.jarPath.label': '自定义 JAR 路径',
      'advanced.jarPath.placeholder': '留空使用内置的 JCodeIndex 2.1.1',
      'advanced.jarPath.hint': '一般无需填写。指定的 JAR 必须能由该 Java 21+ 运行时执行。',
      'advanced.startup.label': '启动超时（秒）',
      'advanced.startup.hint': '1–300 秒，默认 60。',
      'advanced.call.label': '工具调用超时（秒）',
      'advanced.call.hint': '1–3600 秒，默认 600。首次索引大项目可能需要更久。',
      'advanced.env.label': '额外环境变量',
      'advanced.env.placeholder': 'INDEXER_THREADS=4',
      'advanced.env.hint': '每行一条 KEY=VALUE，忽略空行与 # 开头的行。',
      'state.loading': '正在读取配置…',
      'state.unavailable': '配置服务暂不可用。请确认插件已安装并启用，然后重新打开此页面。',
      'state.readOnly': '当前部署为只读，无法修改配置。',
      'state.reloading': '正在重新加载配置…',
      'status.synced': '已同步',
      'status.dirty': '有未保存的修改',
      'status.saving': '保存中…',
      'status.readOnly': '只读',
      'status.conflict': '配置已更新',
      'action.save': '保存并应用',
      'action.saving': '保存中…',
      'action.discard': '还原修改',
      'action.reload': '重新载入最新配置',
      'state.saved': '已保存，正在应用新配置…',
      'conflict.text': '配置已在别处更新。重新载入会丢弃当前未保存的修改。',
      'error.saveFailed': '保存失败：{message}',
      'error.timeoutRange': '请输入 {min}–{max} 之间的秒数（最多三位小数）。',
      'error.projectsEmpty': '至少保留一个项目。',
      'error.projectNameRequired': '请输入项目名。',
      'error.projectRootRequired': '请输入项目根目录。',
      'error.projectDuplicate': '项目名不能重复。',
      'error.envFormat': '第 {line} 行不是 KEY=VALUE 格式。',
      'error.envKey': '第 {line} 行的变量名无效，请使用字母、数字和下划线，且不要以数字开头。',
      'error.envDuplicate': '环境变量 {key} 重复出现。',
      'error.toolLoading': '请选择按需加载或全部加载。',
      'error.fixFields': '请先修正标出的问题再保存。',
      'hint.footer': '保存会写入插件配置并按需热切换 MCP 服务，无需重启插件；按需加载的工具在服务切换后可能需重新加载。',
    }

    const en = {
      'card.heading': 'Project and index settings',
      'card.subtitle': 'Choose the Java projects to index and tune how the server runs. Saving applies the configuration and hot-swaps the MCP server on demand.',
      'mode.legend': 'Index scope',
      'mode.single': 'Single project',
      'mode.single.desc': 'Index one Java project directly. Tools take no project argument.',
      'mode.multi': 'Multiple projects',
      'mode.multi.desc': 'Each project keeps its own index. Tools accept a project argument; the project name is that identifier.',
      'projectRoot.label': 'Project root',
      'projectRoot.placeholder': 'e.g. D:\\IdeaProjects\\MyProject',
      'projectRoot.hint': 'Path to the Java project root (with pom.xml or build.gradle). Leave empty to read JCODEINDEX_PROJECT_ROOT and then the legacy ~/.dsh/jcodeindex/config.json file; if none provides a root, the MCP server does not start.',
      'projects.hint': 'Each project keeps its index in its own <root>/.jindexer. Multi-project mode enables the project argument even with only one entry.',
      'projects.name': 'Project name',
      'projects.name.placeholder': 'e.g. order-service',
      'projects.root': 'Project root',
      'projects.root.placeholder': 'e.g. D:\\IdeaProjects\\order-service',
      'projects.add': '+ Add project',
      'projects.remove': 'Remove',
      'projects.removeAria': 'Remove project {index}',
      'toolLoading.legend': 'Tool loading',
      'toolLoading.onDemand.title': 'Load on demand',
      'toolLoading.recommended': 'Recommended',
      'toolLoading.onDemand.desc': 'Tools take no per-turn context by default. The model first calls mcp__jcodeindex__load_tools, then uses the index tools it needs.',
      'toolLoading.eager.title': 'Load all tools',
      'toolLoading.eager.desc': 'Exposes every index tool immediately (29 in single-project mode, 31 in multi-project mode), using more context on every turn.',
      'advanced.summary': 'Advanced settings',
      'advanced.javaPath.label': 'Java 21+ executable',
      'advanced.javaPath.placeholder': 'e.g. D:\\Java\\jdk-21\\bin\\java.exe',
      'advanced.javaPath.hint': 'Leave empty for auto-detection (JCODEINDEX_JAVA → JAVA_HOME → PATH). When set explicitly it is the only candidate and never falls back.',
      'advanced.jarPath.label': 'Custom JAR path',
      'advanced.jarPath.placeholder': 'Leave empty to use the bundled JCodeIndex 2.1.1',
      'advanced.jarPath.hint': 'Usually unnecessary. The specified JAR must run on the selected Java 21+ runtime.',
      'advanced.startup.label': 'Startup timeout (seconds)',
      'advanced.startup.hint': '1–300 seconds, default 60.',
      'advanced.call.label': 'Tool-call timeout (seconds)',
      'advanced.call.hint': '1–3600 seconds, default 600. The first index of a large project can take longer.',
      'advanced.env.label': 'Extra environment variables',
      'advanced.env.placeholder': 'INDEXER_THREADS=4',
      'advanced.env.hint': 'One KEY=VALUE per line. Blank lines and lines starting with # are ignored.',
      'state.loading': 'Reading configuration…',
      'state.unavailable': 'Configuration is unavailable. Check that the plugin is installed and enabled, then reopen this page.',
      'state.readOnly': 'This deployment is read-only; configuration cannot be changed.',
      'state.reloading': 'Reloading configuration…',
      'status.synced': 'Synced',
      'status.dirty': 'Unsaved changes',
      'status.saving': 'Saving…',
      'status.readOnly': 'Read-only',
      'status.conflict': 'Configuration changed',
      'action.save': 'Save and apply',
      'action.saving': 'Saving…',
      'action.discard': 'Discard changes',
      'action.reload': 'Reload latest',
      'state.saved': 'Saved. Applying the new configuration…',
      'conflict.text': 'The configuration changed elsewhere. Reloading discards your unsaved edits.',
      'error.saveFailed': 'Save failed: {message}',
      'error.timeoutRange': 'Enter seconds between {min} and {max} (at most three decimals).',
      'error.projectsEmpty': 'Keep at least one project.',
      'error.projectNameRequired': 'Enter a project name.',
      'error.projectRootRequired': 'Enter a project root.',
      'error.projectDuplicate': 'Project names must be unique.',
      'error.envFormat': 'Line {line} is not in KEY=VALUE format.',
      'error.envKey': 'The variable name on line {line} is invalid. Use letters, digits and underscores, and do not start with a digit.',
      'error.envDuplicate': 'The environment variable {key} appears more than once.',
      'error.toolLoading': 'Choose either on-demand or every tool.',
      'error.fixFields': 'Fix the highlighted fields before saving.',
      'hint.footer': 'Saving validates and hot-applies the settings. The MCP server is re-registered only when needed, with no plugin restart; on-demand tools may need to be loaded again after a swap.',
    }

    // —— 纯逻辑：配置值 <-> 可编辑草稿 / 客户端校验 / 最小写入 ops ——
    function str(value) {
      return typeof value === 'string' ? value : ''
    }

    function envToText(env) {
      if (!env || typeof env !== 'object' || Array.isArray(env)) return ''
      return Object.keys(env).filter((key) => typeof env[key] === 'string').sort().map((key) => `${key}=${env[key]}`).join('\n')
    }

    function formatSeconds(ms) {
      return typeof ms === 'number' && Number.isFinite(ms) ? String(ms / 1000) : ''
    }

    function makeDraft(values) {
      const v = values && typeof values === 'object' && !Array.isArray(values) ? values : {}
      const projects = Array.isArray(v.projects)
        ? v.projects.filter((p) => p && typeof p === 'object').map((p) => ({ name: str(p.name), root: str(p.root) }))
        : []
      return {
        mode: projects.length > 0 ? 'multi' : 'single',
        projectRoot: str(v.projectRoot),
        projects: projects.length > 0 ? projects : [{ name: '', root: '' }],
        javaPath: str(v.javaPath),
        jarPath: str(v.jarPath),
        toolLoading: v.toolLoading === 'eager' ? 'eager' : 'on-demand',
        startup: formatSeconds(v.startupTimeoutMs === undefined ? 60_000 : v.startupTimeoutMs),
        toolCall: formatSeconds(v.toolCallTimeoutMs === undefined ? 600_000 : v.toolCallTimeoutMs),
        envText: envToText(v.env),
      }
    }

    function draftEquals(a, b) {
      if (!a || !b) return a === b
      if (
        a.mode !== b.mode || a.projectRoot !== b.projectRoot || a.javaPath !== b.javaPath
        || a.jarPath !== b.jarPath || a.toolLoading !== b.toolLoading || a.startup !== b.startup
        || a.toolCall !== b.toolCall || a.envText !== b.envText || a.projects.length !== b.projects.length
      ) return false
      for (let i = 0; i < a.projects.length; i += 1) {
        if (a.projects[i].name !== b.projects[i].name || a.projects[i].root !== b.projects[i].root) return false
      }
      return true
    }

    function parseSeconds(value) {
      const raw = String(value ?? '').trim()
      if (!/^\d+(?:\.\d{1,3})?$/.test(raw)) return Number.NaN
      return Number(raw)
    }

    function parseEnv(text) {
      const env = {}
      const errors = []
      const lines = String(text ?? '').split(/\r?\n/)
      lines.forEach((raw, index) => {
        const trimmed = raw.trim()
        if (!trimmed || trimmed.startsWith('#')) return
        const eq = raw.indexOf('=')
        if (eq <= 0) {
          errors.push({ key: 'error.envFormat', vars: { line: index + 1 } })
          return
        }
        const key = raw.slice(0, eq).trim()
        const value = raw.slice(eq + 1).trim()
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
          errors.push({ key: 'error.envKey', vars: { line: index + 1 } })
          return
        }
        if (Object.prototype.hasOwnProperty.call(env, key)) {
          errors.push({ key: 'error.envDuplicate', vars: { key } })
          return
        }
        env[key] = value
      })
      return { env, errors }
    }

    function validateDraft(draft) {
      const errors = {}
      if (draft.mode === 'multi') {
        if (!Array.isArray(draft.projects) || draft.projects.length === 0) {
          errors.projects = { key: 'error.projectsEmpty' }
        } else {
          const counts = new Map()
          for (const project of draft.projects) {
            const name = project.name.trim()
            if (name) counts.set(name, (counts.get(name) || 0) + 1)
          }
          draft.projects.forEach((project, index) => {
            const name = project.name.trim()
            const root = project.root.trim()
            if (!name) errors[`projects.${index}.name`] = { key: 'error.projectNameRequired' }
            else if (counts.get(name) > 1) errors[`projects.${index}.name`] = { key: 'error.projectDuplicate' }
            if (!root) errors[`projects.${index}.root`] = { key: 'error.projectRootRequired' }
          })
        }
      }

      const startup = parseSeconds(draft.startup)
      let startupMs = null
      if (!Number.isFinite(startup) || startup < 1 || startup > 300) {
        errors.startup = { key: 'error.timeoutRange', vars: { min: 1, max: 300 } }
      } else {
        startupMs = Math.round(startup * 1000)
      }

      const toolCall = parseSeconds(draft.toolCall)
      let toolCallMs = null
      if (!Number.isFinite(toolCall) || toolCall < 1 || toolCall > 3600) {
        errors.toolCall = { key: 'error.timeoutRange', vars: { min: 1, max: 3600 } }
      } else {
        toolCallMs = Math.round(toolCall * 1000)
      }

      if (draft.toolLoading !== 'on-demand' && draft.toolLoading !== 'eager') {
        errors.toolLoading = { key: 'error.toolLoading' }
      }

      const env = parseEnv(draft.envText)
      if (env.errors.length > 0) errors.env = env.errors[0]

      return { valid: Object.keys(errors).length === 0, errors, startupMs, toolCallMs, env: env.env }
    }

    function canonicalConfig(values) {
      const v = values && typeof values === 'object' && !Array.isArray(values) ? values : {}
      const projects = Array.isArray(v.projects)
        ? v.projects.map((p) => ({ name: str(p && p.name), root: str(p && p.root) }))
        : []
      const env = {}
      if (v.env && typeof v.env === 'object' && !Array.isArray(v.env)) {
        for (const key of Object.keys(v.env).sort()) env[key] = String(v.env[key])
      }
      return {
        projectRoot: str(v.projectRoot).trim(),
        projects,
        javaPath: str(v.javaPath).trim(),
        jarPath: str(v.jarPath).trim(),
        toolLoading: v.toolLoading === 'eager' ? 'eager' : 'on-demand',
        startupTimeoutMs: typeof v.startupTimeoutMs === 'number' ? v.startupTimeoutMs : 60_000,
        toolCallTimeoutMs: typeof v.toolCallTimeoutMs === 'number' ? v.toolCallTimeoutMs : 600_000,
        env,
      }
    }

    function configsEqual(a, b) {
      return a.projectRoot === b.projectRoot && a.javaPath === b.javaPath && a.jarPath === b.jarPath
        && a.toolLoading === b.toolLoading && a.startupTimeoutMs === b.startupTimeoutMs
        && a.toolCallTimeoutMs === b.toolCallTimeoutMs && JSON.stringify(a.projects) === JSON.stringify(b.projects)
        && JSON.stringify(a.env) === JSON.stringify(b.env)
    }

    function desiredConfig(draft, parsed) {
      const env = {}
      for (const key of Object.keys(parsed.env).sort()) env[key] = parsed.env[key]
      return {
        projectRoot: draft.mode === 'single' ? draft.projectRoot.trim() : '',
        projects: draft.mode === 'multi' ? draft.projects.map((p) => ({ name: p.name.trim(), root: p.root.trim() })) : [],
        javaPath: draft.javaPath.trim(),
        jarPath: draft.jarPath.trim(),
        toolLoading: draft.toolLoading,
        startupTimeoutMs: parsed.startupMs,
        toolCallTimeoutMs: parsed.toolCallMs,
        env,
      }
    }

    function buildOps(values, draft) {
      const check = validateDraft(draft)
      if (!check.valid) return { ok: false, errors: check.errors, ops: [], desired: null }
      const base = canonicalConfig(values)
      const desired = desiredConfig(draft, check)
      const ops = []
      if (base.projectRoot !== desired.projectRoot) ops.push({ op: 'set', path: ['projectRoot'], value: desired.projectRoot })
      if (JSON.stringify(base.projects) !== JSON.stringify(desired.projects)) ops.push({ op: 'set', path: ['projects'], value: desired.projects })
      if (base.javaPath !== desired.javaPath) ops.push({ op: 'set', path: ['javaPath'], value: desired.javaPath })
      if (base.jarPath !== desired.jarPath) ops.push({ op: 'set', path: ['jarPath'], value: desired.jarPath })
      if (base.toolLoading !== desired.toolLoading) ops.push({ op: 'set', path: ['toolLoading'], value: desired.toolLoading })
      if (base.startupTimeoutMs !== desired.startupTimeoutMs) ops.push({ op: 'set', path: ['startupTimeoutMs'], value: desired.startupTimeoutMs })
      if (base.toolCallTimeoutMs !== desired.toolCallTimeoutMs) ops.push({ op: 'set', path: ['toolCallTimeoutMs'], value: desired.toolCallTimeoutMs })
      if (JSON.stringify(base.env) !== JSON.stringify(desired.env)) ops.push({ op: 'set', path: ['env'], value: desired.env })
      return { ok: true, errors: {}, ops, desired }
    }

    // —— 样式：只用 --dsw-alias-* / --dsw-focus-ring-color 主题 token，适配明暗 ——
    const CSS = `
.jci-card { display: flex; flex-direction: column; gap: 18px; padding: 16px; border: 1px solid var(--dsw-alias-settings-card-stroke); border-radius: 10px; background: var(--dsw-alias-settings-card-fill); color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 1.5; }
.jci-loading { padding: 18px 16px; border: 1px solid var(--dsw-alias-settings-card-stroke); border-radius: 10px; background: var(--dsw-alias-settings-card-fill); color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 1.5; }
.jci-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.jci-title { margin: 0; font-size: 15px; font-weight: 600; line-height: 1.4; color: var(--dsw-alias-label-primary); }
.jci-subtitle { margin: 5px 0 0; max-width: 560px; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-tertiary); }
.jci-pill { flex: none; display: inline-flex; align-items: center; gap: 6px; padding: 2px 9px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px; font-size: 11px; line-height: 1.6; color: var(--dsw-alias-label-tertiary); white-space: nowrap; }
.jci-pill-dot { width: 5px; height: 5px; border-radius: 999px; background: currentColor; }
.jci-pill-dirty { color: var(--dsw-alias-state-warn-primary); border-color: var(--dsw-alias-state-warn-primary); }
.jci-pill-saved { color: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
.jci-fieldset { border: 0; margin: 0; padding: 0; min-width: 0; }
.jci-legend { padding: 0; margin: 0 0 8px; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.jci-options { display: flex; flex-direction: column; gap: 8px; }
.jci-option { display: flex; align-items: flex-start; gap: 9px; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; cursor: pointer; }
.jci-option:hover { background: var(--dsw-alias-interactive-bg-hover); }
.jci-option-on { border-color: var(--dsw-alias-state-business-primary); background: var(--dsw-alias-interactive-bg-hover-accent); }
.jci-option-on:hover { background: var(--dsw-alias-interactive-bg-hover-accent); }
.jci-option-disabled { cursor: default; }
.jci-option-disabled:hover { background: transparent; }
.jci-option-on.jci-option-disabled:hover { background: var(--dsw-alias-interactive-bg-hover-accent); }
.jci-radio { margin: 3px 0 0; flex: none; accent-color: var(--dsw-alias-state-business-primary); }
.jci-option-body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.jci-option-title-row { display: flex; align-items: center; gap: 7px; }
.jci-option-title { font-size: 13px; font-weight: 500; color: var(--dsw-alias-label-primary); }
.jci-badge { padding: 0 6px; border: 0; border-radius: 999px; background: var(--dsw-alias-interactive-bg-hover-accent); color: var(--dsw-alias-state-business-primary); font-size: 11px; font-weight: 500; line-height: 1.6; }
.jci-desc { margin: 0; font-size: 12px; font-weight: 400; line-height: 1.55; color: var(--dsw-alias-label-tertiary); }
.jci-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.jci-label { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.jci-input, .jci-textarea { width: 100%; box-sizing: border-box; padding: 7px 9px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 1.45; }
.jci-input:hover, .jci-textarea:hover { border-color: var(--dsw-alias-border-l3); }
.jci-textarea { min-height: 66px; resize: vertical; line-height: 1.5; }
.jci-mono { font-family: var(--dsw-font-family-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace); font-size: 12.5px; }
.jci-input:focus-visible, .jci-textarea:focus-visible, .jci-button:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 1px; border-color: var(--dsw-alias-state-business-primary); }
.jci-input[aria-invalid='true'], .jci-textarea[aria-invalid='true'] { border-color: var(--dsw-alias-state-error-primary); }
.jci-input::placeholder, .jci-textarea::placeholder { color: var(--dsw-alias-label-dimmed); opacity: 1; }
.jci-input:disabled, .jci-textarea:disabled { color: var(--dsw-alias-label-dimmed); cursor: default; }
.jci-input:disabled::placeholder, .jci-textarea:disabled::placeholder { color: var(--dsw-alias-label-dimmed); }
.jci-input:disabled:hover, .jci-textarea:disabled:hover { border-color: var(--dsw-alias-border-l2); }
.jci-hint { margin: 0; font-size: 12px; font-weight: 400; line-height: 1.55; color: var(--dsw-alias-label-tertiary); }
.jci-error { margin: 0; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-state-error-primary); }
.jci-success { margin: 0; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-state-success-primary); }
.jci-projects { display: flex; flex-direction: column; gap: 8px; }
.jci-projects-head, .jci-project-row { display: grid; grid-template-columns: minmax(110px, 0.72fr) minmax(170px, 1.28fr) auto; gap: 8px; align-items: start; }
.jci-col-label { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.jci-cell { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.jci-button { padding: 6px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; line-height: 1.5; white-space: nowrap; cursor: pointer; }
.jci-button:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.jci-button:disabled { color: var(--dsw-alias-label-dimmed); cursor: default; }
.jci-button-primary { border-color: var(--dsw-alias-state-business-primary); background: var(--dsw-alias-interactive-bg-hover-accent); color: var(--dsw-alias-state-business-primary); font-weight: 500; }
.jci-button-primary:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover-accent); }
.jci-button-primary:disabled { border-color: var(--dsw-alias-border-l2); background: transparent; color: var(--dsw-alias-label-dimmed); }
.jci-button-small { padding: 5px 10px; }
.jci-button-add { align-self: flex-start; border-style: dashed; color: var(--dsw-alias-state-business-primary); }
.jci-details { border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 14px; }
.jci-details-summary { font-size: 13px; font-weight: 500; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.jci-details-body { display: flex; flex-direction: column; gap: 14px; margin-top: 12px; }
.jci-grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
.jci-banner { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; margin: 0; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-interactive-bg-hover); font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }
.jci-banner-warn { border-color: var(--dsw-alias-state-warn-primary); color: var(--dsw-alias-state-warn-primary); }
.jci-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 12px; padding-top: 2px; }
.jci-footer-hint { flex: 1 1 240px; margin: 0; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-tertiary); }
.jci-buttons { display: flex; gap: 8px; margin-left: auto; }
`

    // —— 翻译与表单订阅（与 dsh-language-guard 相同的官方客户端模式）——
    function format(template, vars) {
      if (typeof template !== 'string') return ''
      if (!vars) return template
      return template.replace(/\{(\w+)\}/g, (whole, name) => (Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole))
    }

    function bindTranslator(locale) {
      if (locale && typeof locale.bind === 'function') {
        try {
          const bound = locale.bind(NS)
          if (typeof bound === 'function') return bound
        } catch {
          // 回退到内置中文字典
        }
      }
      return (key, vars) => format(zh[key] ?? key, vars)
    }

    function readSnapshot(form) {
      if (form && typeof form.getSnapshot === 'function') {
        try {
          const snapshot = form.getSnapshot()
          if (snapshot && typeof snapshot === 'object') return snapshot
        } catch {
          // 读取失败按加载中处理
        }
      }
      return { status: 'loading', value: undefined, writable: false }
    }

    function useFormState(form) {
      const [snapshot, setSnapshot] = React.useState(() => readSnapshot(form))
      React.useEffect(() => {
        if (!form || typeof form.subscribe !== 'function') return undefined
        let alive = true
        const sync = () => {
          if (alive) setSnapshot(readSnapshot(form))
        }
        sync()
        const dispose = form.subscribe(sync)
        return () => {
          alive = false
          if (typeof dispose === 'function') dispose()
        }
      }, [form])
      return snapshot
    }

    function ChoiceOption(props) {
      const { name, value, current, disabled, title, badge, description, descriptionId, onPick } = props
      const on = value === current
      const inputId = `jci-${name}-${value}`
      return h(
        'label',
        { htmlFor: inputId, className: `jci-option${on ? ' jci-option-on' : ''}${disabled ? ' jci-option-disabled' : ''}` },
        h('input', {
          id: inputId,
          type: 'radio',
          className: 'jci-radio',
          name: `jci-${name}`,
          value,
          checked: on,
          disabled,
          'aria-describedby': descriptionId,
          onChange: () => {
            if (!on && !disabled) onPick(value)
          },
        }),
        h(
          'span',
          { className: 'jci-option-body' },
          h(
            'span',
            { className: 'jci-option-title-row' },
            h('span', { className: 'jci-option-title' }, title),
            badge ? h('span', { className: 'jci-badge' }, badge) : null,
          ),
          h('span', { id: descriptionId, className: 'jci-desc' }, description),
        ),
      )
    }

    /**
     * 配置卡片组件。props 由 apply() 中的 inject() 提供：
     * { configForm, onMutate(ops, expectedRevision) }，以及 slot 注入的 t。
     */
    function JCodeIndexConfigCard(props) {
      const t = typeof props.t === 'function' ? props.t : bindTranslator(null)
      const form = props.configForm || props.form || null
      const snapshot = useFormState(form)

      const [draft, setDraftState] = React.useState(null)
      const [saving, setSaving] = React.useState(false)
      const [message, setMessage] = React.useState(null)
      const [externalChanged, setExternalChanged] = React.useState(false)
      const [advancedOpen, setAdvancedOpen] = React.useState(null)

      const draftRef = React.useRef(null)
      const baselineRef = React.useRef({ revision: undefined, value: undefined, draft: null })
      const pendingRef = React.useRef(null)

      const adoptSnapshot = (snap) => {
        const next = makeDraft(snap.value)
        baselineRef.current = { revision: snap.revision, value: snap.value, draft: next }
        draftRef.current = next
        setDraftState(next)
      }

      // 只在 form snapshot 变化时同步。读取 refs 避免把草稿写入当成外部变化。
      React.useEffect(() => {
        if (snapshot.status !== 'ready') return
        const known = baselineRef.current
        if (known.value === snapshot.value && known.revision === snapshot.revision) return
        const pending = pendingRef.current
        if (pending) {
          const normalized = canonicalConfig(snapshot.value)
          if (configsEqual(normalized, pending.desired)) {
            pendingRef.current = null
            adoptSnapshot(snapshot)
          }
          return
        }
        const dirtyNow = draftRef.current !== null && known.draft !== null && !draftEquals(draftRef.current, known.draft)
        if (!dirtyNow) {
          adoptSnapshot(snapshot)
          return
        }
        setExternalChanged(true)
      }, [snapshot.status, snapshot.revision, snapshot.value])

      const commitDraft = (next) => {
        const value = typeof next === 'function' ? next(draftRef.current) : next
        draftRef.current = value
        setDraftState(value)
        setMessage(null)
      }

      const reloadLatest = () => {
        const latest = readSnapshot(form)
        if (latest.status !== 'ready') {
          setMessage({ kind: 'error', key: 'state.unavailable' })
          return
        }
        pendingRef.current = null
        adoptSnapshot(latest)
        setExternalChanged(false)
        setSaving(false)
        setMessage(null)
      }

      if (!form) return h('div', { className: 'jci-loading', role: 'status' }, t('state.unavailable'))
      if (!draft) {
        if (snapshot.status === 'unavailable') return h('div', { className: 'jci-loading', role: 'status' }, t('state.unavailable'))
        return h('div', { className: 'jci-loading', role: 'status' }, t('state.loading'))
      }

      const ready = snapshot.status === 'ready'
      const writable = ready && snapshot.writable === true
      const locked = !writable || saving || externalChanged
      const baseline = baselineRef.current
      const rawDirty = baseline.draft !== null && !draftEquals(draft, baseline.draft)
      const validation = validateDraft(draft)
      const errors = validation.errors
      const opsResult = validation.valid ? buildOps(baseline.value, draft) : null
      const hasChanges = Boolean(opsResult && opsResult.ok && opsResult.ops.length > 0)
      // 若草稿仅多了会被 Host 归一化去掉的首尾空白，desired 与 baseline 相同，
      // 此时没有可保存的内容，不应提示“有未保存的修改”。
      const dirty = validation.valid ? hasChanges : rawDirty
      const canSave = writable && !saving && !externalChanged && validation.valid && hasChanges
      const errorText = (descriptor) => (descriptor ? t(descriptor.key, descriptor.vars) : '')

      const advancedActive = Boolean(
        draft.javaPath.trim() || draft.jarPath.trim() || draft.envText.trim()
        || Number(draft.startup) !== 60 || Number(draft.toolCall) !== 600,
      )
      const advancedError = errors.startup || errors.toolCall || errors.env
      const detailsOpen = Boolean(advancedError) || Boolean(advancedOpen) || (advancedOpen === null && advancedActive)

      let pillText = t('status.synced')
      let pillClass = 'jci-pill'
      if (externalChanged) {
        pillText = t('status.conflict')
        pillClass = 'jci-pill jci-pill-dirty'
      } else if (saving) {
        pillText = t('status.saving')
        pillClass = 'jci-pill jci-pill-dirty'
      } else if (!ready) {
        pillText = t('state.reloading')
        pillClass = 'jci-pill jci-pill-dirty'
      } else if (!snapshot.writable) {
        pillText = t('status.readOnly')
      } else if (dirty) {
        pillText = t('status.dirty')
        pillClass = 'jci-pill jci-pill-dirty'
      } else if (message && message.kind === 'success') {
        pillText = t('status.synced')
        pillClass = 'jci-pill jci-pill-saved'
      }

      const updateProject = (index, key, value) => {
        commitDraft((current) => ({
          ...current,
          projects: current.projects.map((project, i) => (i === index ? { ...project, [key]: value } : project)),
        }))
      }

      const addProject = () => {
        commitDraft((current) => ({ ...current, projects: [...current.projects, { name: '', root: '' }] }))
      }

      const removeProject = (index) => {
        commitDraft((current) => {
          const projects = current.projects.filter((_, i) => i !== index)
          return { ...current, projects: projects.length > 0 ? projects : [{ name: '', root: '' }] }
        })
      }

      const handleSave = () => {
        if (!canSave || saving) return
        const result = buildOps(baselineRef.current.value, draftRef.current)
        if (!result.ok || result.ops.length === 0) return
        setSaving(true)
        setMessage(null)
        pendingRef.current = { desired: result.desired }
        let call
        try {
          call = typeof props.onMutate === 'function'
            ? props.onMutate(result.ops, baselineRef.current.revision)
            : Promise.resolve(false)
        } catch (error) {
          call = Promise.reject(error)
        }
        Promise.resolve(call).then(
          (ok) => {
            pendingRef.current = null
            setSaving(false)
            if (ok === false) {
              setExternalChanged(true)
              return
            }
            // 表单镜像可能在 Promise 落定前或之后才刷新；先乐观地视为已同步，
            // 等新的 snapshot 到达后 effect 会自动采用宿主归一化后的值。
            const current = draftRef.current
            baselineRef.current = { revision: baselineRef.current.revision, value: baselineRef.current.value, draft: current }
            setMessage({ kind: 'success', key: 'state.saved' })
          },
          (error) => {
            pendingRef.current = null
            setSaving(false)
            const detail = error && error.message ? error.message : String(error)
            setMessage({ kind: 'error', key: 'error.saveFailed', vars: { message: detail } })
          },
        )
      }

      const projectRows = draft.mode === 'multi'
        ? h(
            'div',
            { className: 'jci-projects' },
            h(
              'div',
              { className: 'jci-projects-head', 'aria-hidden': 'true' },
              h('span', { className: 'jci-col-label' }, t('projects.name')),
              h('span', { className: 'jci-col-label' }, t('projects.root')),
              h('span', null),
            ),
            draft.projects.map((project, index) => {
              const nameError = errors[`projects.${index}.name`]
              const rootError = errors[`projects.${index}.root`]
              return h(
                'div',
                { className: 'jci-project-row', key: `project-${index}` },
                h(
                  'div',
                  { className: 'jci-cell' },
                  h('input', {
                    type: 'text',
                    className: 'jci-input',
                    value: project.name,
                    disabled: locked,
                    placeholder: t('projects.name.placeholder'),
                    'aria-label': `${t('projects.name')} ${index + 1}`,
                    'aria-invalid': nameError ? 'true' : undefined,
                    'aria-describedby': nameError ? `jci-project-name-error-${index}` : undefined,
                    spellCheck: false,
                    autoComplete: 'off',
                    onChange: (event) => updateProject(index, 'name', event.target.value),
                  }),
                  nameError ? h('p', { className: 'jci-error', id: `jci-project-name-error-${index}` }, errorText(nameError)) : null,
                ),
                h(
                  'div',
                  { className: 'jci-cell' },
                  h('input', {
                    type: 'text',
                    className: 'jci-input jci-mono',
                    value: project.root,
                    disabled: locked,
                    placeholder: t('projects.root.placeholder'),
                    'aria-label': `${t('projects.root')} ${index + 1}`,
                    'aria-invalid': rootError ? 'true' : undefined,
                    'aria-describedby': rootError ? `jci-project-root-error-${index}` : undefined,
                    spellCheck: false,
                    autoComplete: 'off',
                    onChange: (event) => updateProject(index, 'root', event.target.value),
                  }),
                  rootError ? h('p', { className: 'jci-error', id: `jci-project-root-error-${index}` }, errorText(rootError)) : null,
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'jci-button jci-button-small',
                    disabled: locked || draft.projects.length <= 1,
                    'aria-label': t('projects.removeAria', { index: index + 1 }),
                    onClick: () => removeProject(index),
                  },
                  t('projects.remove'),
                ),
              )
            }),
            errors.projects ? h('p', { className: 'jci-error', role: 'alert' }, errorText(errors.projects)) : null,
            h(
              'button',
              { type: 'button', className: 'jci-button jci-button-small jci-button-add', disabled: locked, onClick: addProject },
              t('projects.add'),
            ),
          )
        : null

      return h(
        'section',
        { className: 'jci-card', 'aria-labelledby': 'jci-heading' },
        h('style', null, CSS),
        h(
          'div',
          { className: 'jci-head' },
          h(
            'div',
            null,
            h('h3', { className: 'jci-title', id: 'jci-heading' }, t('card.heading')),
            h('p', { className: 'jci-subtitle' }, t('card.subtitle')),
          ),
          h('span', { className: pillClass, role: 'status' }, h('span', { className: 'jci-pill-dot', 'aria-hidden': 'true' }), pillText),
        ),

        !ready
          ? h('p', { className: 'jci-banner', role: 'status' }, t(snapshot.status === 'loading' ? 'state.reloading' : 'state.unavailable'))
          : !snapshot.writable
            ? h('p', { className: 'jci-banner', role: 'status' }, t('state.readOnly'))
            : null,

        externalChanged
          ? h(
              'div',
              { className: 'jci-banner jci-banner-warn', role: 'alert' },
              h('span', null, t('conflict.text')),
              h('button', { type: 'button', className: 'jci-button jci-button-small', onClick: reloadLatest }, t('action.reload')),
            )
          : null,

        h(
          'fieldset',
          { className: 'jci-fieldset' },
          h('legend', { className: 'jci-legend' }, t('mode.legend')),
          h(
            'div',
            { className: 'jci-options', role: 'none' },
            h(ChoiceOption, {
              name: 'project-mode',
              value: 'single',
              current: draft.mode,
              disabled: locked,
              title: t('mode.single'),
              description: t('mode.single.desc'),
              descriptionId: 'jci-mode-single-desc',
              onPick: (value) => commitDraft({ ...draft, mode: value }),
            }),
            h(ChoiceOption, {
              name: 'project-mode',
              value: 'multi',
              current: draft.mode,
              disabled: locked,
              title: t('mode.multi'),
              description: t('mode.multi.desc'),
              descriptionId: 'jci-mode-multi-desc',
              onPick: (value) => commitDraft({ ...draft, mode: value }),
            }),
          ),
        ),

        draft.mode === 'single'
          ? h(
              'div',
              { className: 'jci-field' },
              h('label', { className: 'jci-label', htmlFor: 'jci-project-root' }, t('projectRoot.label')),
              h('input', {
                id: 'jci-project-root',
                type: 'text',
                className: 'jci-input jci-mono',
                value: draft.projectRoot,
                disabled: locked,
                placeholder: t('projectRoot.placeholder'),
                'aria-describedby': 'jci-project-root-hint',
                spellCheck: false,
                autoComplete: 'off',
                onChange: (event) => commitDraft({ ...draft, projectRoot: event.target.value }),
              }),
              h('p', { className: 'jci-hint', id: 'jci-project-root-hint' }, t('projectRoot.hint')),
            )
          : h(
              'div',
              { className: 'jci-field' },
              projectRows,
              h('p', { className: 'jci-hint' }, t('projects.hint')),
            ),

        h(
          'fieldset',
          { className: 'jci-fieldset' },
          h('legend', { className: 'jci-legend' }, t('toolLoading.legend')),
          h(
            'div',
            { className: 'jci-options', role: 'none' },
            h(ChoiceOption, {
              name: 'tool-loading',
              value: 'on-demand',
              current: draft.toolLoading,
              disabled: locked,
              title: t('toolLoading.onDemand.title'),
              badge: t('toolLoading.recommended'),
              description: t('toolLoading.onDemand.desc'),
              descriptionId: 'jci-loading-on-demand-desc',
              onPick: (value) => commitDraft({ ...draft, toolLoading: value }),
            }),
            h(ChoiceOption, {
              name: 'tool-loading',
              value: 'eager',
              current: draft.toolLoading,
              disabled: locked,
              title: t('toolLoading.eager.title'),
              description: t('toolLoading.eager.desc'),
              descriptionId: 'jci-loading-eager-desc',
              onPick: (value) => commitDraft({ ...draft, toolLoading: value }),
            }),
          ),
          errors.toolLoading ? h('p', { className: 'jci-error', role: 'alert' }, errorText(errors.toolLoading)) : null,
        ),

        h(
          'details',
          {
            className: 'jci-details',
            open: detailsOpen,
            onToggle: (event) => {
              const nextOpen = event.currentTarget.open
              if (nextOpen !== detailsOpen) setAdvancedOpen(nextOpen)
            },
          },
          h('summary', { className: 'jci-details-summary' }, t('advanced.summary')),
          h(
            'div',
            { className: 'jci-details-body' },
            h(
              'div',
              { className: 'jci-field' },
              h('label', { className: 'jci-label', htmlFor: 'jci-java-path' }, t('advanced.javaPath.label')),
              h('input', {
                id: 'jci-java-path',
                type: 'text',
                className: 'jci-input jci-mono',
                value: draft.javaPath,
                disabled: locked,
                placeholder: t('advanced.javaPath.placeholder'),
                'aria-describedby': 'jci-java-path-hint',
                spellCheck: false,
                autoComplete: 'off',
                onChange: (event) => commitDraft({ ...draft, javaPath: event.target.value }),
              }),
              h('p', { className: 'jci-hint', id: 'jci-java-path-hint' }, t('advanced.javaPath.hint')),
            ),
            h(
              'div',
              { className: 'jci-field' },
              h('label', { className: 'jci-label', htmlFor: 'jci-jar-path' }, t('advanced.jarPath.label')),
              h('input', {
                id: 'jci-jar-path',
                type: 'text',
                className: 'jci-input jci-mono',
                value: draft.jarPath,
                disabled: locked,
                placeholder: t('advanced.jarPath.placeholder'),
                'aria-describedby': 'jci-jar-path-hint',
                spellCheck: false,
                autoComplete: 'off',
                onChange: (event) => commitDraft({ ...draft, jarPath: event.target.value }),
              }),
              h('p', { className: 'jci-hint', id: 'jci-jar-path-hint' }, t('advanced.jarPath.hint')),
            ),
            h(
              'div',
              { className: 'jci-grid-2' },
              h(
                'div',
                { className: 'jci-field' },
                h('label', { className: 'jci-label', htmlFor: 'jci-startup-timeout' }, t('advanced.startup.label')),
                h('input', {
                  id: 'jci-startup-timeout',
                  type: 'text',
                  inputMode: 'decimal',
                  className: 'jci-input',
                  value: draft.startup,
                  disabled: locked,
                  placeholder: '60',
                  'aria-invalid': errors.startup ? 'true' : undefined,
                  'aria-describedby': errors.startup ? 'jci-startup-timeout-error' : 'jci-startup-timeout-hint',
                  spellCheck: false,
                  autoComplete: 'off',
                  onChange: (event) => commitDraft({ ...draft, startup: event.target.value }),
                }),
                errors.startup
                  ? h('p', { className: 'jci-error', id: 'jci-startup-timeout-error' }, errorText(errors.startup))
                  : h('p', { className: 'jci-hint', id: 'jci-startup-timeout-hint' }, t('advanced.startup.hint')),
              ),
              h(
                'div',
                { className: 'jci-field' },
                h('label', { className: 'jci-label', htmlFor: 'jci-call-timeout' }, t('advanced.call.label')),
                h('input', {
                  id: 'jci-call-timeout',
                  type: 'text',
                  inputMode: 'decimal',
                  className: 'jci-input',
                  value: draft.toolCall,
                  disabled: locked,
                  placeholder: '600',
                  'aria-invalid': errors.toolCall ? 'true' : undefined,
                  'aria-describedby': errors.toolCall ? 'jci-call-timeout-error' : 'jci-call-timeout-hint',
                  spellCheck: false,
                  autoComplete: 'off',
                  onChange: (event) => commitDraft({ ...draft, toolCall: event.target.value }),
                }),
                errors.toolCall
                  ? h('p', { className: 'jci-error', id: 'jci-call-timeout-error' }, errorText(errors.toolCall))
                  : h('p', { className: 'jci-hint', id: 'jci-call-timeout-hint' }, t('advanced.call.hint')),
              ),
            ),
            h(
              'div',
              { className: 'jci-field' },
              h('label', { className: 'jci-label', htmlFor: 'jci-env' }, t('advanced.env.label')),
              h('textarea', {
                id: 'jci-env',
                className: 'jci-textarea jci-mono',
                rows: 3,
                value: draft.envText,
                disabled: locked,
                placeholder: t('advanced.env.placeholder'),
                'aria-invalid': errors.env ? 'true' : undefined,
                'aria-describedby': errors.env ? 'jci-env-error' : 'jci-env-hint',
                spellCheck: false,
                onChange: (event) => commitDraft({ ...draft, envText: event.target.value }),
              }),
              errors.env
                ? h('p', { className: 'jci-error', id: 'jci-env-error' }, errorText(errors.env))
                : h('p', { className: 'jci-hint', id: 'jci-env-hint' }, t('advanced.env.hint')),
            ),
          ),
        ),

        dirty && !validation.valid ? h('p', { className: 'jci-error' }, t('error.fixFields')) : null,

        message
          ? h(
              'p',
              { className: message.kind === 'error' ? 'jci-error' : 'jci-success', role: message.kind === 'error' ? 'alert' : 'status' },
              t(message.key, message.vars),
            )
          : null,

        h(
          'div',
          { className: 'jci-actions' },
          h('p', { className: 'jci-footer-hint' }, t('hint.footer')),
          h(
            'div',
            { className: 'jci-buttons' },
            h(
              'button',
              {
                type: 'button',
                className: 'jci-button',
                disabled: !rawDirty || locked,
                onClick: () => {
                  if (baselineRef.current.draft) commitDraft(baselineRef.current.draft)
                },
              },
              t('action.discard'),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'jci-button jci-button-primary',
                disabled: !canSave,
                onClick: handleSave,
              },
              saving ? t('action.saving') : t('action.save'),
            ),
          ),
        ),
      )
    }

    /** Client entry: dictionaries + one bundle-page configuration card. */
    function apply(ctx) {
      if (ctx.locale && typeof ctx.locale.register === 'function') {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-jcodeindex: client dictionaries')
      }

      if (!ctx.configForms || typeof ctx.configForms.whileServed !== 'function' || typeof ctx.configForms.get !== 'function') {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[dsh-jcodeindex] configForms 服务不可用，配置页面未注册。')
        }
        return
      }

      let form = null
      try {
        form = ctx.configForms.get(ENTRY_ID)
      } catch (error) {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[dsh-jcodeindex] 无法读取配置表单：', error && error.message ? error.message : error)
        }
      }
      if (!form) return

      ctx.effect(
        () =>
          ctx.configForms.whileServed([ENTRY_ID], () =>
            ctx.slots.inject('plugins.bundle.config', () =>
              ctx.slots.register(
                {
                  name: 'plugins.bundle.config',
                  key: ENTRY_ID,
                  locale: NS,
                  inject: () => ({
                    configForm: form,
                    onMutate: (ops, expectedRevision) => {
                      if (typeof form.mutate !== 'function') return Promise.resolve(false)
                      return expectedRevision === undefined ? form.mutate(ops) : form.mutate(ops, expectedRevision)
                    },
                  }),
                },
                JCodeIndexConfigCard,
              ),
            ),
          ),
        'dsh-jcodeindex: configuration card',
      )
    }

    return {
      inject: ['slots', 'locale', 'configForms'],
      apply,
      __test: { makeDraft, draftEquals, parseEnv, parseSeconds, validateDraft, canonicalConfig, configsEqual, desiredConfig, buildOps },
    }
  },
})
