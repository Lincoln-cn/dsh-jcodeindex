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
    const MENU_ICON_KEY = 'dsh-jcodeindex.mark'
    // The shipped brand mark, inlined as a data URL. The context-menu icon slot
    // only renders a keyed glyph/image; DSH serves no public URL for a plugin's
    // package `icon.svg`, so embedding the same artwork keeps the menu working
    // offline and independent of the asset protocol.
    const MENU_ICON_SRC = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzNiIgaGVpZ2h0PSIzNiIgdmlld0JveD0iMCAwIDM2IDM2IiByb2xlPSJpbWciIGFyaWEtbGFiZWw9IkpDb2RlSW5kZXgiPgogIDxwYXRoIGQ9Ik0xMy44IDUuOCBIMTEuNCBDOS41IDUuOCA4LjYgNi45IDguNiA4LjggVjEzLjIgQzguNiAxNSA3LjYgMTYgNiAxNi42IEM3LjYgMTcuMiA4LjYgMTguMiA4LjYgMjAgVjI3LjIgQzguNiAyOS4xIDkuNSAzMC4yIDExLjQgMzAuMiBIMTMuOCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjM0I4MkY2IiBzdHJva2Utd2lkdGg9IjIuNCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIi8+CiAgPHBhdGggZD0iTTIyLjIgNS44IEgyNC42IEMyNi41IDUuOCAyNy40IDYuOSAyNy40IDguOCBWMTMuMiBDMjcuNCAxNSAyOC40IDE2IDMwIDE2LjYgQzI4LjQgMTcuMiAyNy40IDE4LjIgMjcuNCAyMCBWMjcuMiBDMjcuNCAyOS4xIDI2LjUgMzAuMiAyNC42IDMwLjIgSDIyLjIiIGZpbGw9Im5vbmUiIHN0cm9rZT0iIzNCODJGNiIgc3Ryb2tlLXdpZHRoPSIyLjQiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPgogIDxjaXJjbGUgY3g9IjE4IiBjeT0iMTYuNCIgcj0iMy40IiBmaWxsPSJub25lIiBzdHJva2U9IiNGOTczMTYiIHN0cm9rZS13aWR0aD0iMi40Ii8+CiAgPHBhdGggZD0iTTIwLjUgMTguOSBMMjMuMyAyMS43IiBmaWxsPSJub25lIiBzdHJva2U9IiNGOTczMTYiIHN0cm9rZS13aWR0aD0iMi40IiBzdHJva2UtbGluZWNhcD0icm91bmQiLz4KPC9zdmc+Cg=='
    const MENU_ICON = { key: MENU_ICON_KEY, src: MENU_ICON_SRC }

    // Renderer for `contextMenu.icon` entries whose key is our brand mark.
    // Only React.createElement is available in this buildless client module.
    function JCodeIndexMenuIcon({ icon } = {}) {
      return h('img', {
        src: icon && icon.src ? icon.src : MENU_ICON_SRC,
        width: 14,
        height: 14,
        alt: '',
        draggable: false,
        'aria-hidden': 'true',
      })
    }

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
      'toolProfile.legend': '工具档位',
      'toolProfile.core.title': '精简档（core）',
      'toolProfile.recommended': '推荐',
      'toolProfile.core.desc': '只暴露 6 个任务型 facade：jcode_impact / jcode_routes / jcode_beans / jcode_config / jcode_audit / jcode_index；返回 answer-first 的 brief 信封（answer + evidence + next.cursor），最省上下文。',
      'toolProfile.full.title': '完整档（full）',
      'toolProfile.full.desc': '暴露 full 档的全部底层工具（单项目 32 个，多项目 34 个），返回完整平铺字段；需要原始字段、或要直接调用底层工具时使用。',
      'toolLoading.legend': '工具加载方式（留空按档位取默认）',
      'toolLoading.onDemand.title': '按需加载（on-demand）',
      'toolLoading.onDemand.desc': '工具先不进入工具列表，模型先调用 mcp__jcodeindex__load_tools 再使用需要的工具；完整档（full）的默认值。',
      'toolLoading.eager.title': '启动即加载（eager）',
      'toolLoading.eager.desc': '启动后立即把本档位的工具放进工具列表，无需 load_tools；精简档（core，6 个 facade）的默认值，每轮占用略多上下文。',
      'advanced.summary': '高级设置',
      'advanced.javaPath.label': 'Java 21+ 可执行文件',
      'advanced.javaPath.placeholder': '例如 D:\\Java\\jdk-21\\bin\\java.exe',
      'advanced.javaPath.hint': '留空自动探测（JCODEINDEX_JAVA → JAVA_HOME → PATH）。显式填写时只使用该路径，不合格不会回退。',
      'advanced.jarPath.label': '自定义 JAR 路径',
      'advanced.jarPath.placeholder': '留空使用内置的 JCodeIndex 3.9.1',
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
      'error.toolProfile': '请选择精简档（core）或完整档（full）。',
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
      'toolProfile.legend': 'Tool profile',
      'toolProfile.core.title': 'Core (6 task facades)',
      'toolProfile.recommended': 'Recommended',
      'toolProfile.core.desc': 'Exposes only six task facades — jcode_impact, jcode_routes, jcode_beans, jcode_config, jcode_audit and jcode_index — returning an answer-first brief envelope (answer, evidence, next.cursor) at the smallest context cost.',
      'toolProfile.full.title': 'Full (all 32/34 tools)',
      'toolProfile.full.desc': 'Exposes every underlying tool (32 single-project, 34 multi-project) with complete shaped fields; use it for raw fields or when calling low-level tools directly.',
      'toolLoading.legend': 'Tool loading (empty follows the profile default)',
      'toolLoading.onDemand.title': 'Load on demand',
      'toolLoading.onDemand.desc': 'Tools start outside the tool list; the model first calls mcp__jcodeindex__load_tools. This is the default when tool loading is left empty in the full profile.',
      'toolLoading.eager.title': 'Load at startup',
      'toolLoading.eager.desc': 'Tools are placed in the tool list right after startup, without load_tools. This is the default when tool loading is left empty in the core profile (six facades), at a small per-turn context cost.',
      'advanced.summary': 'Advanced settings',
      'advanced.javaPath.label': 'Java 21+ executable',
      'advanced.javaPath.placeholder': 'e.g. D:\\Java\\jdk-21\\bin\\java.exe',
      'advanced.javaPath.hint': 'Leave empty for auto-detection (JCODEINDEX_JAVA → JAVA_HOME → PATH). When set explicitly it is the only candidate and never falls back.',
      'advanced.jarPath.label': 'Custom JAR path',
      'advanced.jarPath.placeholder': 'Leave empty to use the bundled JCodeIndex 3.9.1',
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
      'error.toolProfile': 'Choose either the core or the full tool profile.',
      'error.fixFields': 'Fix the highlighted fields before saving.',
      'hint.footer': 'Saving validates and hot-applies the settings. The MCP server is re-registered only when needed, with no plugin restart; on-demand tools may need to be loaded again after a swap.',
    }

    // 0.3.0：运行时 / 工作区控制面。保留旧字典键，追加并覆盖少量文案。
    const extraZh = {
      'card.heading': '项目、运行时与索引',
      'card.subtitle': '选择 DSH 工作区、检查可用运行时并调整参数。配置修改在保存后立即生效，无需重启插件。',
      'runtime.legend': 'JCodeIndex 运行时',
      'runtime.desc': '无需手动查找 JDK。自动模式先找 Java 21+，找不到时再使用已安装的 GraalVM 原生版；也可以显式选择其中一种。',
      'runtime.mode.auto': '自动选择',
      'runtime.mode.auto.desc': '优先 Java 21+，不可用时尝试 GraalVM 原生版。常规升级无需转换。',
      'runtime.mode.java': '仅 Java 21+',
      'runtime.mode.java.desc': '使用指定或自动探测到的 Java 21+ 和内置 JCodeIndex jar。',
      'runtime.mode.native': '仅 GraalVM 原生版',
      'runtime.mode.native.desc': '不依赖 JDK/JRE；使用 nativePath 或插件下载并校验过的 jindexer。',
      'runtime.recommended': '推荐',
      'runtime.nativeBadge': '免 JDK',
      'runtime.active': '当前会使用',
      'runtime.unavailable': '当前没有可用运行时',
      'runtime.java.ok': 'Java {version} · {path}',
      'runtime.native.ok': '原生版 · {version} · {path}',
      'runtime.java.missing': '未找到 Java 21+',
      'runtime.native.missing': '未找到原生版',
      'runtime.managed.installed': '官方 GraalVM 原生版 {version} 已安装，可离线使用：{path}',
      'runtime.managed.missing': '官方 GraalVM 原生版 {version} 尚未安装。',
      'runtime.managed.unsupported': '当前平台不支持自动下载：{reason}',
      'runtime.download': '下载原生版',
      'runtime.downloading': '正在下载原生版…',
      'runtime.download.size': '从 JCodeIndex 官方 GitHub Release 下载（约 31 MB），校验 SHA-256 后安装。仅在你点击后联网。安装完成后自动切换到原生运行时并热重启 MCP，无需安装 JDK。',
      'runtime.download.progress': '{message}（{percent}%）',
      'runtime.cancel': '取消下载',
      'runtime.installed': '已安装',
      'runtime.refresh': '重新检查',
      'runtime.checking': '正在检查运行时…',
      'runtime.local': '本地控制接口不可用，暂时只显示已保存的配置。请刷新 DSH 页面后重试。',
      'runtime.javaPath.label': 'Java 21+ 可执行文件（可选）',
      'runtime.javaPath.placeholder': '留空自动探测；或填 D:\\Java\\jdk-21\\bin\\java.exe',
      'runtime.javaPath.hint': '仅 Java 运行时使用。填写后只使用该文件，不会回退到 JAVA_HOME/PATH；可留空让插件依次探测 JCODEINDEX_JAVA、JAVA_HOME 与 PATH。',
      'runtime.nativePath.label': '原生可执行文件（可选）',
      'runtime.nativePath.placeholder': '留空使用插件下载托管的 jindexer；或填已有 jindexer.exe 路径',
      'runtime.nativePath.hint': '仅原生运行时使用。留空时使用插件在 DSH_HOME/jcodeindex/runtimes 下安装的官方版。',
      'runtime.errorMode': '请选择自动、仅 Java 或仅原生版。',
      'runtime.jdkHint': '不想装 JDK？点击“下载原生版”即可。Java 与原生版都可用时，自动模式优先 Java；选择“仅 GraalVM 原生版”可立即改用它。',
      'runtime.ready': '运行时已就绪',
      'runtime.notReady': '尚不可用，请按下面提示处理',
      'runtime.native.showing': '托管原生版',
      'workspace.heading': 'DSH 工作区目录',
      'workspace.subtitle': '勾选要交给 JCodeIndex 索引的 DSH 工作区，或在左侧工作区行的右键菜单里直接操作。启用后会立即在后台建立/更新索引，索引在各自项目的 .jindexer 中。',
      'workspace.empty': 'DSH 还没有登记工作区目录。请先添加或打开一个工作区，然后点“刷新列表”。',
      'workspace.path': '目录',
      'workspace.tracked': '已启用索引',
      'workspace.untracked': '未启用',
      'workspace.projectName': '项目名 {name}',
      'workspace.refresh': '刷新列表',
      'workspace.reindex': '重新索引',
      'workspace.reindexing': '索引中…',
      'workspace.adding': '正在启用…',
      'workspace.removing': '正在移除…',
      'workspace.notInRegistry': '已配置但不在当前 DSH 工作区列表中',
      'workspace.saveDraftFirst': '工作区勾选会直接保存。请先保存或还原上方尚未保存的修改。',
      'workspace.hintMenu': '提示：左侧“工作区”中的目录行支持右键菜单（也可点行末的 …）：启用索引 / 移除 / 重新索引。',
      'workspace.added': '已启用索引：{title}（项目 {name}）',
      'workspace.addedIndexStarted': '已启用索引并开始后台索引：{title}（项目 {name}）',
      'workspace.addedIndexFailed': '已启用索引，但未能自动开始索引：{title}（{error}）。可在“重新索引”重试。',
      'workspace.removed': '已移除索引：{title}',
      'workspace.reindexStarted': '已开始重新索引：{title}',
      'workspace.reindexDone': '索引完成：{title}',
      'workspace.reindexFailed': '索引失败：{title}',
      'workspace.job.running': '后台索引进行中…',
      'workspace.job.success': '索引完成 ✓',
      'workspace.job.error': '索引失败',
      'workspace.jobLog': '查看输出',
      'workspace.error': '操作失败：{message}',
      'download.done': '原生运行时已安装，正在切换到 GraalVM 原生版…',
      'download.error': '下载失败：{message}',
      'download.note': '安装到 DSH_HOME 的插件数据目录；失败不会破坏现有 Java 配置。',
      'common.working': '处理中…',
    }
    const extraEn = {
      'card.heading': 'Projects, runtime and indexing',
      'card.subtitle': 'Choose DSH workspaces, check available runtimes and tune settings. Saved settings apply immediately without restarting the plugin.',
      'runtime.legend': 'JCodeIndex runtime',
      'runtime.desc': 'No need to hunt for a JDK. Auto uses Java 21+ when available and otherwise falls back to an installed GraalVM native build; you can also choose either runtime explicitly.',
      'runtime.mode.auto': 'Automatic',
      'runtime.mode.auto.desc': 'Prefer Java 21+; try the GraalVM native build when Java is unavailable.',
      'runtime.mode.java': 'Java 21+ only',
      'runtime.mode.java.desc': 'Use the configured or detected Java 21+ with the bundled JCodeIndex jar.',
      'runtime.mode.native': 'GraalVM native only',
      'runtime.mode.native.desc': 'No JDK/JRE needed. Uses nativePath or the verified jindexer downloaded by this plugin.',
      'runtime.recommended': 'Recommended',
      'runtime.nativeBadge': 'No JDK',
      'runtime.active': 'Will use',
      'runtime.unavailable': 'No usable runtime',
      'runtime.java.ok': 'Java {version} · {path}',
      'runtime.native.ok': 'Native · {version} · {path}',
      'runtime.java.missing': 'Java 21+ not found',
      'runtime.native.missing': 'Native runtime not found',
      'runtime.managed.installed': 'Official GraalVM native build {version} is installed and usable offline: {path}',
      'runtime.managed.missing': 'Official GraalVM native build {version} is not installed yet.',
      'runtime.managed.unsupported': 'Automatic download is unavailable on this platform: {reason}',
      'runtime.download': 'Download native build',
      'runtime.downloading': 'Downloading native build…',
      'runtime.download.size': 'Downloads about 31 MB from the official JCodeIndex GitHub Release, verifies SHA-256 and installs it. Network access happens only after you click. When installed it switches to the native runtime and hot-restarts MCP; no JDK required.',
      'runtime.download.progress': '{message} ({percent}%)',
      'runtime.cancel': 'Cancel download',
      'runtime.installed': 'Installed',
      'runtime.refresh': 'Check again',
      'runtime.checking': 'Checking runtimes…',
      'runtime.local': 'The local control API is unavailable; saved settings are still shown. Refresh the DSH page and retry.',
      'runtime.javaPath.label': 'Java 21+ executable (optional)',
      'runtime.javaPath.placeholder': 'Empty = auto-detect; or D:\\Java\\jdk-21\\bin\\java.exe',
      'runtime.javaPath.hint': 'Only used for Java. When set it is the sole candidate (no JAVA_HOME/PATH fallback); leave empty to try JCODEINDEX_JAVA, JAVA_HOME and PATH.',
      'runtime.nativePath.label': 'Native executable (optional)',
      'runtime.nativePath.placeholder': 'Empty = use the plugin-managed jindexer; or an existing jindexer.exe path',
      'runtime.nativePath.hint': 'Only used for the native runtime. Empty uses the official build installed under DSH_HOME/jcodeindex/runtimes.',
      'runtime.errorMode': 'Choose automatic, Java only or native only.',
      'runtime.jdkHint': 'No JDK? Click “Download native build”. When both Java and native are available, automatic mode prefers Java; choose “GraalVM native only” to switch immediately.',
      'runtime.ready': 'Runtime ready',
      'runtime.notReady': 'Not available yet — see below',
      'runtime.native.showing': 'Managed native build',
      'workspace.heading': 'DSH workspace directories',
      'workspace.subtitle': 'Tick DSH workspaces for JCodeIndex to index, or use the right-click menu on a workspace row in the sidebar. Enabling a workspace starts building or updating its index in the background. Each project keeps its index in its own .jindexer.',
      'workspace.empty': 'DSH has no registered workspaces yet. Add or open a workspace, then refresh this list.',
      'workspace.path': 'Directory',
      'workspace.tracked': 'Indexing enabled',
      'workspace.untracked': 'Not enabled',
      'workspace.projectName': 'project {name}',
      'workspace.refresh': 'Refresh list',
      'workspace.reindex': 'Reindex',
      'workspace.reindexing': 'Indexing…',
      'workspace.adding': 'Enabling…',
      'workspace.removing': 'Removing…',
      'workspace.notInRegistry': 'Configured but not in the current DSH workspace list',
      'workspace.saveDraftFirst': 'Workspace ticks save immediately. Save or discard unsaved edits above first.',
      'workspace.hintMenu': 'Tip: right-click a row under Workspaces (or use its … menu) to enable indexing, remove it or reindex.',
      'workspace.added': 'Indexing enabled: {title} (project {name})',
      'workspace.addedIndexStarted': 'Indexing enabled and started in the background: {title} (project {name})',
      'workspace.addedIndexFailed': 'Indexing enabled, but automatic indexing could not start: {title} ({error}). Use Reindex to retry.',
      'workspace.removed': 'Removed from indexing: {title}',
      'workspace.reindexStarted': 'Reindex started: {title}',
      'workspace.reindexDone': 'Index finished: {title}',
      'workspace.reindexFailed': 'Index failed: {title}',
      'workspace.job.running': 'Background index running…',
      'workspace.job.success': 'Index finished ✓',
      'workspace.job.error': 'Index failed',
      'workspace.jobLog': 'Show output',
      'workspace.error': 'Operation failed: {message}',
      'download.done': 'Native build installed. Switching to the GraalVM native runtime…',
      'download.error': 'Download failed: {message}',
      'download.note': 'Installed under DSH_HOME plugin data; a failure never breaks your Java configuration.',
      'common.working': 'Working…',
    }
    Object.assign(zh, extraZh)
    Object.assign(en, extraEn)

    // 0.4.0：独立「代码索引」侧栏面板。
    const panelZh = {
      'panel.title': '代码索引', 'panel.subtitle': '查看工作区的 JCodeIndex 索引状态，在后台建立、重建和移除索引。',
      'panel.refresh': '刷新状态', 'panel.refresh.short': '刷新', 'panel.add': '添加工作区', 'panel.openSettings': '打开设置',
      'panel.loading': '正在读取索引状态…', 'panel.loadFailed': '无法读取索引概览：{message}', 'panel.retry': '重试',
      'panel.empty': '还没有索引任何工作区', 'panel.empty.desc': '从 DSH 工作区中添加一个 Java 项目。首次索引开始后，可以离开此页面，任务会继续在后台运行。',
      'panel.noWorkspaces': '没有可添加的 DSH 工作区。请先在 DSH 中打开或添加一个工作区，然后刷新状态。',
      'panel.runtime.java': '运行时：Java {version}', 'panel.runtime.native': '运行时：GraalVM 原生版', 'panel.runtime.path': '可执行文件：{path}',
      'panel.runtime.missing': 'JCodeIndex 运行时尚不可用', 'panel.runtime.hint': '尚未找到可用的 Java 21+ 或原生版。请在设置中配置 Java，或点击“下载原生版”。',
      'panel.runtime.downloading': '原生版下载进度：{message}（{percent}%）',
      'panel.stat.projects': '跟踪的工作区', 'panel.stat.ready': '已就绪', 'panel.stat.indexing': '索引中', 'panel.stat.stale': '索引已过期', 'panel.stat.unavailable': '不可用 / 未知', 'panel.stat.symbols': '已就绪符号', 'panel.stat.files': '已就绪文件', 'panel.stat.storage': '索引占用',
      'panel.stat.usageCalls': '工具调用次数', 'panel.stat.usageBytes': '召回文本字节',
      'panel.stat.usageHint': '本机累计的 JCodeIndex 工具调用次数与工具返回文本字节（按原始文本估算，非 tokenizer 计数）；只统计调用元数据，不记录代码内容，也不上传。',
      'panel.stat.usageDisabledHint': '使用统计已关闭：以下为关闭前的历史累计值。',
      'panel.tab.projects': '项目与索引', 'panel.tab.usage': 'AI 使用统计',
      'usage.title': 'AI 采用度概览', 'usage.subtitle': '本机、离线、只统计调用元数据；不记录代码内容，也不上传。',
      'usage.export': '导出 JSON', 'usage.disabled': '使用统计已关闭：以下为关闭前的历史累计值。',
      'usage.kpi.calls': '工具调用次数', 'usage.kpi.callsSub': '{sessions} 个会话 · 每会话均 {avg} 次',
      'usage.kpi.bytes': '召回文本字节', 'usage.kpi.bytesSub': '每次调用均 {perCall}',
      'usage.kpi.summaryOnly': '摘要先行占比', 'usage.kpi.summaryOnlySub': 'summary_only 调用 {calls} 次',
      'usage.kpi.adoption': '结果采用率', 'usage.kpi.adoptionSub': '证据文件被后续 read：{adopted} / {eligible}',
      'usage.share.title': '索引工具 vs 原生检索', 'usage.share.subtitle': '仅统计被追踪工作区内观测到的调用',
      'usage.share.jcode': 'JCodeIndex 调用', 'usage.share.native': '原生 grep / read', 'usage.share.grep': 'grep {n}', 'usage.share.read': 'read {n}',
      'usage.share.jcodeShare': 'JCodeIndex 调用份额', 'usage.share.followup': 'JCodeIndex 调用后的原生跟随：grep {grep} · read {read}',
      'usage.share.footnote': '原生 grep/read 只在被追踪的 Java 工作区计数，其他会话中的原生调用不在分母里；份额仅反映已观测范围。',
      'usage.tools.title': '工具调用分布', 'usage.tools.empty': '尚无工具调用记录。', 'usage.tools.name': '工具', 'usage.tools.calls': '{n} 次', 'usage.tools.avgBytes': '{n} / 次', 'usage.tools.bytes': '{n}',
      'usage.tools.more': '其余 {n} 个工具见导出 JSON',
      'usage.signals.title': '提示与路由', 'usage.signals.hints': '提示转化率', 'usage.signals.hintsSub': '{converted} / {shown} 次提示在窗口内转为对应 facade 调用',
      'usage.signals.hintTypes': '提示类型（触发:facade:原因 → 转化 / 展示）', 'usage.signals.hintType': '{key} · {converted} / {shown}', 'usage.signals.noHintTypes': '尚无分类提示记录。',
      'usage.signals.diagnostics': 'Facade 调用 {calls} 次 · 错误 {errors} · 成功但无证据可采纳 {noEvidence} 次',
      'usage.signals.summaryFunnel': '摘要先行 {calls} 次 · 之后同 facade 非摘要成功下钻 {drilldowns} 次（{rate}）',
      'usage.signals.adoptionSignals': '证据使用信号：read {adopted} 条（{readRate}）· edit {edited} 条（{editRate}）· verify {verified} 条（{verifyRate}）· eligible {eligible}',
      'usage.signals.adoptionCI': '95% Wilson 区间：read {readCI} · edit {editCI} · verify {verifyCI}（样本少时区间很宽）',
      'usage.signals.hintCI': '转化率 95% Wilson 区间 {ci}',
      'usage.signals.versions': '核心版本分布（会话数）：{versions}',
      'usage.signals.semantics': '口径：未展示 = hintsShown 为 0（不是漏报机会数）；已展示未转化 = hintsShown − hintsConverted；展示后转化 = hintsConverted。读取配置计入 read，原因区分为 config 或 config_binding。',
      'usage.signals.mode': '加载模式分布', 'usage.signals.eager': 'eager 常驻', 'usage.signals.onDemand': 'on-demand 按需', 'usage.signals.sessions': '{n} 会话', 'usage.signals.calls': '{n} 次调用',
      'usage.signals.audits': '一键审计：生成 {generated} 份报告 · 打开 {opened} 次', 'usage.signals.noAudits': '尚无审计报告记录',
      'usage.note.retention': '统计窗口：保留最近 {sessions} 个会话 · 数据更新于 {time}', 'usage.unavailable': '尚无可展示的使用统计。',
      'panel.filter.all': '全部 {n}', 'panel.filter.ready': '已就绪 {n}', 'panel.filter.indexing': '索引中 {n}', 'panel.filter.stale': '已过期 {n}', 'panel.filter.unavailable': '不可用 {n}', 'panel.filter.unindexed': '未索引 {n}', 'panel.filter.error': '异常 {n}',
      'panel.filterEmpty': '此筛选下没有项目。',
      'panel.state.ready': '已就绪', 'panel.state.indexing': '索引中', 'panel.state.stale': '已过期', 'panel.state.staleAst': 'AST 证据不完整', 'panel.state.unavailable': '实时状态不可用', 'panel.state.unknown': '新鲜度未知', 'panel.state.unindexed': '未索引', 'panel.state.empty': '索引为空', 'panel.state.error': '上次失败',
      'panel.symbols': '符号', 'panel.files': '文件', 'panel.refs': '引用', 'panel.chunks': '代码块', 'panel.storage': '索引占用', 'panel.lastIndexed': '上次索引',
      'panel.neverIndexed': '尚未索引', 'panel.unknown': '—', 'panel.statsUnavailable': '无法读取索引数据库：{reason}',
      'panel.staleNotice': '此索引已过期：工作区有改动尚未建立索引，或索引由旧版核心生成，不能视为最新。请重建索引。',
      'panel.unavailableNotice': '实时控制面不可用，无法确认此索引是否仍然新鲜。以下仅为磁盘上的历史统计，不代表索引已同步。',
      'panel.unknownNotice': '实时控制面尚未返回可识别的新鲜度。此索引不能视为已就绪，请重试或重建索引。',
      'panel.service.title': '实时索引服务不可用', 'panel.service.legacy': '当前为旧版核心回退模式：可以显式重建索引，但无法提供实时阶段进度或新鲜度校验。升级核心并重启 DSH 后可使用完整能力。', 'panel.service.blocked': '无法读取实时索引服务状态，请刷新重试；确认运行时仍可用后再开始索引。',
      'panel.phase.queued': '排队中', 'panel.phase.starting': '准备中', 'panel.phase.running': '处理中', 'panel.phase.done': '已完成', 'panel.phase.failed': '失败', 'panel.phase.scan': '扫描文件', 'panel.phase.hash': '比对哈希', 'panel.phase.parse': '解析文件', 'panel.phase.write': '写入索引',
      'panel.start': '开始索引', 'panel.rebuild': '重建索引', 'panel.retry': '重试', 'panel.reindexing': '正在启动…', 'panel.remove': '移除',
      'panel.confirmRemoveTitle': '取消跟踪此工作区？', 'panel.confirmRemoveDesc': '将 {name} 从 JCodeIndex 移除。仅取消跟踪，不会删除磁盘上已有的 .jindexer 索引文件。', 'panel.cancel': '取消', 'panel.confirm': '确认移除',
      'panel.removeBusy': '正在移除…', 'panel.addBusy': '正在添加…', 'panel.close': '关闭',
      'panel.running': '正在后台建立/更新索引，已用时 {time}。离开页面后任务会继续运行。',
      'panel.stage': '当前阶段：{phase}', 'panel.progress': '已处理：{progress}',
      'panel.finished': '最近一次索引成功，用时 {time}。', 'panel.finishedPending': '最近一次索引已完成，用时 {time}，但仍有 {count} 个 Java 文件的 AST 用法待重试；证据不完整，详见下方明细。', 'panel.finishedWithWarnings': '最近一次索引已完成，用时 {time}，但有 {count} 条解析告警或 Java 解析错误；详见下方明细。', 'panel.jobDetails': '查看本次告警与待重试明细', 'panel.job.warnings': '解析告警（{count}）', 'panel.job.errors': 'Java 解析错误（{count}）', 'panel.job.pending': '待重试 AST 用法文件（{count}）', 'panel.failed': '索引失败：{message}', 'panel.log': '查看本次日志', 'panel.noLog': '任务没有输出日志。',
      'panel.started': '已开始索引：{name}', 'panel.removed': '已取消跟踪：{name}',
      'panel.added': '已添加工作区：{name}', 'panel.addedIndexStarted': '已添加工作区并开始后台索引：{name}',
      'panel.addedIndexFailed': '已添加工作区，但未能自动开始索引：{name}（{error}）。可点击“开始索引”重试。',
      'panel.error': '操作失败：{message}', 'panel.rebuildDisabled': '没有可用运行时，暂时无法开始索引。请在设置中配置运行时。', 'panel.serviceDisabled': '实时索引服务不可用，暂时无法开始索引。请刷新状态或检查运行时。',
      'panel.footnote': '索引保存在各项目自己的 .jindexer 目录中，不会上传源代码。索引或维护运行期间每 1.5 秒刷新状态；离开本页后任务会继续在后台运行。',
      'panel.state.configError': '扫描范围配置待修正',
      'panel.fresh.scopeChanged': '扫描范围配置已变化：现有的 include/exclude 或 .gitignore 规则与构建索引时不同，需要完整重建后才能代表当前范围。',
      'panel.fresh.legacy': '索引由旧版核心生成，缺少当前索引格式的完整数据；请完整重建一次（增量索引不会补齐这些数据）。',
      'panel.fresh.configError': '{message}',
      'panel.fresh.configErrorFallback': '扫描范围配置非法，当前沿用上一次有效配置。请修正项目配置；若修复后范围与建索引时一致，无需重建；空结果不能当作项目没有引用或调用。',
      'panel.fresh.configErrorHint': '请先修正扫描范围配置。修正后若范围与建索引时一致，无需重建；在恢复前，空结果不能当作项目没有引用或调用。',
      'panel.fresh.detail': '核心说明：{reason}',
      'panel.fresh.astUsageMissing': 'AST 用法证据未回填或版本不匹配（已记录 {version}，期望 {expected}）：引用结果与死代码结论不可信，空引用结果不能当作没有引用。请重建索引完成 AST 用法回填。',
      'panel.fresh.astUsageIncomplete': '上次索引有 {count} 个 Java 文件的 AST 用法提取失败：这些文件的引用证据不完整，空引用结果与死代码结论不可信。请查看下方解析错误，修复后重建索引；增量索引会定向重试。',
      'panel.fresh.astUsageIncompleteFallback': '部分 Java 文件的 AST 用法提取失败：引用证据不完整，空引用结果与死代码结论不可信。请查看下方解析错误，修复后重建索引；增量索引会定向重试。',
      'panel.fresh.astUsageEvidenceIncomplete': 'AST 用法证据不完整：引用结果与死代码结论不可信，空引用结果不能当作没有引用。请重建索引完成 AST 用法回填。',
      'panel.fresh.pendingSample': '待重试文件示例：{files}',
      'panel.fresh.worktreeChanged': '工作区脏文件摘要与建索引时不一致：已有未提交或未索引的改动，引用与符号结果可能落后于当前工作区。请重建索引。',
      'panel.fresh.worktreeIndexed': '建索引时的脏文件：{count} 个',
      'panel.fresh.worktreeCurrent': '当前脏文件：{count} 个',
      'panel.commitLine': '核心提交信息：{line}',
      'panel.storage.title': '索引存储明细',
      'panel.storage.db': '主库', 'panel.storage.wal': 'WAL 待合并', 'panel.storage.shm': 'SHM', 'panel.storage.total': '物理总占用', 'panel.storage.freeEstimate': '主库空闲页估算',
      'panel.storage.walHint': 'WAL 是预写事务日志：待合并量非零是正常现象，合并并截断后可释放其中的帧。', 'panel.storage.freeHint': '空闲页需要核心执行深度压缩（VACUUM）才会释放；清理 WAL 不会缩小主库。',
      'panel.maintenance.idle': '维护空闲', 'panel.maintenance.checkpointing': '正在合并 WAL…', 'panel.maintenance.title': '空间维护',
      'panel.maintenance.last': '上次维护回执', 'panel.maintenance.none': '暂无维护回执。下次重建成功或手动合并后，核心会在这里返回实际回收量。',
      'panel.maintenance.trigger.auto_reindex': '重建后自动', 'panel.maintenance.trigger.manual': '手动触发', 'panel.maintenance.trigger.other': '{trigger}',
      'panel.maintenance.status.done': '已完成', 'panel.maintenance.status.partial': '部分完成（被占用）', 'panel.maintenance.status.failed': '失败',
      'panel.maintenance.reclaimed': '实际回收', 'panel.maintenance.finishedAt': '完成时间', 'panel.maintenance.duration': '维护耗时', 'panel.maintenance.frames': '已合并帧 {done} / 日志帧 {log}', 'panel.maintenance.busyFlag': '数据库被占用',
      'panel.maintenance.cleanup': '合并 WAL', 'panel.maintenance.cleanupTitle': '让 JCodeIndex 核心合并并截断可释放的 WAL；索引中或维护进行中时不可用。此操作不会缩小主库，也不删除 SQLite 文件。',
      'panel.maintenance.cleanupBusy': '正在合并 WAL…', 'panel.maintenance.cleanupDone': 'WAL 合并完成，实际回收 {bytes}。',
      'panel.maintenance.cleanupPartial': 'WAL 仅部分合并（仍被占用），实际回收 {bytes}。索引数据仍可用，请稍后重试。',
      'panel.maintenance.cleanupBusyError': '项目正在索引或执行维护，请稍后重试。', 'panel.maintenance.cleanupFailed': 'WAL 合并失败：{message}',
      'panel.maintenance.autoDone': '自动 WAL 合并已完成，实际回收 {bytes}。', 'panel.maintenance.autoPartial': '索引成功，但 WAL 暂被占用，仅部分合并（实际回收 {bytes}）；可稍后重试。', 'panel.maintenance.autoFailed': '索引成功，但自动 WAL 收尾维护失败：{message}',
      'panel.maintenance.reason': '核心说明：{message}', 'panel.maintenance.busyHint': '项目正在索引或维护中，操作暂不可用。',
    }
    const panelEn = {
      'panel.title': 'Code Index', 'panel.subtitle': 'Inspect JCodeIndex status for your workspaces, and build, rebuild or remove indexes in the background.',
      'panel.refresh': 'Refresh status', 'panel.refresh.short': 'Refresh', 'panel.add': 'Add workspace', 'panel.openSettings': 'Open settings',
      'panel.loading': 'Reading index status…', 'panel.loadFailed': 'Could not load the index overview: {message}', 'panel.retry': 'Retry',
      'panel.empty': 'No workspace is indexed yet', 'panel.empty.desc': 'Add a Java project from your DSH workspaces. Once indexing starts you can leave this page; the job keeps running in the background.',
      'panel.noWorkspaces': 'No DSH workspace is available to add. Open or add a workspace in DSH first, then refresh.',
      'panel.runtime.java': 'Runtime: Java {version}', 'panel.runtime.native': 'Runtime: GraalVM native', 'panel.runtime.path': 'Executable: {path}',
      'panel.runtime.missing': 'The JCodeIndex runtime is not available yet', 'panel.runtime.hint': 'No Java 21+ or native build was found. Configure Java in settings, or click “Download native build”.',
      'panel.runtime.downloading': 'Native build download: {message} ({percent}%)',
      'panel.stat.projects': 'Tracked workspaces', 'panel.stat.ready': 'Ready', 'panel.stat.indexing': 'Indexing', 'panel.stat.stale': 'Stale', 'panel.stat.unavailable': 'Unavailable / unknown', 'panel.stat.symbols': 'Symbols (ready)', 'panel.stat.files': 'Files (ready)', 'panel.stat.storage': 'Index storage',
      'panel.stat.usageCalls': 'Tool calls', 'panel.stat.usageBytes': 'Recalled text bytes',
      'panel.stat.usageHint': 'Local lifetime JCodeIndex tool calls and tool-returned text bytes (raw text estimate, not a tokenizer count). Only call metadata is counted; no code content is recorded or uploaded.',
      'panel.stat.usageDisabledHint': 'Usage metrics are turned off: these are the historical totals from before they were disabled.',
      'panel.tab.projects': 'Projects & index', 'panel.tab.usage': 'AI usage',
      'usage.title': 'AI adoption overview', 'usage.subtitle': 'Local, offline metadata only; no code content is recorded or uploaded.',
      'usage.export': 'Export JSON', 'usage.disabled': 'Usage metrics are off: these are the historical totals from before they were disabled.',
      'usage.kpi.calls': 'Tool calls', 'usage.kpi.callsSub': '{sessions} sessions · {avg} per session',
      'usage.kpi.bytes': 'Recalled text bytes', 'usage.kpi.bytesSub': '{perCall} per call',
      'usage.kpi.summaryOnly': 'Counts-first share', 'usage.kpi.summaryOnlySub': '{calls} summary_only calls',
      'usage.kpi.adoption': 'Result adoption', 'usage.kpi.adoptionSub': 'Evidence files read afterwards: {adopted} / {eligible}',
      'usage.share.title': 'Index tools vs native search', 'usage.share.subtitle': 'Only calls observed in tracked workspaces are counted',
      'usage.share.jcode': 'JCodeIndex calls', 'usage.share.native': 'Native grep / read', 'usage.share.grep': 'grep {n}', 'usage.share.read': 'read {n}',
      'usage.share.jcodeShare': 'JCodeIndex share of observed calls', 'usage.share.followup': 'Native calls following JCodeIndex calls: grep {grep} · read {read}',
      'usage.share.footnote': 'Native grep/read calls are only counted in tracked Java workspaces; native calls elsewhere are outside the denominator.',
      'usage.tools.title': 'Calls by tool', 'usage.tools.empty': 'No tool calls recorded yet.', 'usage.tools.name': 'Tool', 'usage.tools.calls': '{n} calls', 'usage.tools.avgBytes': '{n} / call', 'usage.tools.bytes': '{n}',
      'usage.tools.more': '{n} more tools in the JSON export',
      'usage.signals.title': 'Hints & routing', 'usage.signals.hints': 'Hint conversion', 'usage.signals.hintsSub': '{converted} / {shown} hints turned into a matching facade call within the window',
      'usage.signals.hintTypes': 'Hint types (trigger:facade:reason → converted / shown)', 'usage.signals.hintType': '{key} · {converted} / {shown}', 'usage.signals.noHintTypes': 'No typed hint records yet.',
      'usage.signals.diagnostics': 'Facade calls {calls} · errors {errors} · successful calls with no eligible evidence {noEvidence}',
      'usage.signals.summaryFunnel': 'Counts-first {calls} calls · drilled down by a later non-summary success on the same facade {drilldowns} times ({rate})',
      'usage.signals.adoptionSignals': 'Evidence usage: read {adopted} ({readRate}) · edit {edited} ({editRate}) · verify {verified} ({verifyRate}) · eligible {eligible}',
      'usage.signals.adoptionCI': '95% Wilson interval: read {readCI} · edit {editCI} · verify {verifyCI} (wide when samples are small)',
      'usage.signals.hintCI': 'Conversion 95% Wilson interval {ci}',
      'usage.signals.versions': 'Core versions (sessions): {versions}',
      'usage.signals.semantics': 'Definitions: never shown = hintsShown is 0 (not a count of missed chances); shown but unconverted = hintsShown − hintsConverted; converted after shown = hintsConverted. Config reads count as read and use reason config or config_binding.',
      'usage.signals.mode': 'Loading mode', 'usage.signals.eager': 'eager', 'usage.signals.onDemand': 'on-demand', 'usage.signals.sessions': '{n} sessions', 'usage.signals.calls': '{n} calls',
      'usage.signals.audits': 'One-click audits: {generated} reports generated · {opened} opened', 'usage.signals.noAudits': 'No audit reports recorded yet',
      'usage.note.retention': 'Window: last {sessions} sessions · updated {time}', 'usage.unavailable': 'No usage statistics to show yet.',
      'panel.filter.all': 'All {n}', 'panel.filter.ready': 'Ready {n}', 'panel.filter.indexing': 'Indexing {n}', 'panel.filter.stale': 'Stale {n}', 'panel.filter.unavailable': 'Unavailable {n}', 'panel.filter.unindexed': 'Not indexed {n}', 'panel.filter.error': 'Issues {n}',
      'panel.filterEmpty': 'No projects match this filter.',
      'panel.state.ready': 'Ready', 'panel.state.indexing': 'Indexing', 'panel.state.stale': 'Stale', 'panel.state.staleAst': 'AST evidence incomplete', 'panel.state.unavailable': 'Live status unavailable', 'panel.state.unknown': 'Freshness unknown', 'panel.state.unindexed': 'Not indexed', 'panel.state.empty': 'Empty index', 'panel.state.error': 'Last run failed',
      'panel.symbols': 'Symbols', 'panel.files': 'Files', 'panel.refs': 'References', 'panel.chunks': 'Chunks', 'panel.storage': 'Storage', 'panel.lastIndexed': 'Last indexed',
      'panel.neverIndexed': 'Never indexed', 'panel.unknown': '—', 'panel.statsUnavailable': 'Cannot read the index database: {reason}',
      'panel.staleNotice': 'This index is stale: workspace changes are not indexed yet, or it was produced by an older core. Do not treat it as up to date. Rebuild the index.',
      'panel.unavailableNotice': 'The live control plane is unavailable, so freshness cannot be confirmed. The figures below are historical on-disk statistics and do not mean the index is in sync.',
      'panel.unknownNotice': 'The live control plane did not report a recognizable freshness state. This index is not considered ready; retry or rebuild it.',
      'panel.service.title': 'Live indexing service is unavailable', 'panel.service.legacy': 'Legacy core fallback is active: explicit rebuilds are allowed, but live phase progress and freshness checks are unavailable. Upgrade the bundled core and restart DSH for the full experience.', 'panel.service.blocked': 'The live indexing service state could not be read. Refresh to retry; make sure the runtime is still available before indexing.',
      'panel.phase.queued': 'Queued', 'panel.phase.starting': 'Starting', 'panel.phase.running': 'Running', 'panel.phase.done': 'Completed', 'panel.phase.failed': 'Failed', 'panel.phase.scan': 'Scanning files', 'panel.phase.hash': 'Comparing file hashes', 'panel.phase.parse': 'Parsing files', 'panel.phase.write': 'Writing index',
      'panel.start': 'Start indexing', 'panel.rebuild': 'Rebuild index', 'panel.retry': 'Retry', 'panel.reindexing': 'Starting…', 'panel.remove': 'Remove',
      'panel.confirmRemoveTitle': 'Stop tracking this workspace?', 'panel.confirmRemoveDesc': 'Remove {name} from JCodeIndex. This only stops tracking; existing .jindexer files on disk are not deleted.', 'panel.cancel': 'Cancel', 'panel.confirm': 'Remove',
      'panel.removeBusy': 'Removing…', 'panel.addBusy': 'Adding…', 'panel.close': 'Close',
      'panel.running': 'A background index job is building/updating this workspace. Elapsed {time}. It keeps running when you leave this page.',
      'panel.stage': 'Phase: {phase}', 'panel.progress': 'Processed: {progress}',
      'panel.finished': 'The latest index run succeeded in {time}.', 'panel.finishedPending': 'The latest index run finished in {time}, but AST usage is still pending for {count} Java file(s). Evidence is incomplete; see the details below.', 'panel.finishedWithWarnings': 'The latest index run finished in {time} with {count} parse warning(s) or Java parse error(s). See the details below.', 'panel.jobDetails': 'Show this run’s warnings and pending retries', 'panel.job.warnings': 'Parse warnings ({count})', 'panel.job.errors': 'Java parse errors ({count})', 'panel.job.pending': 'Files pending AST usage retry ({count})', 'panel.failed': 'Indexing failed: {message}', 'panel.log': 'Show this run’s log', 'panel.noLog': 'The job produced no log output.',
      'panel.started': 'Indexing started: {name}', 'panel.removed': 'Stopped tracking: {name}',
      'panel.added': 'Workspace added: {name}', 'panel.addedIndexStarted': 'Workspace added and background indexing started: {name}',
      'panel.addedIndexFailed': 'Workspace added, but indexing could not start: {name} ({error}). Click “Start indexing” to retry.',
      'panel.error': 'Operation failed: {message}', 'panel.rebuildDisabled': 'No runtime is available, so indexing cannot start. Configure a runtime in settings.', 'panel.serviceDisabled': 'The live indexing service is unavailable, so indexing cannot start. Refresh status or check the runtime.',
      'panel.footnote': 'Indexes live in each project’s own .jindexer directory; source code is never uploaded. Status refreshes every 1.5 s while indexing or maintenance runs; jobs keep going in the background when you leave this page.',
      'panel.state.configError': 'Scope config needs fixing',
      'panel.fresh.scopeChanged': 'Scope configuration changed: the include/exclude or .gitignore rules differ from those used to build this index. Rebuild it to reflect the current scope.',
      'panel.fresh.legacy': 'This index was produced by an older core and lacks data required by the current index format. Run a full rebuild; an incremental update will not backfill it.',
      'panel.fresh.configError': '{message}',
      'panel.fresh.configErrorFallback': 'The indexing scope configuration is invalid. The last valid configuration is still in effect. Fix the project configuration; if the scope matches the indexed scope afterwards, no rebuild is needed. Treat empty results as unreliable until this is resolved.',
      'panel.fresh.configErrorHint': 'Fix the indexing scope configuration first. If the scope matches the indexed scope afterwards, no rebuild is needed; until resolved, do not treat empty results as proof that no references or calls exist.',
      'panel.fresh.detail': 'Core details: {reason}',
      'panel.fresh.astUsageMissing': 'AST usage evidence is not backfilled or its version does not match (recorded {version}, expected {expected}). Reference results and dead-code conclusions are unreliable; empty results do not prove there are no references. Rebuild the index to backfill AST usage evidence.',
      'panel.fresh.astUsageIncomplete': 'AST usage extraction failed for {count} Java file(s) in the last index run: reference evidence for these files is incomplete, so empty reference results and dead-code conclusions are unreliable. Review the parse errors below and rebuild after fixing them; the next incremental index retries these files.',
      'panel.fresh.astUsageIncompleteFallback': 'AST usage extraction failed for some Java files: reference evidence is incomplete, so empty reference results and dead-code conclusions are unreliable. Review the parse errors below and rebuild after fixing them; the next incremental index retries these files.',
      'panel.fresh.astUsageEvidenceIncomplete': 'AST usage evidence is incomplete: reference results and dead-code conclusions are unreliable, and empty results do not prove there are no references. Rebuild the index to backfill AST usage evidence.',
      'panel.fresh.pendingSample': 'Files pending retry (sample): {files}',
      'panel.fresh.worktreeChanged': 'The workspace dirty-file digest differs from the one recorded when indexing: there are uncommitted or unindexed changes, so reference and symbol results may lag behind the working tree. Rebuild the index.',
      'panel.fresh.worktreeIndexed': 'Dirty files when indexed: {count}',
      'panel.fresh.worktreeCurrent': 'Dirty files now: {count}',
      'panel.commitLine': 'Core commit info: {line}',
      'panel.storage.title': 'Index storage details',
      'panel.storage.db': 'Main database', 'panel.storage.wal': 'WAL to checkpoint', 'panel.storage.shm': 'SHM', 'panel.storage.total': 'Physical total', 'panel.storage.freeEstimate': 'Free-page estimate',
      'panel.storage.walHint': 'WAL is the write-ahead transaction log. A non-zero pending size is normal; checkpointing and truncating can release its frames.', 'panel.storage.freeHint': 'Free pages require an explicit VACUUM to release; a WAL cleanup does not shrink the main database.',
      'panel.maintenance.idle': 'Maintenance idle', 'panel.maintenance.checkpointing': 'Checkpointing WAL…', 'panel.maintenance.title': 'Space maintenance',
      'panel.maintenance.last': 'Latest maintenance receipt', 'panel.maintenance.none': 'No maintenance receipt yet. After the next successful rebuild or manual checkpoint, the core reports the actual bytes reclaimed here.',
      'panel.maintenance.trigger.auto_reindex': 'Automatic after rebuild', 'panel.maintenance.trigger.manual': 'Manual', 'panel.maintenance.trigger.other': '{trigger}',
      'panel.maintenance.status.done': 'Done', 'panel.maintenance.status.partial': 'Partial (busy)', 'panel.maintenance.status.failed': 'Failed',
      'panel.maintenance.reclaimed': 'Actually reclaimed', 'panel.maintenance.finishedAt': 'Finished', 'panel.maintenance.duration': 'Maintenance time', 'panel.maintenance.frames': 'Frames merged {done} / log frames {log}', 'panel.maintenance.busyFlag': 'Database busy',
      'panel.maintenance.cleanup': 'Merge WAL', 'panel.maintenance.cleanupTitle': 'Ask the JCodeIndex core to checkpoint and truncate releasable WAL. Unavailable while indexing or another maintenance task runs. This never shrinks the main database or deletes SQLite files.',
      'panel.maintenance.cleanupBusy': 'Merging WAL…', 'panel.maintenance.cleanupDone': 'WAL merged; {bytes} actually reclaimed.',
      'panel.maintenance.cleanupPartial': 'WAL was only partially checkpointed (still busy); {bytes} actually reclaimed. The index remains usable; try again later.',
      'panel.maintenance.cleanupBusyError': 'The project is indexing or running maintenance. Try again later.', 'panel.maintenance.cleanupFailed': 'WAL merge failed: {message}',
      'panel.maintenance.autoDone': 'Automatic WAL checkpoint completed; {bytes} actually reclaimed.', 'panel.maintenance.autoPartial': 'Index succeeded, but the WAL was partially busy and only partly checkpointed ({bytes} reclaimed). You can retry later.', 'panel.maintenance.autoFailed': 'Index succeeded, but automatic WAL maintenance failed: {message}',
      'panel.maintenance.reason': 'Core details: {message}', 'panel.maintenance.busyHint': 'The project is indexing or running maintenance; this action is temporarily unavailable.',
    }
    Object.assign(zh, panelZh)
    Object.assign(en, panelEn)

    // —— 1.0.0 core 档 6 个任务型 facade 的工具结果视图（tool.call.toolview）——
    // 渲染只消费 brief 信封（answer/evidence/next/index/report/truncated）；
    // verbose:true 时信封与底层平铺字段同时存在，原始 JSON 收进可展开的 details。
    const FACADE_TOOL_NAMES = Object.freeze(['jcode_impact', 'jcode_routes', 'jcode_beans', 'jcode_config', 'jcode_audit', 'jcode_index'])
    const FACADE_WIRE_NAMES = Object.freeze(FACADE_TOOL_NAMES.map((name) => `mcp__jcodeindex__${name}`))
    const FACADE_ENVELOPE_KEYS = Object.freeze(['answer', 'evidence', 'counts', 'verify', 'next', 'index', 'index_notice', 'truncated', 'report'])
    const viewZh = {
      'view.title': 'JCodeIndex',
      'view.preparing': '正在准备 JCodeIndex 查询…',
      'view.running': '正在执行 JCodeIndex 查询…',
      'view.evidence': '证据',
      'view.next': '下一页游标',
      'view.nextHint': '把 next.cursor 原样传入同一个工具与同一组查询参数即可继续；只可调整 limit、detail、fields 等展示参数。',
      'view.nextAbsent': '结果被截断，但没有更多游标。',
      'view.truncated': '还有更多结果',
      'view.index': '索引',
      'view.indexRefreshing': '刷新中',
      'view.indexNoticeStale': '索引已过期：结果基于旧索引；后台自动刷新中，可能不含刚发生的变更。',
      'view.indexNoticeEmpty': '索引为空或尚未构建：后台正在准备索引，当前结果可能不完整。',
      'view.indexNoticeGeneric': '索引未就绪：结果可能不完整或已过期，请稍后用 jcode_index status 查看。',
      'view.negativeUnsafe': '索引未就绪、正在刷新或引用证据可能不完整：零结果与“未使用”类结论不可靠，请用 verify[] 或 jcode_index status 复核后再下结论。',
      'view.counts': '计数',
      'view.verify': '建议核实',
      'view.report': '统计',
      'view.raw': '查看原始 JSON',
      'view.errorTitle': 'JCodeIndex 调用失败',
      'view.rawFallback': '非标准 brief 输出（原样显示）：',
      'view.verboseNote': 'verbose：下方原始 JSON 同时包含底层完整平铺字段与信封。',
      'view.error.coreUnavailable': '当前是 core 精简档：只有 6 个任务型 facade 可用（jcode_impact / jcode_routes / jcode_beans / jcode_config / jcode_audit / jcode_index）。请改用 facade，或在插件设置把工具档位切到 full 并重载。',
      'view.error.fullUnavailable': '当前是 full 完整档：不提供 jcode_* facade。请直接调用底层工具（如 find_references、index_status），或在插件设置把工具档位切到 core 并重载。',
      'view.error.invalidFields': 'fields 包含未知字段。请去掉 fields（或用 verbose:true 查看完整字段）后重试。',
      'view.error.cursor': 'cursor 不能跨工具复用，也不能在修改查询条件后复用。请把上一次响应的 next.cursor 原样传给同一个工具，并保持查询参数不变。',
      'view.error.generic': '请查看下方错误信息；必要时用 jcode_index status 检查索引状态。',
    }
    const viewEn = {
      'view.title': 'JCodeIndex',
      'view.preparing': 'Preparing JCodeIndex query…',
      'view.running': 'Running JCodeIndex query…',
      'view.evidence': 'Evidence',
      'view.next': 'Next-page cursor',
      'view.nextHint': 'Pass next.cursor back unchanged to the same facade with the same query arguments; only display arguments such as limit, detail and fields may change.',
      'view.nextAbsent': 'The result was truncated, but no next cursor is present.',
      'view.truncated': 'More results available',
      'view.index': 'Index',
      'view.indexRefreshing': 'refreshing',
      'view.indexNoticeStale': 'Index is stale: this result uses the old index while a background refresh is running and may miss recent changes.',
      'view.indexNoticeEmpty': 'The index is empty or not built yet: a background index is being prepared and these results may be incomplete.',
      'view.indexNoticeGeneric': 'The index is not ready: results may be incomplete or out of date. Check jcode_index status shortly.',
      'view.negativeUnsafe': 'The index is not ready, is refreshing, or reference evidence may be incomplete: zero results and "not used" conclusions are unreliable. Verify with verify[] or jcode_index status before concluding.',
      'view.counts': 'Counts',
      'view.verify': 'Verify',
      'view.report': 'Report',
      'view.raw': 'Show raw JSON',
      'view.errorTitle': 'JCodeIndex call failed',
      'view.rawFallback': 'Non-standard brief output (shown as-is):',
      'view.verboseNote': 'verbose: the raw JSON below contains both the full shaped fields and the envelope.',
      'view.error.coreUnavailable': 'The core profile is active: only six task facades are available (jcode_impact, jcode_routes, jcode_beans, jcode_config, jcode_audit, jcode_index). Use a facade, or switch the tool profile to full in the plugin settings and reload.',
      'view.error.fullUnavailable': 'The full profile is active: jcode_* facades are not provided. Call the underlying tools directly (for example find_references or index_status), or switch the tool profile to core in the plugin settings and reload.',
      'view.error.invalidFields': 'fields contains unknown names. Drop fields (or use verbose:true to inspect complete fields) and try again.',
      'view.error.cursor': 'A cursor cannot be reused across facades or after changing query arguments. Pass the previous response\'s next.cursor unchanged to the same facade with the same query arguments.',
      'view.error.generic': 'Read the error below, and use jcode_index status to check the index if needed.',
    }
    Object.assign(zh, viewZh)
    Object.assign(en, viewEn)
    // —— 1.0.0 M2：主动辅助配置、一键审计与报告查看 ——
    const m2Zh = {
      'm2.routing.legend': '主动辅助',
      'm2.autoIndex.title': '打开项目时自动建立索引',
      'm2.autoIndex.desc': '检测到 Java/Spring 工作区后，在后台预热索引，并通过会话提示告知就绪、重建中或失败原因。',
      'm2.proactiveHints.title': '原生搜索后的工具提示',
      'm2.proactiveHints.desc': '在受跟踪 Java 项目的原生 grep/read 出现高置信结构信号后追加项目级工具提示；未转化会自适应退避，不改写原始结果。',
      'm2.promptGuidance.title': '注入 JCodeIndex 路由规则',
      'm2.promptGuidance.desc': '在 core 档且为 Java 工作区时注入简短先手规则：改动前预检/结构查询用 facade，单点查找仍用 grep/read。',
      'm2.reportsDir.title': '审计报告目录',
      'm2.reportsDir.desc': '相对项目根的目录，默认 .jindexer/reports；存在的 .git 仓库会把它加入 .gitignore。',
      'm2.reportsDir.placeholder': '.jindexer/reports',
      'm2.reportsDir.error': '报告目录必须是项目内的相对路径，且不能包含 .. 或使用绝对路径。',
      'm2.metricsEnabled.title': '本地离线度量',
      'm2.metricsEnabled.desc': '仅在本机统计会话、工具调用与模式、提示转化、同文件 read 采纳及审计报告使用情况；只保存计数、名称与时间等元数据，不联网、不上传、不保存代码内容或路径。关闭后停止采集且不再写入。',
      'metrics.title': '本地度量（离线）',
      'metrics.localBadge': '仅本机',
      'metrics.desc': '只统计工具调用次数、模式、提示转化、同文件 read 采纳与审计报告使用情况；不联网、不上传，不保存代码内容、文件路径或原始会话 ID。',
      'metrics.loading': '正在读取本机统计…',
      'metrics.unavailable': '暂无统计快照。',
      'metrics.disabled': '本地度量已关闭：不再采集新数据，也不再写入统计文件。',
      'metrics.sessions': '会话',
      'metrics.sessionsSub': 'eager {eager} · on-demand {onDemand}',
      'metrics.jcodeCalls': 'jcode 工具调用',
      'metrics.callsSub': 'eager {eager} · on-demand {onDemand}',
      'metrics.native': '原生 grep / read',
      'metrics.nativeSub': '与 jcode 调用对比',
      'metrics.hints': '提示展示 → 转化',
      'metrics.hintsSub': '3 轮内调用对应 facade',
      'metrics.adoption': '结果 → 同文件 read 采纳',
      'metrics.adoptionSub': '3 轮内读取证据文件',
      'metrics.audits': '审计报告 生成 / 打开',
      'metrics.auditsSub': '完成 {completed} · 失败 {failed}',
      'metrics.jcodeBytes': 'jcode 结果文本字节',
      'metrics.jcodeBytesSub': '按返回文本估算的原始字节量（非 tokenizer）',
      'metrics.summaryOnly': 'summary-only 调用',
      'metrics.summaryOnlySub': '仅 count/verify · 之后 3 次原生调用 grep {grep} / read {read}',
      'metrics.summaryFunnel': '摘要先行 → 同 facade 下钻',
      'metrics.summaryFunnelSub': 'summary_only {calls} 次 · 之后 3 轮内非摘要成功调用',
      'metrics.adoptionSignals': '证据使用 read {read} · edit {edited} · verify {verify}',
      'metrics.adoptionCI': '95% CI {ci}',
      'metrics.versions': '核心版本分布：{versions}',
      'metrics.byTool': 'jcode 工具分布',
      'metrics.byToolEmpty': '尚无 jcode 工具调用',
      'metrics.export': '导出 JSON',
      'metrics.refresh': '刷新统计',
      'metrics.footnote': '数据仅保存在本机 DSH 数据目录（最多保留 {sessions} 个会话，滚动淘汰最旧会话）；生成于 {time}。',
      'audit.title': '一键审计',
      'audit.desc': '在后台运行核心 audit CLI，生成 Markdown 与 JSON 报告到项目的 .jindexer/reports/ 目录；无需模型会话。',
      'audit.kind.dead-code': '死代码审计',
      'audit.kind.half-wired': '半接线组件',
      'audit.kind.config': '配置审计',
      'audit.kind.all': '全部审计',
      'audit.running': '正在运行 {kind}…（{time}）',
      'audit.success': '{kind}完成：{count} 项发现，生成 {n} 份报告。',
      'audit.successStale': '{kind}完成（索引非最新，结果可能已过期）：{count} 项发现，生成 {n} 份报告。',
      'audit.failed': '审计失败：{message}',
      'audit.needsIndex': '请先构建索引：点击“重建索引”或调用 jcode_index（mode:"reindex"），待索引就绪后再运行审计。',
      'audit.reports': '审计报告',
      'audit.noReports': '还没有审计报告。选择一个审计类型即可在后台生成。',
      'audit.open': '打开',
      'audit.close': '关闭',
      'audit.loadingReport': '正在打开报告…',
      'audit.reportTitle': '审计报告 · {name}',
      'audit.openFailed': '无法打开报告：{message}',
      'audit.busy': '已有审计任务正在运行，请等待完成。',
      'audit.unavailable': '当前运行时不可用，或项目路径缺失。',
      'audit.runningHint': '审计在后台运行，可继续使用其他功能；完成后报告会自动出现在列表里。',
      'audit.staleHint': '索引非最新：本次结果可能未包含最近变更，建议重建索引后重新审计。',
      'audit.exitHint': '退出码 3 表示索引不可用/未就绪；退出码 2 表示参数或配置错误。',
    }
    const m2En = {
      'm2.routing.legend': 'Proactive assistance',
      'm2.autoIndex.title': 'Index Java projects when a session opens',
      'm2.autoIndex.desc': 'Detects Java/Spring workspaces and warms up the index in the background, then notifies the session when it is ready, refreshing or failed.',
      'm2.proactiveHints.title': 'Tool hints after native searches',
      'm2.proactiveHints.desc': 'After high-confidence structural signals in native grep/read on a tracked Java project, appends a project-aware tool hint; ignored hints back off adaptively. The original result is never rewritten.',
      'm2.promptGuidance.title': 'Inject JCodeIndex routing guidance',
      'm2.promptGuidance.desc': 'In the core profile on Java workspaces, adds a short upfront rule: precheck and structural questions use facades; single-point lookups still use grep/read.',
      'm2.reportsDir.title': 'Audit report directory',
      'm2.reportsDir.desc': 'Directory relative to the project root; defaults to .jindexer/reports and is added to .gitignore when the project is a Git repository.',
      'm2.reportsDir.placeholder': '.jindexer/reports',
      'm2.reportsDir.error': 'The report directory must be a relative path inside the project and must not contain .. segments.',
      'm2.metricsEnabled.title': 'Local offline metrics',
      'm2.metricsEnabled.desc': 'Counts sessions, tool calls and modes, hint conversions, same-file read adoption and audit report usage on this machine only. Only metadata such as counters, names and timestamps is stored; nothing is sent over the network and no code content or paths are saved. Turning this off stops collection and further writes.',
      'metrics.title': 'Local metrics (offline)',
      'metrics.localBadge': 'On this device',
      'metrics.desc': 'Counts only tool calls, modes, hint conversions, same-file read adoption and audit report usage. No network, no upload, and no code content, file paths or raw session IDs are stored.',
      'metrics.loading': 'Reading local metrics…',
      'metrics.unavailable': 'No metrics snapshot yet.',
      'metrics.disabled': 'Local metrics are off: no new data is collected and the metrics file is not written.',
      'metrics.sessions': 'Sessions',
      'metrics.sessionsSub': 'eager {eager} · on-demand {onDemand}',
      'metrics.jcodeCalls': 'JCodeIndex tool calls',
      'metrics.callsSub': 'eager {eager} · on-demand {onDemand}',
      'metrics.native': 'Native grep / read',
      'metrics.nativeSub': 'Compared with JCodeIndex calls',
      'metrics.hints': 'Hints shown → converted',
      'metrics.hintsSub': 'Facade called within 3 rounds',
      'metrics.adoption': 'Result → same-file read adopted',
      'metrics.adoptionSub': 'Evidence file read within 3 rounds',
      'metrics.audits': 'Audit reports generated / opened',
      'metrics.auditsSub': '{completed} completed · {failed} failed',
      'metrics.jcodeBytes': 'JCodeIndex result text bytes',
      'metrics.jcodeBytesSub': 'Raw returned text bytes, not a tokenizer count',
      'metrics.summaryOnly': 'summary-only calls',
      'metrics.summaryOnlySub': 'counts/verify only · native `grep` {grep} / `read` {read} in the next 3 calls',
      'metrics.summaryFunnel': 'Counts first → same-facade drill-down',
      'metrics.summaryFunnelSub': '{calls} summary_only calls · non-summary success within the next 3 rounds',
      'metrics.adoptionSignals': 'Evidence usage read {read} · edit {edited} · verify {verify}',
      'metrics.adoptionCI': '95% CI {ci}',
      'metrics.versions': 'Core versions: {versions}',
      'metrics.byTool': 'JCodeIndex tool breakdown',
      'metrics.byToolEmpty': 'No JCodeIndex tool calls yet',
      'metrics.export': 'Export JSON',
      'metrics.refresh': 'Refresh metrics',
      'metrics.footnote': 'Stored only in the local DSH data directory (up to {sessions} sessions, oldest evicted first); generated at {time}.',
      'audit.title': 'One-click audit',
      'audit.desc': 'Runs the core audit CLI in the background and writes Markdown and JSON reports to the project’s .jindexer/reports/ directory, without a model session.',
      'audit.kind.dead-code': 'Dead-code audit',
      'audit.kind.half-wired': 'Half-wired components',
      'audit.kind.config': 'Configuration audit',
      'audit.kind.all': 'All audits',
      'audit.running': 'Running {kind}… ({time})',
      'audit.success': '{kind} finished: {count} findings, {n} reports generated.',
      'audit.successStale': '{kind} finished (index may be stale): {count} findings, {n} reports generated.',
      'audit.failed': 'Audit failed: {message}',
      'audit.needsIndex': 'Build the index first: click Reindex or call jcode_index (mode:"reindex"), then run the audit again.',
      'audit.reports': 'Audit reports',
      'audit.noReports': 'No audit reports yet. Pick an audit kind to generate them in the background.',
      'audit.open': 'Open',
      'audit.close': 'Close',
      'audit.loadingReport': 'Opening report…',
      'audit.reportTitle': 'Audit report · {name}',
      'audit.openFailed': 'Could not open report: {message}',
      'audit.busy': 'An audit is already running for this project.',
      'audit.unavailable': 'The runtime is not ready or the project path is missing.',
      'audit.runningHint': 'The audit runs in the background; you can keep working here. Reports appear in the list when finished.',
      'audit.staleHint': 'The index is stale: this audit may miss recent changes. Reindex and run it again for fresh results.',
      'audit.exitHint': 'Exit code 3 means the index is unavailable or not ready; exit code 2 means invalid arguments or configuration.',
    }
    Object.assign(zh, m2Zh)
    Object.assign(en, m2En)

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

    function normalizeToolProfile(value) {
      return value === 'full' ? 'full' : 'core'
    }

    function defaultToolLoading(profile) {
      return profile === 'core' ? 'eager' : 'on-demand'
    }

    function normalizeToolLoading(value, profile) {
      return value === 'eager' || value === 'on-demand' ? value : defaultToolLoading(profile)
    }

    function makeDraft(values) {
      const v = values && typeof values === 'object' && !Array.isArray(values) ? values : {}
      const projects = Array.isArray(v.projects)
        ? v.projects.filter((p) => p && typeof p === 'object').map((p) => ({ name: str(p.name), root: str(p.root) }))
        : []
      const toolProfile = normalizeToolProfile(v.toolProfile)
      return {
        mode: projects.length > 0 ? 'multi' : 'single',
        projectRoot: str(v.projectRoot),
        projects: projects.length > 0 ? projects : [{ name: '', root: '' }],
        javaPath: str(v.javaPath),
        nativePath: str(v.nativePath),
        runtimeMode: v.runtimeMode === 'java' || v.runtimeMode === 'native' ? v.runtimeMode : 'auto',
        jarPath: str(v.jarPath),
        toolProfile,
        toolLoading: normalizeToolLoading(v.toolLoading, toolProfile),
        autoIndex: v.autoIndex !== false,
        proactiveHints: v.proactiveHints !== false,
        promptGuidance: v.promptGuidance !== false,
        metricsEnabled: v.metricsEnabled !== false,
        reportsDir: str(v.reportsDir),
        startup: formatSeconds(v.startupTimeoutMs === undefined ? 60_000 : v.startupTimeoutMs),
        toolCall: formatSeconds(v.toolCallTimeoutMs === undefined ? 600_000 : v.toolCallTimeoutMs),
        envText: envToText(v.env),
      }
    }

    function draftEquals(a, b) {
      if (!a || !b) return a === b
      if (
        a.mode !== b.mode || a.projectRoot !== b.projectRoot || a.javaPath !== b.javaPath || a.nativePath !== b.nativePath
        || a.runtimeMode !== b.runtimeMode
        || a.jarPath !== b.jarPath || a.toolProfile !== b.toolProfile || a.toolLoading !== b.toolLoading || a.startup !== b.startup
        || a.autoIndex !== b.autoIndex || a.proactiveHints !== b.proactiveHints || a.promptGuidance !== b.promptGuidance
        || a.metricsEnabled !== b.metricsEnabled
        || a.reportsDir !== b.reportsDir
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
      if (draft.toolProfile !== 'core' && draft.toolProfile !== 'full') {
        errors.toolProfile = { key: 'error.toolProfile' }
      }
      if (draft.runtimeMode !== 'auto' && draft.runtimeMode !== 'java' && draft.runtimeMode !== 'native') {
        errors.runtimeMode = { key: 'runtime.errorMode' }
      }
      const relativeReports = str(draft.reportsDir).trim()
      if (relativeReports && (/^[\\/]/.test(relativeReports) || /^[A-Za-z]:/.test(relativeReports) || relativeReports.split(/[\\/]+/).includes('..'))) {
        errors.reportsDir = { key: 'm2.reportsDir.error' }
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
      const toolProfile = normalizeToolProfile(v.toolProfile)
      return {
        projectRoot: str(v.projectRoot).trim(),
        projects,
        javaPath: str(v.javaPath).trim(),
        nativePath: str(v.nativePath).trim(),
        runtimeMode: v.runtimeMode === 'java' || v.runtimeMode === 'native' ? v.runtimeMode : 'auto',
        jarPath: str(v.jarPath).trim(),
        toolProfile,
        toolLoading: normalizeToolLoading(v.toolLoading, toolProfile),
        autoIndex: v.autoIndex !== false,
        proactiveHints: v.proactiveHints !== false,
        promptGuidance: v.promptGuidance !== false,
        metricsEnabled: v.metricsEnabled !== false,
        reportsDir: str(v.reportsDir).trim() || '.jindexer/reports',
        startupTimeoutMs: typeof v.startupTimeoutMs === 'number' ? v.startupTimeoutMs : 60_000,
        toolCallTimeoutMs: typeof v.toolCallTimeoutMs === 'number' ? v.toolCallTimeoutMs : 600_000,
        env,
      }
    }

    function configsEqual(a, b) {
      return a.projectRoot === b.projectRoot && a.javaPath === b.javaPath && a.nativePath === b.nativePath
        && a.runtimeMode === b.runtimeMode && a.jarPath === b.jarPath
        && a.toolProfile === b.toolProfile && a.toolLoading === b.toolLoading && a.startupTimeoutMs === b.startupTimeoutMs
        && a.autoIndex === b.autoIndex && a.proactiveHints === b.proactiveHints && a.promptGuidance === b.promptGuidance
        && a.metricsEnabled === b.metricsEnabled
        && a.reportsDir === b.reportsDir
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
        nativePath: draft.nativePath.trim(),
        runtimeMode: draft.runtimeMode,
        jarPath: draft.jarPath.trim(),
        toolProfile: draft.toolProfile,
        toolLoading: draft.toolLoading,
        autoIndex: draft.autoIndex !== false,
        proactiveHints: draft.proactiveHints !== false,
        promptGuidance: draft.promptGuidance !== false,
        metricsEnabled: draft.metricsEnabled !== false,
        reportsDir: str(draft.reportsDir).trim() || '.jindexer/reports',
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
      if (base.nativePath !== desired.nativePath) ops.push({ op: 'set', path: ['nativePath'], value: desired.nativePath })
      if (base.jarPath !== desired.jarPath) ops.push({ op: 'set', path: ['jarPath'], value: desired.jarPath })
      if (base.runtimeMode !== desired.runtimeMode) ops.push({ op: 'set', path: ['runtimeMode'], value: desired.runtimeMode })
      if (base.toolProfile !== desired.toolProfile) ops.push({ op: 'set', path: ['toolProfile'], value: desired.toolProfile })
      if (base.toolLoading !== desired.toolLoading) ops.push({ op: 'set', path: ['toolLoading'], value: desired.toolLoading })
      if (base.autoIndex !== desired.autoIndex) ops.push({ op: 'set', path: ['autoIndex'], value: desired.autoIndex })
      if (base.proactiveHints !== desired.proactiveHints) ops.push({ op: 'set', path: ['proactiveHints'], value: desired.proactiveHints })
      if (base.promptGuidance !== desired.promptGuidance) ops.push({ op: 'set', path: ['promptGuidance'], value: desired.promptGuidance })
      if (base.metricsEnabled !== desired.metricsEnabled) ops.push({ op: 'set', path: ['metricsEnabled'], value: desired.metricsEnabled })
      if (base.reportsDir !== desired.reportsDir) ops.push({ op: 'set', path: ['reportsDir'], value: desired.reportsDir })
      if (base.startupTimeoutMs !== desired.startupTimeoutMs) ops.push({ op: 'set', path: ['startupTimeoutMs'], value: desired.startupTimeoutMs })
      if (base.toolCallTimeoutMs !== desired.toolCallTimeoutMs) ops.push({ op: 'set', path: ['toolCallTimeoutMs'], value: desired.toolCallTimeoutMs })
      if (JSON.stringify(base.env) !== JSON.stringify(desired.env)) ops.push({ op: 'set', path: ['env'], value: desired.env })
      return { ok: true, errors: {}, ops, desired }
    }

    // —— 1.0.0 facade 结果解析（纯函数，可用 __test 单测）——
    function facadeTextFromContent(content) {
      if (typeof content === 'string') return content
      if (!Array.isArray(content)) return ''
      return content
        .filter((part) => part && typeof part === 'object' && part.type === 'text' && typeof part.text === 'string')
        .map((part) => part.text)
        .join('\n')
    }

    /** Original MCP text of a tool-result block, tolerating missing/partial data. */
    function facadeRawText(block) {
      if (!block || typeof block !== 'object') return ''
      const fromContent = facadeTextFromContent(block.content)
      if (fromContent) return fromContent
      if (block.error && typeof block.error === 'object') {
        if (typeof block.error.message === 'string') return block.error.message
        if (typeof block.error.reason === 'string') return block.error.reason
      }
      return ''
    }

    /**
     * Classify a facade's text result:
     * - envelope: the brief contract {answer, [evidence], [counts], [verify], next, index, truncated, [report]}
     *   (summary_only=true returns counts/verify without evidence/report)
     * - error: JSON-RPC top-level {error:{code,message}} or a plugin-side rpcError
     * - raw / empty: anything unparseable (the view renders it as-is)
     */
    function parseFacadePayload(text) {
      const raw = typeof text === 'string' ? text.trim() : ''
      if (!raw) return { kind: 'empty', raw: '' }
      let data
      try {
        data = JSON.parse(raw)
      } catch (error) {
        data = undefined
      }
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        const err = data.error && typeof data.error === 'object'
          ? data.error
          : (data.rpcError && typeof data.rpcError === 'object' ? data.rpcError : null)
        if (err && (typeof err.message === 'string' || typeof err.code === 'number' || typeof err.code === 'string')) {
          return {
            kind: 'error', raw,
            code: err.code === undefined ? null : err.code,
            message: typeof err.message === 'string' ? err.message : String(err.code),
          }
        }
        if (!Object.prototype.hasOwnProperty.call(data, 'answer') && data.code !== undefined
          && (typeof data.message === 'string' || typeof data.message === 'number')) {
          return { kind: 'error', raw, code: data.code, message: String(data.message) }
        }
        const hasReport = Boolean(data.report && typeof data.report === 'object')
        const hasCounts = Boolean(data.counts && typeof data.counts === 'object' && !Array.isArray(data.counts))
        if (typeof data.answer === 'string' && (hasReport || hasCounts)
          && Object.prototype.hasOwnProperty.call(data, 'next')
          && Object.prototype.hasOwnProperty.call(data, 'index')) {
          const evidence = Array.isArray(data.evidence)
            ? data.evidence.filter((e) => e && typeof e === 'object').slice(0, 5).map((e) => ({
                file: str(e.file),
                line: typeof e.line === 'number' ? e.line : (typeof e.line === 'string' && e.line ? e.line : null),
                symbol: str(e.symbol),
                kind: str(e.kind),
                note: str(e.note),
              }))
            : []
          const nextCursor = data.next && typeof data.next === 'object' && typeof data.next.cursor === 'string' && data.next.cursor
            ? data.next.cursor
            : null
          const idx = data.index && typeof data.index === 'object' ? data.index : {}
          const notice = data.index_notice && typeof data.index_notice === 'object' ? data.index_notice : null
          const counts = hasCounts ? {
            total: typeof data.counts.total === 'number' ? data.counts.total : null,
            returned: typeof data.counts.returned === 'number' ? data.counts.returned : null,
            hasMore: data.counts.has_more === true,
            summary: data.counts.summary && typeof data.counts.summary === 'object' && !Array.isArray(data.counts.summary) ? data.counts.summary : {},
            pagination: data.counts.pagination && typeof data.counts.pagination === 'object' && !Array.isArray(data.counts.pagination) ? data.counts.pagination : null,
          } : null
          const verify = Array.isArray(data.verify)
            ? data.verify.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim())
            : []
          const flatExtraKeys = Object.keys(data).filter((key) => FACADE_ENVELOPE_KEYS.indexOf(key) === -1)
          return {
            kind: 'envelope',
            raw,
            answer: data.answer,
            evidence,
            nextCursor,
            truncated: data.truncated === true,
            index: {
              state: str(idx.state),
              commit: str(idx.commit),
              head: str(idx.head),
              committedLine: str(idx.committed_line),
              refreshing: idx.refreshing === true,
              fresh: typeof idx.fresh === 'boolean' ? idx.fresh : null,
              negativeClaimSafe: typeof idx.negative_claim_safe === 'boolean' ? idx.negative_claim_safe : null,
            },
            indexNotice: notice ? {
              state: str(notice.state),
              indexing: notice.indexing === true,
              detection: str(notice.detection),
              message: str(notice.message),
              commitLine: str(notice.index_commit_line),
            } : null,
            counts,
            verify,
            report: data.report,
            // verbose:true / detail:"full" 会在信封之外附上底层完整平铺字段。
            verbose: flatExtraKeys.length > 0,
          }
        }
      } else if (/Tool execution failed:|tool_not_available_in_(core|full)_profile|参数无效|invalid_fields|invalid_cursor/.test(raw)) {
        return { kind: 'error', raw, code: null, message: raw }
      }
      return { kind: 'raw', raw }
    }

    /** Map a JSON-RPC error message to a readable localized hint key. */
    function facadeErrorHintKey(message) {
      const text = typeof message === 'string' ? message : ''
      if (text.indexOf('tool_not_available_in_core_profile') !== -1) return 'view.error.coreUnavailable'
      if (text.indexOf('tool_not_available_in_full_profile') !== -1) return 'view.error.fullUnavailable'
      if (text.indexOf('invalid_fields') !== -1) return 'view.error.invalidFields'
      if (/cursor|游标/i.test(text)) return 'view.error.cursor'
      return 'view.error.generic'
    }

    /** Compact report facts for the brief view (never assumes a flat legacy shape). */
    function summarizeFacadeReport(report) {
      const out = []
      if (!report || typeof report !== 'object') return out
      const push = (label, value) => {
        if (value === null || value === undefined || value === '') return
        if (out.some((item) => item.label === label)) return
        out.push({ label, value: String(value) })
      }
      const pages = report.pagination && typeof report.pagination === 'object' ? report.pagination : null
      if (pages) {
        if (typeof pages.total === 'number') push('total', pages.total)
        if (typeof pages.returned === 'number') push('returned', pages.returned)
        if (typeof pages.offset === 'number') push('offset', pages.offset)
        if (typeof pages.limit === 'number') push('limit', pages.limit)
        if (typeof pages.next_offset === 'number') push('next_offset', pages.next_offset)
        if (typeof pages.has_more === 'boolean') push('has_more', String(pages.has_more))
      }
      push('total', report.total)
      if (typeof report.returned === 'number') push('returned', report.returned)
      if (typeof report.offset === 'number') push('offset', report.offset)
      if (typeof report.limit === 'number') push('limit', report.limit)
      if (report.has_more === true) push('has_more', 'true')
      const summary = report.summary && typeof report.summary === 'object' ? report.summary : null
      if (summary) {
        for (const key of ['total_candidates', 'uncertain_total', 'framework_usage_total', 'read_write_asymmetry_total', 'usage_status']) {
          if (summary[key] !== undefined && summary[key] !== null) push(key, summary[key])
        }
      }
      return out
    }

    /** Compact facts for summary_only counts (total/returned/has_more/summary/pagination). */
    function summarizeFacadeCounts(counts) {
      const out = []
      if (!counts || typeof counts !== 'object') return out
      const push = (label, value) => {
        if (value === null || value === undefined || value === '') return
        if (out.some((item) => item.label === label)) return
        out.push({ label, value: String(value) })
      }
      const pages = counts.pagination && typeof counts.pagination === 'object' ? counts.pagination : null
      if (pages) {
        if (typeof pages.total === 'number') push('total', pages.total)
        if (typeof pages.returned === 'number') push('returned', pages.returned)
        if (typeof pages.offset === 'number') push('offset', pages.offset)
        if (typeof pages.limit === 'number') push('limit', pages.limit)
        if (typeof pages.next_offset === 'number') push('next_offset', pages.next_offset)
        if (typeof pages.has_more === 'boolean') push('has_more', String(pages.has_more))
      }
      if (typeof counts.total === 'number') push('total', counts.total)
      if (typeof counts.returned === 'number') push('returned', counts.returned)
      if (counts.hasMore === true) push('has_more', 'true')
      const summary = counts.summary && typeof counts.summary === 'object' ? counts.summary : null
      if (summary) {
        for (const key of Object.keys(summary)) {
          const value = summary[key]
          if (value === null || value === undefined || typeof value === 'object') continue
          push(key, value)
        }
      }
      return out
    }

    // —— 1.1.0 本地度量：纯展示派生（只读计数器与元数据快照） ——
    function formatMetricsRate(value) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '—'
      const pct = Math.max(0, Math.min(100, value * 100))
      return `${Math.round(pct * 10) / 10}%`
    }

    /** 95% Wilson 区间 [lo, hi] 的展示；数据不合法（非 0..1、缺项）返回 '—'，由调用方决定是否省略。 */
    function formatMetricsInterval(interval) {
      if (!Array.isArray(interval) || interval.length !== 2) return '—'
      const [lo, hi] = interval
      if (typeof lo !== 'number' || typeof hi !== 'number' || !Number.isFinite(lo) || !Number.isFinite(hi)) return '—'
      if (lo < 0 || hi > 1 || lo > hi) return '—'
      return `${formatMetricsRate(lo)}–${formatMetricsRate(hi)}`
    }

    /** 版本分布 → `1.14.0 × 3 · 1.14.0 × 1`（只读元数据，不涉及会话正文）。 */
    function formatMetricsVersions(versions) {
      if (!Array.isArray(versions)) return ''
      return versions
        .filter((row) => row && typeof row.version === 'string' && row.version)
        .map((row) => `${row.version} × ${typeof row.sessions === 'number' && Number.isFinite(row.sessions) ? Math.max(0, Math.floor(row.sessions)) : 0}`)
        .join(' · ')
    }

    function metricsExportLink(metrics) {
      const safe = metrics && typeof metrics === 'object' && !Array.isArray(metrics) ? metrics : {}
      const stamp = typeof safe.generated_at === 'string'
        ? safe.generated_at.replace(/[^0-9A-Za-z-]/g, '').slice(0, 32)
        : ''
      const fileName = `jcodeindex-metrics-${stamp || 'export'}.json`
      const json = `${JSON.stringify(safe, null, 2)}\n`
      return { fileName, json, href: `data:application/json;charset=utf-8,${encodeURIComponent(json)}` }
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
.jci-section { display: flex; flex-direction: column; gap: 10px; border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 14px; }
.jci-section-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.jci-section-title { margin: 0; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.jci-status-card { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-interactive-bg-hover); }
.jci-status-line { display: flex; align-items: flex-start; gap: 8px; flex-wrap: wrap; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.jci-status-line strong { color: var(--dsw-alias-label-primary); font-weight: 500; }
.jci-status-dot { flex: none; display: inline-block; width: 7px; height: 7px; margin-top: 6px; border-radius: 999px; background: var(--dsw-alias-label-dimmed); }
.jci-status-dot-ok { background: var(--dsw-alias-state-success-primary); }
.jci-status-dot-err { background: var(--dsw-alias-state-error-primary); }
.jci-status-dot-run { background: var(--dsw-alias-state-business-primary); }
.jci-status-text { min-width: 0; overflow-wrap: anywhere; }
.jci-rows { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }
.jci-row { display: flex; align-items: flex-start; gap: 10px; padding: 9px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; }
.jci-row-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
.jci-row-title { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-size: 12.5px; font-weight: 500; color: var(--dsw-alias-label-primary); }
.jci-row-path { font-size: 11.5px; line-height: 1.55; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.jci-row-side { display: flex; flex: none; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.jci-check { flex: none; margin: 3px 0 0; accent-color: var(--dsw-alias-state-business-primary); }
.jci-output { margin: 4px 0 0; padding: 8px; max-height: 140px; overflow: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-settings-card-fill); color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11.5px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.jci-progress { width: 100%; height: 4px; border: 0; border-radius: 999px; accent-color: var(--dsw-alias-state-business-primary); }
.jci-inline { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 10px; }
.jci-mt { margin-top: 8px; }
.jci-index-page { box-sizing: border-box; width: 100%; max-width: 1180px; height: 100%; min-height: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; scrollbar-gutter: stable; margin: 0 auto; padding: 28px clamp(18px, 3vw, 40px) 48px; display: flex; flex-direction: column; gap: 18px; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 1.5; }
.jci-index-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.jci-index-brand { display: flex; align-items: flex-start; gap: 12px; min-width: 260px; }
.jci-index-logo { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 42px; height: 42px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 11px; background: var(--dsw-alias-settings-card-fill); color: var(--dsw-alias-label-primary); }
.jci-index-title { margin: 0; font-size: 22px; line-height: 1.3; font-weight: 600; letter-spacing: -0.01em; }
.jci-index-sub { margin: 4px 0 0; color: var(--dsw-alias-label-tertiary); font-size: 12.5px; max-width: 600px; }
.jci-index-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.jci-index-banner { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; padding: 11px 14px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-settings-card-fill); color: var(--dsw-alias-label-secondary); }
.jci-index-banner-warn { border-color: var(--dsw-alias-state-warn-primary); }
.jci-index-banner strong { color: var(--dsw-alias-label-primary); font-weight: 600; }
.jci-index-banner-path { color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.jci-index-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(132px, 1fr)); gap: 10px; }
.jci-index-stat { display: flex; flex-direction: column; gap: 3px; padding: 12px 14px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-settings-card-fill); }
.jci-index-stat-label { color: var(--dsw-alias-label-tertiary); font-size: 11.5px; }
.jci-index-stat-value { color: var(--dsw-alias-label-primary); font-size: 20px; line-height: 1.3; font-weight: 600; font-variant-numeric: tabular-nums; }
.jci-index-stat-usage { border-color: var(--dsw-alias-state-business-primary); }
.jci-index-stat-usage .jci-index-stat-value { color: var(--dsw-alias-state-business-primary); }
.jci-index-tabs { display: inline-flex; align-self: flex-start; gap: 4px; padding: 4px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 11px; background: var(--dsw-alias-interactive-bg-hover); }
.jci-index-tab { padding: 6px 14px; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12.5px; font-weight: 500; cursor: pointer; }
.jci-index-tab:hover { color: var(--dsw-alias-label-primary); }
.jci-index-tab-on { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-settings-card-fill); color: var(--dsw-alias-label-primary); font-weight: 600; }
.jci-usage { display: flex; flex-direction: column; gap: 14px; }
.jci-usage-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px 16px; flex-wrap: wrap; }
.jci-usage-title { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.4; }
.jci-usage-sub { margin: 3px 0 0; color: var(--dsw-alias-label-tertiary); font-size: 12px; }
.jci-usage-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(208px, 1fr)); gap: 10px; }
.jci-usage-kpi { display: flex; flex-direction: column; gap: 4px; padding: 14px 16px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-settings-card-fill); }
.jci-usage-kpi-main { border-top: 2px solid var(--dsw-alias-state-business-primary); }
.jci-usage-kpi-label { color: var(--dsw-alias-label-tertiary); font-size: 11.5px; }
.jci-usage-kpi-value { color: var(--dsw-alias-label-primary); font-size: 26px; line-height: 1.2; font-weight: 650; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.jci-usage-kpi-main .jci-usage-kpi-value { color: var(--dsw-alias-state-business-primary); }
.jci-usage-kpi-sub { color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.45; }
.jci-usage-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(330px, 1fr)); gap: 12px; align-items: start; }
.jci-usage-card { display: flex; flex-direction: column; gap: 10px; min-width: 0; padding: 14px 16px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-settings-card-fill); }
.jci-usage-card-title { margin: 0; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.jci-usage-card-sub { margin: 0; color: var(--dsw-alias-label-tertiary); font-size: 11.5px; }
.jci-usage-sharebar { display: flex; gap: 2px; height: 10px; border-radius: 999px; overflow: hidden; background: var(--dsw-alias-interactive-bg-hover); }
.jci-usage-sharebar-jcode { height: 100%; background: var(--dsw-alias-state-business-primary); }
.jci-usage-sharebar-native { height: 100%; background: var(--dsw-alias-label-tertiary); opacity: 0.42; }
.jci-usage-share-value { font-size: 24px; font-weight: 650; line-height: 1.25; letter-spacing: -0.02em; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }
.jci-usage-legend { display: flex; flex-wrap: wrap; gap: 5px 16px; margin: 0; padding: 0; list-style: none; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.jci-usage-swatch { display: inline-block; width: 8px; height: 8px; margin-right: 5px; border-radius: 2px; background: currentColor; }
.jci-usage-swatch-jcode { color: var(--dsw-alias-state-business-primary); }
.jci-usage-swatch-native { color: var(--dsw-alias-label-tertiary); }
.jci-usage-tools { display: flex; flex-direction: column; gap: 9px; }
.jci-usage-toolrow { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; align-items: center; font-size: 12px; }
.jci-usage-toolname { font-family: var(--dsw-font-family-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.jci-usage-toolmeta { color: var(--dsw-alias-label-secondary); font-size: 11.5px; text-align: right; font-variant-numeric: tabular-nums; }
.jci-usage-bar { grid-column: 1 / -1; height: 7px; border-radius: 999px; background: var(--dsw-alias-interactive-bg-hover); overflow: hidden; }
.jci-usage-bar > span { display: block; height: 100%; min-width: 2px; border-radius: 999px; background: var(--dsw-alias-state-business-primary); }
.jci-usage-modes { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; }
.jci-usage-mode { display: flex; flex-direction: column; gap: 2px; padding: 9px 11px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; }
.jci-usage-mode-name { font-size: 11.5px; color: var(--dsw-alias-label-tertiary); }
.jci-usage-mode-main { font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }
.jci-usage-mode-sub { font-size: 11.5px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.jci-usage-divider { height: 1px; margin: 2px 0; background: var(--dsw-alias-border-l1); }
.jci-usage-signal-row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; font-size: 12px; }
.jci-usage-signal-label { color: var(--dsw-alias-label-secondary); }
.jci-usage-signal-value { font-size: 18px; font-weight: 600; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }
.jci-usage-signal-sub { color: var(--dsw-alias-label-tertiary); font-size: 11.5px; }
.jci-index-filters { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.jci-index-filter { padding: 5px 11px; border: 1px solid transparent; border-radius: 999px; background: transparent; color: var(--dsw-alias-label-tertiary); font: inherit; font-size: 12px; cursor: pointer; }
.jci-index-filter:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.jci-index-filter-on { border-color: var(--dsw-alias-state-business-primary); background: var(--dsw-alias-interactive-bg-hover-accent); color: var(--dsw-alias-state-business-primary); font-weight: 600; }
.jci-index-list { display: flex; flex-direction: column; gap: 12px; }
.jci-index-project { display: flex; flex-direction: column; gap: 12px; padding: 15px 16px; border: 1px solid var(--dsw-alias-settings-card-stroke); border-radius: 12px; background: var(--dsw-alias-settings-card-fill); }
.jci-index-project-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.jci-index-project-id { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1 1 260px; }
.jci-index-project-name { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 0; font-size: 15px; font-weight: 600; line-height: 1.4; }
.jci-index-state { display: inline-flex; align-items: center; gap: 5px; padding: 1px 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px; font-size: 11px; font-weight: 500; line-height: 1.7; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.jci-index-state-ready { color: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
.jci-index-state-indexing { color: var(--dsw-alias-state-business-primary); border-color: var(--dsw-alias-state-business-primary); }
.jci-index-state-error { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
.jci-index-state-empty { color: var(--dsw-alias-state-warn-primary); border-color: var(--dsw-alias-state-warn-primary); }
.jci-index-state-stale, .jci-index-state-unavailable, .jci-index-state-unknown { color: var(--dsw-alias-state-warn-primary); border-color: var(--dsw-alias-state-warn-primary); }
.jci-index-dot { width: 6px; height: 6px; border-radius: 999px; background: currentColor; }
.jci-index-path { color: var(--dsw-alias-label-tertiary); font-size: 11.5px; overflow-wrap: anywhere; }
.jci-index-project-actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.jci-index-button-danger { color: var(--dsw-alias-state-error-primary); }
.jci-index-button-danger:hover:not(:disabled) { border-color: var(--dsw-alias-state-error-primary); }
.jci-index-metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(112px, 1fr)); gap: 8px 16px; margin: 0; padding: 11px 0 0; border-top: 1px solid var(--dsw-alias-border-l1); }
.jci-index-metric { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.jci-index-metric dt { color: var(--dsw-alias-label-tertiary); font-size: 11px; }
.jci-index-metric dd { margin: 0; color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 500; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.jci-index-job { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.jci-index-job-running { color: var(--dsw-alias-state-business-primary); }
.jci-index-job-error { color: var(--dsw-alias-state-error-primary); }
.jci-index-job-warn { color: var(--dsw-alias-state-warn-primary); }
.jci-index-job-detail { display: flex; flex-wrap: wrap; gap: 4px 12px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.jci-index-remark { display: flex; flex-direction: column; gap: 2px; margin-top: 4px; }
.jci-index-remark-title { color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 600; }
.jci-index-freshness { display: flex; flex-direction: column; gap: 3px; padding: 9px 11px; border: 1px solid var(--dsw-alias-state-warn-primary); border-radius: 8px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.55; overflow-wrap: anywhere; }
.jci-index-freshness strong { color: var(--dsw-alias-state-warn-primary); font-weight: 600; white-space: pre-line; }
.jci-index-log { margin-top: 3px; }
.jci-index-log .jci-output { max-height: 220px; }
.jci-index-note { margin: 0; color: var(--dsw-alias-label-tertiary); font-size: 11.5px; }
.jci-index-storage { display: flex; flex-direction: column; gap: 9px; padding-top: 11px; border-top: 1px solid var(--dsw-alias-border-l1); }
.jci-index-storage-title { margin: 0; font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.jci-index-storage-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(118px, 1fr)); gap: 8px 16px; margin: 0; }
.jci-index-storage-item { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.jci-index-storage-item dt { color: var(--dsw-alias-label-tertiary); font-size: 11px; }
.jci-index-storage-item dd { margin: 0; color: var(--dsw-alias-label-primary); font-size: 12.5px; font-weight: 500; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.jci-index-storage-wal { color: var(--dsw-alias-state-warn-primary); }
.jci-index-maint { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-interactive-bg-hover); }
.jci-index-maint-head { display: flex; align-items: center; justify-content: space-between; gap: 8px 12px; flex-wrap: wrap; }
.jci-index-maint-title { margin: 0; font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.jci-index-maint-state { font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.jci-index-maint-state-run { color: var(--dsw-alias-state-business-primary); }
.jci-index-maint-receipt { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; margin: 0; color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.55; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.jci-index-maint-receipt strong { color: var(--dsw-alias-label-primary); font-weight: 500; }
.jci-index-maint-tag { display: inline-flex; align-items: center; padding: 0 7px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px; line-height: 1.65; }
.jci-index-maint-tag-done { color: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
.jci-index-maint-tag-partial, .jci-index-maint-tag-failed { color: var(--dsw-alias-state-warn-primary); border-color: var(--dsw-alias-state-warn-primary); }
.jci-index-maint-message { margin: 0; color: var(--dsw-alias-label-tertiary); font-size: 11.5px; line-height: 1.55; overflow-wrap: anywhere; }
.jci-index-empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 42px 24px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 12px; text-align: center; color: var(--dsw-alias-label-secondary); }
.jci-index-empty h2 { margin: 6px 0 0; font-size: 16px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.jci-index-empty p { margin: 0; max-width: 480px; color: var(--dsw-alias-label-tertiary); font-size: 12.5px; }
.jci-index-veil { position: fixed; inset: 0; z-index: 40; display: flex; align-items: center; justify-content: center; padding: 20px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 24%, transparent); }
.jci-index-dialog { display: flex; flex-direction: column; gap: 14px; width: min(620px, 100%); max-height: min(70vh, 640px); overflow: auto; padding: 18px; border: 1px solid var(--dsw-alias-settings-card-stroke); border-radius: 12px; background: var(--dsw-alias-settings-card-fill); color: var(--dsw-alias-label-primary); box-shadow: 0 12px 40px color-mix(in srgb, var(--dsw-alias-label-primary) 18%, transparent); }
.jci-index-dialog-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.jci-index-dialog-title { margin: 0; font-size: 15px; font-weight: 600; }
.jci-index-dialog-desc { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12.5px; }
.jci-index-dialog-list { display: flex; flex-direction: column; gap: 7px; }
.jci-index-choice { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; text-align: left; }
.jci-index-choice:hover { background: var(--dsw-alias-interactive-bg-hover); }
.jci-index-choice-body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.jci-index-choice-title { font-size: 13px; font-weight: 500; color: var(--dsw-alias-label-primary); }
.jci-index-dialog-actions { display: flex; justify-content: flex-end; gap: 8px; }
.jci-index-audit-actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.jci-index-audit-reports { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; }
.jci-index-audit-report-list { display: flex; flex-direction: column; gap: 5px; margin: 0; padding: 0; list-style: none; }
.jci-index-audit-report { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 5px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; font-size: 12px; }
.jci-index-audit-report .jci-mono { flex: 1 1 220px; min-width: 0; overflow-wrap: anywhere; }
.jci-audit-report-dialog { width: min(900px, 100%); max-height: min(82vh, 760px); }
.jci-audit-report-content { margin: 0; padding: 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); font-family: var(--dsw-font-family-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); font-size: 12px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; overflow: auto; }
.jci-index-notice { margin: 0; padding: 9px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.jci-index-notice-success { color: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
.jci-index-notice-error { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
.jci-index-notice-warning { color: var(--dsw-alias-state-warn-primary); border-color: var(--dsw-alias-state-warn-primary); }
.jci-index-spin { display: inline-block; width: 12px; height: 12px; box-sizing: border-box; border: 2px solid currentColor; border-right-color: transparent; border-radius: 999px; opacity: .8; }
.jci-metrics { display: flex; flex-direction: column; gap: 10px; padding: 14px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; }
.jci-metrics-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.jci-metrics-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.jci-metrics-title { margin: 0; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.jci-metrics-badge { padding: 0 6px; border-radius: 999px; background: var(--dsw-alias-interactive-bg-hover-accent); color: var(--dsw-alias-state-business-primary); font-size: 11px; line-height: 1.7; }
.jci-metrics-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.jci-link-button { text-decoration: none; }
.jci-metrics-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 8px; }
.jci-metric { display: flex; flex-direction: column; gap: 2px; padding: 9px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; }
.jci-metric-label { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.jci-metric-value { font-size: 16px; font-weight: 600; line-height: 1.4; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }
.jci-metric-sub { font-size: 11px; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.jci-metrics-tools { margin: 0; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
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

    // —— 0.3.0 本地控制面客户端：同源 HTTP，不跨域、不监听端口 ——
    const CONTROL_PATH = '/api/jcodeindex/rpc'
    const CONTROL_HEADER = 'x-dsh-jcodeindex'

    function errorMessage(error) {
      return error && error.message ? error.message : String(error)
    }

    function callControl(payload) {
      if (typeof fetch !== 'function') return Promise.reject(new Error('fetch unavailable'))
      return fetch(CONTROL_PATH, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', [CONTROL_HEADER]: '1' },
        body: JSON.stringify(payload),
      }).then((response) => response.json().catch(() => null).then((data) => {
        if (!response.ok || !data || data.ok !== true) {
          const failure = new Error((data && data.error) || `HTTP ${response.status}`)
          failure.httpStatus = response.status
          if (data && typeof data.code === 'string') failure.code = data.code
          if (data && data.busy === true) failure.busy = true
          throw failure
        }
        return data
      }))
    }

    function isDownloadBusy(download) {
      return Boolean(download && ['downloading', 'verifying', 'extracting'].includes(download.phase))
    }

    function pathKey(value) {
      return String(value ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
    }

    function jobForPath(jobs, path, runningOnly) {
      if (!Array.isArray(jobs)) return null
      const key = pathKey(path)
      for (let i = jobs.length - 1; i >= 0; i -= 1) {
        const job = jobs[i]
        if (!job) continue
        if (runningOnly && job.state !== 'running') continue
        if (pathKey(job.root || job.path) === key) return job
      }
      return null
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
      const [remote, setRemote] = React.useState(null)
      const [remoteError, setRemoteError] = React.useState('')
      const [pendingAction, setPendingAction] = React.useState('')
      const [notice, setNotice] = React.useState(null)
      const [refreshing, setRefreshing] = React.useState(false)
      const aliveRef = React.useRef(true)
      const prevPhaseRef = React.useRef('idle')

      const fetchStatus = () => callControl({ action: 'status' }).then(
        (data) => {
          if (aliveRef.current) {
            setRemote(data)
            setRemoteError('')
          }
          return data
        },
        (error) => {
          if (aliveRef.current) setRemoteError(errorMessage(error))
          return null
        },
      )

      React.useEffect(() => {
        aliveRef.current = true
        fetchStatus()
        return () => {
          aliveRef.current = false
        }
      }, [])

      const controlBusy = Boolean(
        remote && (
          (remote.download && (
            isDownloadBusy(remote.download)
            || (remote.download.phase === 'done' && remote.runtime && remote.runtime.mode !== 'native')
          ))
          || (Array.isArray(remote.jobs) && remote.jobs.some((job) => job && job.state === 'running'))
        ),
      )

      React.useEffect(() => {
        if (!controlBusy) return undefined
        const timer = setInterval(() => { fetchStatus() }, 1200)
        return () => clearInterval(timer)
      }, [controlBusy])

      const downloadPhase = remote && remote.download ? remote.download.phase : 'idle'
      React.useEffect(() => {
        const previous = prevPhaseRef.current
        if (previous === downloadPhase) return
        prevPhaseRef.current = downloadPhase
        if (downloadPhase === 'done') {
          setNotice({ kind: 'success', key: 'download.done' })
          setTimeout(() => { fetchStatus() }, 700)
          setTimeout(() => { fetchStatus() }, 1600)
        } else if (downloadPhase === 'error') {
          const detail = remote && remote.download && remote.download.message ? remote.download.message : ''
          setNotice({ kind: 'error', key: 'download.error', vars: { message: detail } })
        } else if (downloadPhase === 'cancelled') {
          setNotice(null)
        }
      }, [downloadPhase])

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
            fetchStatus()
          },
          (error) => {
            pendingRef.current = null
            setSaving(false)
            const detail = error && error.message ? error.message : String(error)
            setMessage({ kind: 'error', key: 'error.saveFailed', vars: { message: detail } })
          },
        )
      }

      const runControl = (payload, onSuccess) => {
        if (pendingAction) return Promise.resolve(null)
        const key = `${payload.action}:${payload.path || ''}`
        setPendingAction(key)
        setNotice(null)
        return callControl(payload).then(
          (data) => {
            if (aliveRef.current && onSuccess) {
              const result = onSuccess(data)
              if (result && typeof result === 'object') setNotice({ kind: result.kind || 'success', text: result.text })
              else setNotice({ kind: 'success', text: result })
            }
            return data
          },
          (error) => {
            if (aliveRef.current) setNotice({ kind: 'error', text: t('workspace.error', { message: errorMessage(error) }) })
            return null
          },
        ).then((data) => {
          if (aliveRef.current) {
            setPendingAction('')
            fetchStatus()
          }
          return data
        })
      }

      const handleRefreshControl = () => {
        if (refreshing) return
        setRefreshing(true)
        fetchStatus().then(() => {
          if (aliveRef.current) setRefreshing(false)
        })
      }

      const handleToggleWorkspace = (row) => {
        const action = row.tracked ? 'removeWorkspace' : 'addWorkspace'
        return runControl({ action, path: row.path, title: row.title }, (data) => {
          if (action !== 'addWorkspace') return t('workspace.removed', { title: row.title })
          const vars = { title: row.title, name: data.name || row.name || row.title }
          if (data.indexError) return { kind: 'error', text: t('workspace.addedIndexFailed', { ...vars, error: data.indexError }) }
          if (data.indexStarted === true) return t('workspace.addedIndexStarted', vars)
          return t('workspace.added', vars)
        })
      }

      const handleReindex = (row) => runControl(
        { action: 'reindex', path: row.path },
        () => t('workspace.reindexStarted', { title: row.title }),
      )

      const handleDownload = () => runControl({ action: 'downloadNative' }, null)
      const handleCancelDownload = () => runControl({ action: 'cancelDownload' }, null)

      const rt = remote && remote.runtime ? remote.runtime : null
      const dl = remote && remote.download ? remote.download : null
      const managed = rt && rt.managed ? rt.managed : null
      const downloading = isDownloadBusy(dl)
      const workspaceRows = remote && Array.isArray(remote.workspaces) ? remote.workspaces : []
      const jobs = remote && Array.isArray(remote.jobs) ? remote.jobs : []
      const workspaceLocked = Boolean(pendingAction) || saving || rawDirty || externalChanged || !writable
      const canDownload = Boolean(managed && managed.supported && (!managed.installed || !rt.native || !rt.native.ok))
      const downloadLabel = pendingAction === 'downloadNative'
        ? t('common.working')
        : downloading ? t('runtime.downloading') : t('runtime.download')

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

      // —— 1.1.0 设置页统计面板：只读本机元数据快照，支持离线 JSON 导出 ——
      const metricsSnap = remote && remote.metrics && typeof remote.metrics === 'object' ? remote.metrics : null
      const metricsTotals = metricsSnap && metricsSnap.totals && typeof metricsSnap.totals === 'object' ? metricsSnap.totals : null
      const metricsLink = metricsTotals ? metricsExportLink(metricsSnap) : null
      const metricsEager = metricsTotals && metricsTotals.byMode && metricsTotals.byMode.eager ? metricsTotals.byMode.eager : { sessions: 0, jcodeCalls: 0 }
      const metricsOnDemand = metricsTotals && metricsTotals.byMode && metricsTotals.byMode['on-demand'] ? metricsTotals.byMode['on-demand'] : { sessions: 0, jcodeCalls: 0 }
      const metricsNative = metricsTotals && metricsTotals.native ? metricsTotals.native : { grep: 0, read: 0 }
      const metricsFollowup = metricsTotals && metricsTotals.nativeFollowup ? metricsTotals.nativeFollowup : { grep: 0, read: 0 }
      const metricsAudits = metricsSnap && metricsSnap.audits ? metricsSnap.audits : { reportsGenerated: 0, reportsOpened: 0, auditsCompleted: 0, auditsFailed: 0 }
      const metricsAdoptionIntervals = metricsTotals && metricsTotals.adoptionIntervals && typeof metricsTotals.adoptionIntervals === 'object' ? metricsTotals.adoptionIntervals : null
      const metricsVersions = formatMetricsVersions(metricsTotals && metricsTotals.versions)
      const metricsAdoptionCI = metricsAdoptionIntervals
        ? t('metrics.adoptionCI', { ci: `${formatMetricsInterval(metricsAdoptionIntervals.read)} · ${formatMetricsInterval(metricsAdoptionIntervals.edited)} · ${formatMetricsInterval(metricsAdoptionIntervals.verifyRun)}` })
        : null
      const metricTile = (key, label, value, sub) => h(
        'div',
        { className: 'jci-metric', key },
        h('span', { className: 'jci-metric-label' }, label),
        h('span', { className: 'jci-metric-value' }, value),
        sub ? h('span', { className: 'jci-metric-sub' }, sub) : null,
      )
      const metricsTools = metricsTotals && metricsTotals.jcodeByTool && typeof metricsTotals.jcodeByTool === 'object'
        ? Object.keys(metricsTotals.jcodeByTool).sort().map((name) => `${name}: ${metricsTotals.jcodeByTool[name]}`).join(' · ')
        : ''
      const metricsTime = metricsSnap && metricsSnap.generated_at ? formatIndexTime(Date.parse(metricsSnap.generated_at)) : '—'
      const metricsNode = h(
        'section',
        { className: 'jci-metrics', 'aria-labelledby': 'jci-metrics-heading' },
        h(
          'div',
          { className: 'jci-metrics-head' },
          h(
            'div',
            { className: 'jci-metrics-title-row' },
            h('h4', { className: 'jci-metrics-title', id: 'jci-metrics-heading' }, t('metrics.title')),
            h('span', { className: 'jci-metrics-badge' }, t('metrics.localBadge')),
          ),
          h(
            'div',
            { className: 'jci-metrics-actions' },
            h('button', { type: 'button', className: 'jci-button jci-button-small', disabled: refreshing || !remote || Boolean(pendingAction), onClick: handleRefreshControl }, refreshing ? t('runtime.checking') : t('metrics.refresh')),
            metricsLink
              ? h('a', { className: 'jci-button jci-button-small jci-link-button', href: metricsLink.href, download: metricsLink.fileName, title: metricsLink.fileName }, t('metrics.export'))
              : null,
          ),
        ),
        h('p', { className: 'jci-hint' }, t('metrics.desc')),
        !remote
          ? h('p', { className: 'jci-hint' }, t('metrics.loading'))
          : metricsTotals
            ? h(
                'div',
                null,
                metricsSnap.enabled === false ? h('p', { className: 'jci-banner jci-banner-warn', role: 'status' }, t('metrics.disabled')) : null,
                h(
                  'div',
                  { className: 'jci-metrics-grid' },
                  metricTile('sessions', t('metrics.sessions'), String(metricsTotals.sessions || 0), t('metrics.sessionsSub', { eager: metricsEager.sessions || 0, onDemand: metricsOnDemand.sessions || 0 })),
                  metricTile('jcode', t('metrics.jcodeCalls'), String(metricsTotals.jcodeCalls || 0), t('metrics.callsSub', { eager: metricsEager.jcodeCalls || 0, onDemand: metricsOnDemand.jcodeCalls || 0 })),
                  metricTile('native', t('metrics.native'), `${metricsNative.grep || 0} / ${metricsNative.read || 0}`, t('metrics.nativeSub')),
                  metricTile('hints', t('metrics.hints'), `${metricsTotals.hintsConverted || 0} / ${metricsTotals.hintsShown || 0}`, `${t('metrics.hintsSub')} · ${formatMetricsRate(metricsTotals.hintConversionRate)}`),
                  metricTile('adoption', t('metrics.adoption'), `${metricsTotals.adoptionAdopted || 0} / ${metricsTotals.adoptionEligible || 0}`, `${t('metrics.adoptionSub')} · ${formatMetricsRate(metricsTotals.adoptionRate)} · ${t('metrics.adoptionSignals', { read: metricsTotals.adoptionUsed || 0, edited: metricsTotals.adoptionEdited || 0, verify: metricsTotals.adoptionVerifyRun || 0 })}${metricsAdoptionCI ? ` · ${metricsAdoptionCI}` : ''}`),
                  metricTile('audits', t('metrics.audits'), `${metricsAudits.reportsGenerated || 0} / ${metricsAudits.reportsOpened || 0}`, t('metrics.auditsSub', { completed: metricsAudits.auditsCompleted || 0, failed: metricsAudits.auditsFailed || 0 })),
                  metricTile('bytes', t('metrics.jcodeBytes'), formatBytes(metricsTotals.jcodeBytes || 0), t('metrics.jcodeBytesSub')),
                  metricTile('summaryOnly', t('metrics.summaryOnly'), String(metricsTotals.summaryOnlyCalls || 0), t('metrics.summaryOnlySub', { grep: metricsFollowup.grep || 0, read: metricsFollowup.read || 0 })),
                  metricTile('summaryFunnel', t('metrics.summaryFunnel'), `${metricsTotals.summaryOnlyDrilldowns || 0} / ${metricsTotals.summaryOnlyFacadeCalls || 0}`, `${t('metrics.summaryFunnelSub', { calls: metricsTotals.summaryOnlyFacadeCalls || 0 })} · ${formatMetricsRate(metricsTotals.summaryDrilldownRate)}`),
                ),
                h('p', { className: 'jci-metrics-tools' }, `${t('metrics.byTool')}: ${metricsTools || t('metrics.byToolEmpty')}`),
                metricsVersions ? h('p', { className: 'jci-metrics-tools' }, t('metrics.versions', { versions: metricsVersions })) : null,
                h('p', { className: 'jci-hint' }, t('metrics.footnote', { sessions: metricsSnap.retention && metricsSnap.retention.max_sessions ? metricsSnap.retention.max_sessions : 200, time: metricsTime || '—' })),
              )
            : h('p', { className: 'jci-hint' }, t('metrics.unavailable')),
      )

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

        notice
          ? h(
              'p',
              { className: notice.kind === 'error' ? 'jci-error' : 'jci-success', role: notice.kind === 'error' ? 'alert' : 'status' },
              notice.key ? t(notice.key, notice.vars) : notice.text,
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
          h('legend', { className: 'jci-legend' }, t('toolProfile.legend')),
          h(
            'div',
            { className: 'jci-options', role: 'none' },
            h(ChoiceOption, {
              name: 'tool-profile',
              value: 'core',
              current: draft.toolProfile,
              disabled: locked,
              title: t('toolProfile.core.title'),
              badge: t('toolProfile.recommended'),
              description: t('toolProfile.core.desc'),
              descriptionId: 'jci-profile-core-desc',
              onPick: (value) => commitDraft({ ...draft, toolProfile: value, toolLoading: defaultToolLoading(value) }),
            }),
            h(ChoiceOption, {
              name: 'tool-profile',
              value: 'full',
              current: draft.toolProfile,
              disabled: locked,
              title: t('toolProfile.full.title'),
              description: t('toolProfile.full.desc'),
              descriptionId: 'jci-profile-full-desc',
              onPick: (value) => commitDraft({ ...draft, toolProfile: value, toolLoading: defaultToolLoading(value) }),
            }),
          ),
          errors.toolProfile ? h('p', { className: 'jci-error', role: 'alert' }, errorText(errors.toolProfile)) : null,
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
          'fieldset',
          { className: 'jci-fieldset' },
          h('legend', { className: 'jci-legend' }, t('m2.routing.legend')),
          h(
            'div',
            { className: 'jci-options', role: 'none' },
            ...[
              ['autoIndex', 'm2.autoIndex'],
              ['proactiveHints', 'm2.proactiveHints'],
              ['promptGuidance', 'm2.promptGuidance'],
              ['metricsEnabled', 'm2.metricsEnabled'],
            ].map(([field, prefix]) => h(
              'label',
              { key: field, className: `jci-option${draft[field] === false ? '' : ' jci-option-on'}${locked ? ' jci-option-disabled' : ''}` },
              h('input', {
                type: 'checkbox',
                className: 'jci-check',
                name: `jci-${field}`,
                checked: draft[field] !== false,
                disabled: locked,
                onChange: (event) => commitDraft({ ...draft, [field]: Boolean(event.target.checked) }),
              }),
              h('span', null, h('strong', null, t(`${prefix}.title`)), h('p', { className: 'jci-hint' }, t(`${prefix}.desc`))),
            )),
          ),
          h(
            'div',
            { className: 'jci-field' },
            h('label', { className: 'jci-label', htmlFor: 'jci-reports-dir' }, t('m2.reportsDir.title')),
            h('input', {
              id: 'jci-reports-dir',
              type: 'text',
              className: 'jci-input jci-mono',
              name: 'jci-reportsDir',
              value: draft.reportsDir,
              disabled: locked,
              placeholder: t('m2.reportsDir.placeholder'),
              'aria-describedby': 'jci-reports-dir-hint',
              spellCheck: false,
              autoComplete: 'off',
              onChange: (event) => commitDraft({ ...draft, reportsDir: event.target.value }),
            }),
            errors.reportsDir
              ? h('p', { className: 'jci-error', role: 'alert' }, errorText(errors.reportsDir))
              : h('p', { className: 'jci-hint', id: 'jci-reports-dir-hint' }, t('m2.reportsDir.desc')),
          ),
        ),

        h(
          'section',
          { className: 'jci-section', 'aria-labelledby': 'jci-runtime-heading' },
          h(
            'div',
            { className: 'jci-section-head' },
            h(
              'div',
              null,
              h('h4', { className: 'jci-section-title', id: 'jci-runtime-heading' }, t('runtime.legend')),
              h('p', { className: 'jci-hint jci-mt' }, t('runtime.desc')),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'jci-button jci-button-small',
                disabled: refreshing || !remote || Boolean(pendingAction),
                onClick: handleRefreshControl,
              },
              refreshing ? t('runtime.checking') : t('runtime.refresh'),
            ),
          ),
          h(
            'div',
            { className: 'jci-options', role: 'group', 'aria-label': t('runtime.legend') },
            h(ChoiceOption, {
              name: 'runtime-mode',
              value: 'auto',
              current: draft.runtimeMode,
              disabled: locked,
              title: t('runtime.mode.auto'),
              badge: t('runtime.recommended'),
              description: t('runtime.mode.auto.desc'),
              descriptionId: 'jci-runtime-auto-desc',
              onPick: (value) => commitDraft({ ...draft, runtimeMode: value }),
            }),
            h(ChoiceOption, {
              name: 'runtime-mode',
              value: 'java',
              current: draft.runtimeMode,
              disabled: locked,
              title: t('runtime.mode.java'),
              description: t('runtime.mode.java.desc'),
              descriptionId: 'jci-runtime-java-desc',
              onPick: (value) => commitDraft({ ...draft, runtimeMode: value }),
            }),
            h(ChoiceOption, {
              name: 'runtime-mode',
              value: 'native',
              current: draft.runtimeMode,
              disabled: locked,
              title: t('runtime.mode.native'),
              badge: t('runtime.nativeBadge'),
              description: t('runtime.mode.native.desc'),
              descriptionId: 'jci-runtime-native-desc',
              onPick: (value) => commitDraft({ ...draft, runtimeMode: value }),
            }),
          ),
          errors.runtimeMode ? h('p', { className: 'jci-error', role: 'alert' }, errorText(errors.runtimeMode)) : null,
          h('p', { className: 'jci-hint' }, t('runtime.jdkHint')),
          h(
            'div',
            { className: 'jci-status-card', role: 'status', 'aria-live': 'polite' },
            remoteError
              ? [
                  h('p', { className: 'jci-error', key: 'local' }, t('runtime.local')),
                  h('p', { className: 'jci-hint', key: 'detail' }, remoteError),
                ]
              : !rt
                ? h('p', { className: 'jci-hint', role: 'status' }, t('runtime.checking'))
                : [
                    h(
                      'p',
                      { className: 'jci-status-line', key: 'active' },
                      h('span', { className: `jci-status-dot ${rt.active ? 'jci-status-dot-ok' : 'jci-status-dot-err'}`, 'aria-hidden': 'true' }),
                      h(
                        'span',
                        { className: 'jci-status-text' },
                        h('strong', null, `${t('runtime.active')}: `),
                        rt.active
                          ? (rt.active.kind === 'java'
                              ? t('runtime.java.ok', { version: rt.active.version, path: rt.active.path })
                              : t('runtime.native.ok', { version: rt.active.version, path: rt.active.path }))
                          : `${t('runtime.unavailable')}${rt.error ? ` · ${rt.error}` : ''}`,
                      ),
                    ),
                    h(
                      'p',
                      { className: 'jci-status-line', key: 'java' },
                      h('span', { className: `jci-status-dot ${rt.java && rt.java.ok ? 'jci-status-dot-ok' : 'jci-status-dot-err'}`, 'aria-hidden': 'true' }),
                      h(
                        'span',
                        { className: 'jci-status-text' },
                        h('strong', null, 'Java 21+: '),
                        rt.java && rt.java.ok
                          ? t('runtime.java.ok', { version: rt.java.version, path: rt.java.path })
                          : `${t('runtime.java.missing')}${rt.java && rt.java.error ? ` · ${rt.java.error}` : ''}`,
                      ),
                    ),
                    h(
                      'p',
                      { className: 'jci-status-line', key: 'native' },
                      h('span', { className: `jci-status-dot ${rt.native && rt.native.ok ? 'jci-status-dot-ok' : 'jci-status-dot-err'}`, 'aria-hidden': 'true' }),
                      h(
                        'span',
                        { className: 'jci-status-text' },
                        h('strong', null, 'GraalVM: '),
                        rt.native && rt.native.ok
                          ? t('runtime.native.ok', { version: rt.native.version, path: rt.native.path })
                          : `${t('runtime.native.missing')}${rt.native && rt.native.error ? ` · ${rt.native.error}` : ''}`,
                      ),
                    ),
                    managed
                      ? h(
                          'p',
                          { className: 'jci-hint', key: 'managed' },
                          !managed.supported
                            ? t('runtime.managed.unsupported', { reason: managed.reason })
                            : managed.installed
                              ? t('runtime.managed.installed', { version: managed.version || remote.version, path: managed.path })
                              : t('runtime.managed.missing', { version: remote.version }),
                        )
                      : null,
                    downloading
                      ? h(
                          'div',
                          { className: 'jci-field', key: 'progress' },
                          h('progress', { className: 'jci-progress', max: 100, value: Number(dl.percent) || 0, 'aria-label': t('runtime.downloading') }),
                          h('p', { className: 'jci-hint' }, dl.message || t('runtime.downloading')),
                          dl.phase === 'downloading'
                            ? h(
                                'div',
                                { className: 'jci-inline' },
                                h(
                                  'button',
                                  { type: 'button', className: 'jci-button jci-button-small', disabled: Boolean(pendingAction), onClick: handleCancelDownload },
                                  t('runtime.cancel'),
                                ),
                              )
                            : null,
                        )
                      : null,
                    canDownload
                      ? h(
                          'div',
                          { className: 'jci-field', key: 'download' },
                          h(
                            'div',
                            { className: 'jci-inline' },
                            h(
                              'button',
                              { type: 'button', className: 'jci-button jci-button-primary', disabled: Boolean(pendingAction) || downloading, onClick: handleDownload },
                              downloadLabel,
                            ),
                          ),
                          h('p', { className: 'jci-hint' }, t('runtime.download.size')),
                        )
                      : null,
                    managed && managed.supported && managed.installed && !canDownload
                      ? h('p', { className: 'jci-success', key: 'installed' }, t('runtime.installed'))
                      : null,
                  ],
          ),
          draft.runtimeMode !== 'native'
            ? h(
                'div',
                { className: 'jci-field' },
                h('label', { className: 'jci-label', htmlFor: 'jci-runtime-java-path' }, t('runtime.javaPath.label')),
                h('input', {
                  id: 'jci-runtime-java-path',
                  type: 'text',
                  className: 'jci-input jci-mono',
                  value: draft.javaPath,
                  disabled: locked,
                  placeholder: t('runtime.javaPath.placeholder'),
                  'aria-describedby': 'jci-runtime-java-hint',
                  spellCheck: false,
                  autoComplete: 'off',
                  onChange: (event) => commitDraft({ ...draft, javaPath: event.target.value }),
                }),
                h('p', { className: 'jci-hint', id: 'jci-runtime-java-hint' }, t('runtime.javaPath.hint')),
              )
            : null,
          draft.runtimeMode !== 'java'
            ? h(
                'div',
                { className: 'jci-field' },
                h('label', { className: 'jci-label', htmlFor: 'jci-runtime-native-path' }, t('runtime.nativePath.label')),
                h('input', {
                  id: 'jci-runtime-native-path',
                  type: 'text',
                  className: 'jci-input jci-mono',
                  value: draft.nativePath,
                  disabled: locked,
                  placeholder: t('runtime.nativePath.placeholder'),
                  'aria-describedby': 'jci-runtime-native-hint',
                  spellCheck: false,
                  autoComplete: 'off',
                  onChange: (event) => commitDraft({ ...draft, nativePath: event.target.value }),
                }),
                h('p', { className: 'jci-hint', id: 'jci-runtime-native-hint' }, t('runtime.nativePath.hint')),
              )
            : null,
        ),

        metricsNode,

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

        h(
          'section',
          { className: 'jci-section', 'aria-labelledby': 'jci-workspace-heading' },
          h(
            'div',
            { className: 'jci-section-head' },
            h(
              'div',
              null,
              h('h4', { className: 'jci-section-title', id: 'jci-workspace-heading' }, t('workspace.heading')),
              h('p', { className: 'jci-hint jci-mt' }, t('workspace.subtitle')),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'jci-button jci-button-small',
                disabled: refreshing || !remote || Boolean(pendingAction),
                onClick: handleRefreshControl,
              },
              refreshing ? t('common.working') : t('workspace.refresh'),
            ),
          ),
          remoteError ? h('p', { className: 'jci-banner jci-banner-warn', role: 'alert' }, t('runtime.local')) : null,
          workspaceLocked && remote && !remoteError ? h('p', { className: 'jci-hint' }, t('workspace.saveDraftFirst')) : null,
          !remote
            ? h('p', { className: 'jci-hint', role: 'status' }, t('runtime.checking'))
            : workspaceRows.length === 0
              ? h('p', { className: 'jci-hint' }, t('workspace.empty'))
              : h(
                  'ul',
                  { className: 'jci-rows' },
                  workspaceRows.map((row) => {
                    const job = jobForPath(jobs, row.path)
                    const jobRunning = Boolean(job && job.state === 'running')
                    const togglingKey = row.tracked ? `removeWorkspace:${row.path}` : `addWorkspace:${row.path}`
                    const toggling = pendingAction === togglingKey
                    const reindexing = pendingAction === `reindex:${row.path}` || jobRunning
                    const toggleDisabled = workspaceLocked || Boolean(pendingAction) || jobRunning
                    return h(
                      'li',
                      { className: 'jci-row', key: row.id || row.path },
                      h('input', {
                        type: 'checkbox',
                        className: 'jci-check',
                        checked: Boolean(row.tracked),
                        disabled: toggleDisabled,
                        'aria-label': `${row.title || row.path} — ${t('workspace.tracked')}`,
                        onChange: () => { handleToggleWorkspace(row) },
                      }),
                      h(
                        'div',
                        { className: 'jci-row-main' },
                        h(
                          'div',
                          { className: 'jci-row-title' },
                          h('span', null, row.title || row.path),
                          h('span', { className: 'jci-badge' }, t(row.tracked ? 'workspace.tracked' : 'workspace.untracked')),
                          row.name ? h('span', { className: 'jci-hint' }, t('workspace.projectName', { name: row.name })) : null,
                          row.inRegistry === false ? h('span', { className: 'jci-badge' }, t('workspace.notInRegistry')) : null,
                          toggling ? h('span', { className: 'jci-hint' }, t(row.tracked ? 'workspace.removing' : 'workspace.adding')) : null,
                        ),
                        h('div', { className: 'jci-row-path jci-mono' }, row.path),
                        job
                          ? h(
                              'div',
                              { className: 'jci-mt' },
                              h(
                                'p',
                                { className: job.state === 'error' ? 'jci-error' : 'jci-hint', role: job.state === 'error' ? 'alert' : 'status' },
                                job.state === 'running'
                                  ? t('workspace.job.running')
                                  : job.state === 'success'
                                    ? t('workspace.job.success')
                                    : `${t('workspace.job.error')}${job.error ? `: ${job.error}` : ''}`,
                              ),
                              job.output
                                ? h(
                                    'details',
                                    null,
                                    h('summary', { className: 'jci-details-summary', style: { fontSize: '12px' } }, t('workspace.jobLog')),
                                    h('pre', { className: 'jci-output' }, job.output),
                                  )
                                : null,
                            )
                          : null,
                      ),
                      row.tracked
                        ? h(
                            'div',
                            { className: 'jci-row-side' },
                            h(
                              'button',
                              {
                                type: 'button',
                                className: 'jci-button jci-button-small',
                                disabled: workspaceLocked || Boolean(pendingAction) || jobRunning,
                                onClick: () => { handleReindex(row) },
                              },
                              reindexing ? t('workspace.reindexing') : t('workspace.reindex'),
                            ),
                          )
                        : null,
                    )
                  }),
                ),
          h('p', { className: 'jci-hint' }, t('workspace.hintMenu')),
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

    // —— 0.4.0 独立「代码索引」面板：只读概览派生与展示辅助 ——
    const INDEX_PANEL_ID = 'jcodeindex'
    function formatBytes(bytes) {
      const n = Number(bytes)
      if (!Number.isFinite(n) || n < 0) return '—'
      if (n < 1024) return `${Math.round(n)} B`
      const units = ['KB', 'MB', 'GB', 'TB']
      let value = n / 1024
      let unit = 0
      while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1 }
      return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[unit]}`
    }
    function formatElapsed(ms) {
      const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000))
      const s = total % 60
      const m = Math.floor(total / 60) % 60
      const hr = Math.floor(total / 3600)
      if (hr > 0) return `${hr}h ${String(m).padStart(2, '0')}m`
      if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`
      return `${s}s`
    }
    function formatIndexTime(ts) {
      const n = Number(ts)
      if (!Number.isFinite(n) || n <= 0) return ''
      const d = new Date(n)
      if (Number.isNaN(d.getTime())) return ''
      const pad = (v) => String(v).padStart(2, '0')
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
    }
    function formatDurationMs(ms) {
      const n = Number(ms)
      if (!Number.isFinite(n) || n < 0) return '—'
      if (n < 1000) return `${Math.round(n)} ms`
      return formatElapsed(n)
    }
    function summarizeProjects(projects) {
      const list = Array.isArray(projects) ? projects.filter(Boolean) : []
      const summary = { total: list.length, ready: 0, indexing: 0, stale: 0, unavailable: 0, unindexed: 0, error: 0, totalBytes: 0, totalWalBytes: 0, totalFreeBytes: 0, totalSymbols: 0, totalFiles: 0 }
      for (const project of list) {
        if (project.state === 'ready') summary.ready += 1
        else if (project.state === 'indexing') summary.indexing += 1
        else if (project.state === 'stale') summary.stale += 1
        else if (project.state === 'unavailable' || project.state === 'unknown') summary.unavailable += 1
        else if (project.state === 'error') summary.error += 1
        else summary.unindexed += 1
        const storage = project.storage || {}
        const stats = project.stats || {}
        summary.totalBytes += Number(storage.totalBytes) || 0
        summary.totalWalBytes += Number(storage.walBytes) || 0
        summary.totalFreeBytes += Number(storage.freeBytesEstimate) || 0
        // 只汇总已由实时控制面确认新鲜、且数据库可读的统计量。
        // 过期、未知、正在重建或读取失败的历史数字不能冒充当前总数。
        if (project.state === 'ready' && stats.available) {
          summary.totalSymbols += Number(stats.symbols) || 0
          summary.totalFiles += Number(stats.files) || 0
        }
      }
      return summary
    }
    // 代码索引页统计卡片用的本机使用快照：只读插件在 overview 中返回的 metrics 聚合值。
    // 字段缺失或非法时返回 null（界面显示占位符），不把「读不到」伪装成 0。
    function summarizeUsage(overview) {
      const metrics = overview && typeof overview === 'object' && overview.metrics && typeof overview.metrics === 'object' ? overview.metrics : null
      const totals = metrics && metrics.totals && typeof metrics.totals === 'object' ? metrics.totals : null
      const count = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null)
      return {
        disabled: !!metrics && metrics.enabled === false,
        calls: totals ? count(totals.jcodeCalls) : null,
        bytes: totals ? count(totals.jcodeBytes) : null,
      }
    }
    // —— 使用统计页：把本机 metrics.totals 转成纯展示模型；旧版/缺字段一律降级为 null，不伪造 0 ——
    function summarizeUsageDashboard(overview) {
      const metrics = overview && typeof overview === 'object' && overview.metrics && typeof overview.metrics === 'object' ? overview.metrics : null
      const totals = metrics && metrics.totals && typeof metrics.totals === 'object' ? metrics.totals : null
      const count = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null)
      const rate = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1 ? value : null)
      const nonNegative = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null)
      const ratio = (a, b) => (a != null && b != null && b > 0 ? a / b : null)
      const bucketMap = (value) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return null
        const out = {}
        for (const [key, row] of Object.entries(value)) {
          if (!row || typeof row !== 'object') continue
          const shown = count(row.shown)
          const converted = count(row.converted)
          if (shown == null || converted == null) continue
          out[key] = { shown, converted: Math.min(shown, converted) }
        }
        return out
      }
      const disabled = !!metrics && metrics.enabled === false
      const empty = {
        disabled, available: false, calls: null, bytes: null, bytesPerCall: null, sessions: null, avgCallsPerSession: null,
        summaryOnlyCalls: null, summaryOnlyRate: null,
        native: { grep: null, read: null }, nativeTotal: null, observedToolCalls: null, jcodeShare: null,
        nativeFollowup: { grep: null, read: null }, nativeFollowupTotal: null, nativeFollowupRate: null,
        hintsShown: null, hintsConverted: null, hintsUnconverted: null, hintConversionRate: null,
        hintsByType: null, byFacade: null, byTrigger: null, byReason: null,
        facadeCalls: null, facadeErrors: null, facadeNoEvidenceCalls: null,
        adoptionEligible: null, adoptionAdopted: null, adoptionRate: null,
        summaryOnlyFacadeCalls: null, summaryOnlyDrilldowns: null, summaryDrilldownRate: null,
        adoptionUsed: null, adoptionEdited: null, adoptionVerifyRun: null,
        hintConversionInterval: null, adoptionIntervals: null, versions: null,
        byMode: null, tools: [], audits: null, retention: null,
      }
      if (!totals) return empty
      const calls = count(totals.jcodeCalls)
      const bytes = count(totals.jcodeBytes)
      const sessions = count(totals.sessions)
      const nativeGrep = count(totals.native && totals.native.grep)
      const nativeRead = count(totals.native && totals.native.read)
      const followupGrep = count(totals.nativeFollowup && totals.nativeFollowup.grep)
      const followupRead = count(totals.nativeFollowup && totals.nativeFollowup.read)
      const nativeTotal = count(totals.nativeTotal) != null ? count(totals.nativeTotal)
        : (nativeGrep != null && nativeRead != null ? nativeGrep + nativeRead : null)
      const followupTotal = count(totals.nativeFollowupTotal) != null ? count(totals.nativeFollowupTotal)
        : (followupGrep != null && followupRead != null ? followupGrep + followupRead : null)
      const observedToolCalls = count(totals.observedToolCalls) != null ? count(totals.observedToolCalls)
        : (calls != null && nativeTotal != null ? calls + nativeTotal : null)
      const summaryOnlyCalls = count(totals.summaryOnlyCalls)
      const hintsShown = count(totals.hintsShown)
      const hintsConverted = count(totals.hintsConverted)
      const hintsUnconverted = count(totals.hintsUnconverted) != null ? count(totals.hintsUnconverted)
        : (hintsShown != null && hintsConverted != null ? Math.max(0, hintsShown - hintsConverted) : null)
      const hintsByType = bucketMap(totals.hintsByType)
      const byFacade = bucketMap(totals.byFacade)
      const byTrigger = bucketMap(totals.byTrigger)
      const byReason = bucketMap(totals.byReason)
      const facadeCalls = count(totals.facadeCalls)
      const facadeErrors = count(totals.facadeErrors)
      const facadeNoEvidenceCalls = count(totals.facadeNoEvidenceCalls)
      const adoptionEligible = count(totals.adoptionEligible)
      const adoptionAdopted = count(totals.adoptionAdopted)
      const summaryOnlyFacadeCalls = count(totals.summaryOnlyFacadeCalls)
      const summaryOnlyDrilldowns = count(totals.summaryOnlyDrilldowns)
      const adoptionUsed = count(totals.adoptionUsed)
      const adoptionEdited = count(totals.adoptionEdited)
      const adoptionVerifyRun = count(totals.adoptionVerifyRun)
      // 95% Wilson 区间由核心层计算；客户端只做 0..1、有序、成对的合法性校验。
      const intervalOf = (value) => (Array.isArray(value) && value.length === 2
        && value.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1) && value[0] <= value[1]
        ? [value[0], value[1]] : null)
      const hintConversionInterval = intervalOf(totals.hintConversionInterval)
      const rawAdoptionIntervals = totals.adoptionIntervals && typeof totals.adoptionIntervals === 'object' ? totals.adoptionIntervals : null
      const adoptionIntervals = rawAdoptionIntervals
        ? {
            read: intervalOf(rawAdoptionIntervals.read), edited: intervalOf(rawAdoptionIntervals.edited),
            verifyRun: intervalOf(rawAdoptionIntervals.verifyRun), used: intervalOf(rawAdoptionIntervals.used),
          }
        : null
      const versions = Array.isArray(totals.versions)
        ? totals.versions.filter((row) => row && typeof row.version === 'string' && row.version).map((row) => ({ version: row.version, sessions: count(row.sessions) || 0 }))
        : null
      const rawByTool = totals.jcodeByTool && typeof totals.jcodeByTool === 'object' ? totals.jcodeByTool : null
      const rawBytesByTool = totals.jcodeBytesByTool && typeof totals.jcodeBytesByTool === 'object' ? totals.jcodeBytesByTool : null
      const names = new Set()
      if (Array.isArray(totals.toolUsage)) for (const row of totals.toolUsage) if (row && typeof row.name === 'string' && row.name.trim()) names.add(row.name)
      if (rawByTool) for (const name of Object.keys(rawByTool)) names.add(name)
      const tools = [...names].map((name) => {
        const listed = Array.isArray(totals.toolUsage) ? totals.toolUsage.find((row) => row && row.name === name) : null
        const callCount = count(listed && listed.calls) != null ? count(listed.calls) : count(rawByTool && rawByTool[name])
        const byteCount = count(listed && listed.bytes) != null ? count(listed.bytes) : count(rawBytesByTool && rawBytesByTool[name])
        return {
          name,
          calls: callCount,
          bytes: byteCount == null ? (callCount != null ? 0 : null) : byteCount,
          share: ratio(callCount, calls),
          bytesPerCall: ratio(byteCount, callCount),
        }
      }).filter((row) => row.calls != null && row.calls > 0).sort((a, b) => b.calls - a.calls || (b.bytes || 0) - (a.bytes || 0) || a.name.localeCompare(b.name))
      const modeOf = (name, fallbackKey) => {
        const raw = totals.byMode && typeof totals.byMode === 'object' ? totals.byMode[name] : null
        return {
          sessions: count(raw && raw.sessions),
          calls: count(raw && raw[fallbackKey]),
        }
      }
      const byMode = totals.byMode && typeof totals.byMode === 'object'
        ? { eager: modeOf('eager', 'jcodeCalls'), onDemand: modeOf('on-demand', 'jcodeCalls') }
        : null
      const rawAudits = metrics.audits && typeof metrics.audits === 'object' ? metrics.audits : null
      const audits = rawAudits && ['reportsGenerated', 'reportsOpened', 'auditsCompleted', 'auditsFailed'].some((key) => count(rawAudits[key]) != null)
        ? {
            reportsGenerated: count(rawAudits.reportsGenerated), reportsOpened: count(rawAudits.reportsOpened),
            auditsCompleted: count(rawAudits.auditsCompleted), auditsFailed: count(rawAudits.auditsFailed),
          } : null
      return {
        disabled, available: true, calls, bytes, bytesPerCall: nonNegative(totals.jcodeBytesPerCall) != null ? nonNegative(totals.jcodeBytesPerCall) : ratio(bytes, calls),
        sessions, avgCallsPerSession: nonNegative(totals.avgCallsPerSession) != null ? nonNegative(totals.avgCallsPerSession) : ratio(calls, sessions),
        summaryOnlyCalls, summaryOnlyRate: rate(totals.summaryOnlyRate) != null ? rate(totals.summaryOnlyRate) : ratio(summaryOnlyCalls, calls),
        native: { grep: nativeGrep, read: nativeRead }, nativeTotal, observedToolCalls,
        jcodeShare: rate(totals.jcodeShare) != null ? rate(totals.jcodeShare) : ratio(calls, observedToolCalls),
        nativeFollowup: { grep: followupGrep, read: followupRead }, nativeFollowupTotal: followupTotal,
        nativeFollowupRate: rate(totals.nativeFollowupRate) != null ? rate(totals.nativeFollowupRate) : ratio(followupTotal, calls),
        hintsShown, hintsConverted, hintsUnconverted, hintConversionRate: rate(totals.hintConversionRate) != null ? rate(totals.hintConversionRate) : ratio(hintsConverted, hintsShown),
        hintsByType, byFacade, byTrigger, byReason, facadeCalls, facadeErrors, facadeNoEvidenceCalls,
        adoptionEligible, adoptionAdopted, adoptionRate: rate(totals.adoptionRate) != null ? rate(totals.adoptionRate) : ratio(adoptionAdopted, adoptionEligible),
        summaryOnlyFacadeCalls, summaryOnlyDrilldowns,
        summaryDrilldownRate: rate(totals.summaryDrilldownRate) != null ? rate(totals.summaryDrilldownRate) : ratio(summaryOnlyDrilldowns, summaryOnlyFacadeCalls),
        adoptionUsed, adoptionEdited, adoptionVerifyRun, hintConversionInterval, adoptionIntervals, versions,
        byMode, tools, audits,
        retention: {
          maxSessions: count(metrics.retention && metrics.retention.max_sessions),
          generatedAt: typeof metrics.generated_at === 'string' ? metrics.generated_at : '',
        },
      }
    }
    function filterOverviewProjects(projects, filter) {
      const list = Array.isArray(projects) ? projects.filter(Boolean) : []
      if (filter === 'ready') return list.filter((p) => p && p.state === 'ready')
      if (filter === 'indexing') return list.filter((p) => p && p.state === 'indexing')
      if (filter === 'stale') return list.filter((p) => p && p.state === 'stale')
      if (filter === 'unavailable') return list.filter((p) => p && (p.state === 'unavailable' || p.state === 'unknown'))
      if (filter === 'unindexed') return list.filter((p) => p && (p.state === 'unindexed' || p.state === 'empty'))
      if (filter === 'error') return list.filter((p) => p && p.state === 'error')
      return list
    }
    const JOB_PHASE_KEYS = Object.freeze({
      queued: 'panel.phase.queued', starting: 'panel.phase.starting', running: 'panel.phase.running',
      done: 'panel.phase.done', failed: 'panel.phase.failed',
      '扫描文件': 'panel.phase.scan', '比对哈希': 'panel.phase.hash', '解析文件': 'panel.phase.parse', '写入索引': 'panel.phase.write',
    })
    function phaseLabel(phase, t) {
      const raw = typeof phase === 'string' ? phase.trim() : ''
      if (!raw) return ''
      const key = JOB_PHASE_KEYS[raw]
      return key && typeof t === 'function' ? t(key) : raw
    }
    function formatJobProgress(job) {
      if (!job || job.backend !== 'core' || job.state !== 'running') return ''
      const current = Number(job.current)
      const total = Number(job.total)
      if (!Number.isFinite(current) || !Number.isFinite(total) || total <= 0 || current < 0) return ''
      // 只显示核心实际报告的条目计数，不推算、不伪造百分比。
      return `${Math.min(Math.floor(current), Math.floor(total))} / ${Math.floor(total)}`
    }
    function canScheduleIndex(overview) {
      if (!overview || !overview.runtimeReady) return false
      const service = overview.service
      if (!service || service.available === true) return true
      return service.legacyFallback === true
    }
    function jobDiagnostics(job) {
      const list = (value) => Array.isArray(value)
        ? value.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim())
        : []
      if (!job || typeof job !== 'object') return { warnings: [], errors: [], pending: [] }
      return { warnings: list(job.warnings), errors: list(job.errors), pending: list(job.astUsagePendingFiles) }
    }
    function freshnessNotice(project, t) {
      if (!project || typeof t !== 'function') return ''
      const freshness = project.freshness && typeof project.freshness === 'object' ? project.freshness : {}
      const detection = freshness.detection || ''
      const reason = typeof freshness.reason === 'string' ? freshness.reason.trim() : ''
      const astIncomplete = freshness.astUsageComplete === false
      const rawPending = Number(freshness.astUsagePendingFiles)
      const pendingCount = Number.isFinite(rawPending) && rawPending > 0 ? Math.floor(rawPending) : 0
      const pendingSample = Array.isArray(freshness.astUsagePendingSample)
        ? freshness.astUsagePendingSample.filter((item) => typeof item === 'string' && item.trim())
        : []
      const coreDetail = () => {
        const lines = []
        if (pendingSample.length > 0) lines.push(t('panel.fresh.pendingSample', { files: pendingSample.join('、') }))
        if (reason) lines.push(t('panel.fresh.detail', { reason }))
        return lines.length > 0 ? `\n${lines.join('\n')}` : ''
      }
      if (project.state === 'stale' && (detection === 'ast_usage_missing' || detection === 'ast_usage_version_mismatch')) {
        const version = freshness.astUsageVersion == null || freshness.astUsageVersion === '' ? t('panel.unknown') : String(freshness.astUsageVersion)
        const expected = freshness.astUsageExpectedVersion == null || freshness.astUsageExpectedVersion === '' ? '1' : String(freshness.astUsageExpectedVersion)
        return t('panel.fresh.astUsageMissing', { version, expected }) + coreDetail()
      }
      if (project.state === 'stale' && (detection === 'ast_usage_incomplete' || detection === 'ast_usage_pending_files')) {
        return (pendingCount > 0 ? t('panel.fresh.astUsageIncomplete', { count: pendingCount }) : t('panel.fresh.astUsageIncompleteFallback')) + coreDetail()
      }
      if (project.state === 'stale' && astIncomplete) return t('panel.fresh.astUsageEvidenceIncomplete') + coreDetail()
      if (project.state === 'stale' && detection === 'scope_changed') {
        return t('panel.fresh.scopeChanged') + (reason ? `\n${t('panel.fresh.detail', { reason })}` : '')
      }
      if (project.state === 'stale' && detection === 'worktree_changed') {
        const lines = []
        if (freshness.indexedWorktreeDirtyFiles != null) lines.push(t('panel.fresh.worktreeIndexed', { count: freshness.indexedWorktreeDirtyFiles }))
        if (freshness.currentWorktreeDirtyFiles != null) lines.push(t('panel.fresh.worktreeCurrent', { count: freshness.currentWorktreeDirtyFiles }))
        if (reason) lines.push(t('panel.fresh.detail', { reason }))
        return t('panel.fresh.worktreeChanged') + (lines.length > 0 ? `\n${lines.join('\n')}` : '')
      }
      if (project.state === 'stale' && detection === 'legacy') {
        return t('panel.fresh.legacy') + (reason ? `\n${t('panel.fresh.detail', { reason })}` : '')
      }
      if (project.state === 'unknown' && detection === 'config_error') {
        if (!reason) return t('panel.fresh.configErrorFallback')
        return `${t('panel.fresh.configError', { message: reason })}\n${t('panel.fresh.configErrorHint')}`
      }
      if (project.state === 'stale') return t('panel.staleNotice')
      if (project.state === 'unavailable') return t('panel.unavailableNotice')
      if (project.state === 'unknown') return t('panel.unknownNotice')
      return ''
    }
    function maintenanceStatusLabel(entry, t) {
      const status = entry && typeof entry.status === 'string' ? entry.status : ''
      if (status === 'done' || status === 'partial' || status === 'failed') return t(`panel.maintenance.status.${status}`)
      return status || t('panel.unknown')
    }
    function maintenanceTriggerLabel(trigger, t) {
      if (trigger === 'auto_reindex' || trigger === 'manual') return t(`panel.maintenance.trigger.${trigger}`)
      return t('panel.maintenance.trigger.other', { trigger: trigger || t('panel.unknown') })
    }
    function canCheckpointWal(project) {
      if (!project || project.state === 'indexing' || project.state === 'unavailable') return false
      const maintenance = project.maintenance
      return Boolean(maintenance && typeof maintenance === 'object' && maintenance.state === 'idle')
    }
    function autoMaintenanceNotice(receipt, t) {
      if (!receipt || typeof receipt !== 'object' || !receipt.status) return null
      if (receipt.status === 'done') return { kind: 'success', text: t('panel.maintenance.autoDone', { bytes: formatBytes(receipt.reclaimedBytes) }) }
      if (receipt.status === 'partial') return { kind: 'warning', text: t('panel.maintenance.autoPartial', { bytes: formatBytes(receipt.reclaimedBytes) }) }
      return { kind: 'error', text: t('panel.maintenance.autoFailed', { message: receipt.message || receipt.status }) }
    }
    function overviewPollInterval(overview, error) {
      // 索引运行期间及时刷新真实阶段；服务刚启动、不可用或请求失败时持续轻量重试。
      if (!overview || error) return 2000
      const projects = Array.isArray(overview.projects) ? overview.projects : []
      if (projects.some((p) => p && (p.state === 'indexing' || (p.maintenance && p.maintenance.state === 'checkpointing')))) return 1500
      if (Array.isArray(overview.audits) && overview.audits.some((job) => job && job.state === 'running')) return 1500
      const service = overview.service
      if (!service || service.available !== true || service.legacyFallback === true) return 2500
      return 0
    }

    function JCodeIndexPanelIcon({ size } = {}) {
      const px = Number.isFinite(Number(size)) && Number(size) > 0 ? Number(size) : 22
      return h(
        'svg',
        { width: px, height: px, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': 'true', style: { display: 'block', flex: 'none' } },
        h('path', { d: 'M13.8 5.8 H11.4 C9.5 5.8 8.6 6.9 8.6 8.8 V13.2 C8.6 15 7.6 16 6 16.6 C7.6 17.2 8.6 18.2 8.6 20 V27.2 C8.6 29.1 9.5 30.2 11.4 30.2 H13.8', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }),
        h('path', { d: 'M22.2 5.8 H24.6 C26.5 5.8 27.4 6.9 27.4 8.8 V13.2 C27.4 15 28.4 16 30 16.6 C28.4 17.2 27.4 18.2 27.4 20 V27.2 C27.4 29.1 26.5 30.2 24.6 30.2 H22.2', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }),
        h('circle', { cx: 18, cy: 16.4, r: 3.4, stroke: 'currentColor', strokeWidth: 2.4, opacity: 0.78 }),
        h('path', { d: 'M20.5 18.9 L23.3 21.7', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', opacity: 0.78 }),
      )
    }

    function JCodeIndexPanelPage(props) {
      const t = typeof props.t === 'function' ? props.t : bindTranslator(null)
      const [overview, setOverview] = React.useState(null)
      const [error, setError] = React.useState('')
      const [loading, setLoading] = React.useState(true)
      const [refreshing, setRefreshing] = React.useState(false)
      const [now, setNow] = React.useState(Date.now())
      const [busy, setBusy] = React.useState('')
      const [notice, setNotice] = React.useState(null)
      const [filter, setFilter] = React.useState('all')
      const [view, setView] = React.useState('projects')
      const [addOpen, setAddOpen] = React.useState(false)
      const [confirmRemove, setConfirmRemove] = React.useState(null)
      const [report, setReport] = React.useState(null)
      const [reportBusy, setReportBusy] = React.useState('')
      const aliveRef = React.useRef(true)
      const announcedMaintenanceRef = React.useRef('')
      const projects = overview && Array.isArray(overview.projects) ? overview.projects : []
      const summary = summarizeProjects(projects)
      const pollInterval = overviewPollInterval(overview, error)
      const canSchedule = canScheduleIndex(overview)
      const filterNames = ['all', 'ready', 'indexing', 'stale', 'unavailable', 'unindexed', 'error']
      const shown = filterOverviewProjects(projects, filter)
      const busyKey = busy ? busy.split(':').slice(1).join(':') : ''
      const audits = overview && Array.isArray(overview.audits) ? overview.audits : []
      const auditKinds = ['dead-code', 'half-wired', 'config', 'all']

      const load = (silent) => {
        if (!silent) setRefreshing(true)
        return callControl({ action: 'overview' }).then((data) => {
          if (!aliveRef.current) return data
          setOverview(data); setError(''); setLoading(false); setNow(Date.now())
          return data
        }, (failure) => {
          if (!aliveRef.current) return null
          setError(errorMessage(failure)); setLoading(false)
          return null
        }).finally(() => { if (aliveRef.current && !silent) setRefreshing(false) })
      }
      React.useEffect(() => {
        aliveRef.current = true
        load(true)
        return () => { aliveRef.current = false }
      }, [])
      React.useEffect(() => {
        if (!pollInterval) return undefined
        const timer = setInterval(() => { setNow(Date.now()); load(true) }, pollInterval)
        return () => clearInterval(timer)
      }, [pollInterval])
      // 核心在索引任务结束时才补上自动 WAL 收尾回执；完成后单独播报，尤其不能掩盖 partial/failed。
      React.useEffect(() => {
        if (!overview) return
        for (const project of projects) {
          const receipt = project && project.job && project.job.maintenance
          const automatic = autoMaintenanceNotice(receipt, t)
          if (!automatic) continue
          const stamp = [pathKey(project.root), receipt.finishedAt ?? '', receipt.status, receipt.reclaimedBytes, receipt.trigger].join('|')
          if (announcedMaintenanceRef.current === stamp) continue
          announcedMaintenanceRef.current = stamp
          setNotice(automatic)
          break
        }
      }, [overview])

      const reindex = (project) => {
        const key = pathKey(project.root)
        if (busy) return
        setBusy(`reindex:${key}`); setNotice(null)
        callControl({ action: 'reindex', path: project.root }).then((result) => {
          if (!aliveRef.current) return
          const job = result && Array.isArray(result.jobs) ? result.jobs[0] : null
          const automatic = autoMaintenanceNotice(job && job.maintenance, t)
          setNotice(automatic || { kind: 'success', text: t('panel.started', { name: project.name }) })
        }, (failure) => {
          if (aliveRef.current) setNotice({ kind: 'error', text: t('panel.error', { message: errorMessage(failure) }) })
        }).finally(() => { if (aliveRef.current) { setBusy(''); load(true) } })
      }
      const checkpointWal = (project) => {
        const key = pathKey(project.root)
        if (busy) return
        setBusy(`maintenance:${key}`); setNotice(null)
        callControl({ action: 'checkpointWal', path: project.root }).then((result) => {
          if (!aliveRef.current) return
          const receipt = result && result.receipt
          if (!receipt || typeof receipt !== 'object') {
            setNotice({ kind: 'error', text: t('panel.maintenance.cleanupFailed', { message: t('panel.unknown') }) })
            return
          }
          if (receipt.status === 'done') {
            setNotice({ kind: 'success', text: t('panel.maintenance.cleanupDone', { bytes: formatBytes(receipt.reclaimedBytes) }) })
          } else if (receipt.status === 'partial') {
            setNotice({ kind: 'warning', text: t('panel.maintenance.cleanupPartial', { bytes: formatBytes(receipt.reclaimedBytes) }) })
          } else {
            setNotice({ kind: 'error', text: t('panel.maintenance.cleanupFailed', { message: receipt.message || receipt.status || t('panel.unknown') }) })
          }
        }, (failure) => {
          if (!aliveRef.current) return
          const conflict = Boolean(failure && (failure.code === 'CONTROL_BUSY' || failure.busy === true || failure.httpStatus === 409))
          const message = conflict ? t('panel.maintenance.cleanupBusyError') : t('panel.maintenance.cleanupFailed', { message: errorMessage(failure) })
          setNotice({ kind: 'error', text: message })
        }).finally(() => { if (aliveRef.current) { setBusy(''); load(true) } })
      }
      const addWorkspace = (workspace) => {
        const path = workspace.path
        const title = workspace.title || path
        if (busy) return
        setBusy(`add:${pathKey(path)}`); setNotice(null)
        callControl({ action: 'addWorkspace', path, title }).then((result) => {
          if (!aliveRef.current) return
          const name = result.name || title
          if (result.indexError) setNotice({ kind: 'error', text: t('panel.addedIndexFailed', { name, error: result.indexError }) })
          else if (result.indexStarted) setNotice({ kind: 'success', text: t('panel.addedIndexStarted', { name }) })
          else setNotice({ kind: 'success', text: t('panel.added', { name }) })
          setAddOpen(false)
        }, (failure) => {
          if (aliveRef.current) setNotice({ kind: 'error', text: t('panel.error', { message: errorMessage(failure) }) })
        }).finally(() => { if (aliveRef.current) { setBusy(''); load(true) } })
      }
      const removeWorkspace = (project) => {
        const key = pathKey(project.root)
        if (busy) return
        setBusy(`remove:${key}`); setNotice(null)
        callControl({ action: 'removeWorkspace', path: project.root }).then(() => {
          if (!aliveRef.current) return
          setConfirmRemove(null); setNotice({ kind: 'success', text: t('panel.removed', { name: project.name }) })
        }, (failure) => {
          if (aliveRef.current) setNotice({ kind: 'error', text: t('panel.error', { message: errorMessage(failure) }) })
        }).finally(() => { if (aliveRef.current) { setBusy(''); load(true) } })
      }
      const runAudit = (project, kind) => {
        if (busy) return
        const key = pathKey(project.root)
        setBusy(`audit:${key}`); setNotice(null)
        callControl({ action: 'audit', path: project.root, kind }).then((result) => {
          if (!aliveRef.current) return
          setNotice({ kind: 'success', text: t('audit.runningHint') })
        }, (failure) => {
          if (aliveRef.current) setNotice({ kind: 'error', text: t('audit.failed', { message: errorMessage(failure) }) })
        }).finally(() => { if (aliveRef.current) { setBusy(''); load(true) } })
      }
      const openReport = (project, name) => {
        if (reportBusy) return
        setReportBusy(name); setNotice(null)
        callControl({ action: 'readReport', path: project.root, name }).then((data) => {
          if (!aliveRef.current) return
          setReport({ name: data.name || name, format: data.format || '', content: typeof data.content === 'string' ? data.content : '', projectName: project.name })
        }, (failure) => {
          if (aliveRef.current) setNotice({ kind: 'error', text: t('audit.openFailed', { message: errorMessage(failure) }) })
        }).finally(() => { if (aliveRef.current) setReportBusy('') })
      }
      const openSettings = () => { if (typeof props.openPlugins === 'function') props.openPlugins() }
      const button = (label, onClick, extra) => h('button', { type: 'button', className: `jci-button jci-button-small${extra ? ` ${extra}` : ''}`, onClick, disabled: Boolean(busy) || refreshing }, label)
      const header = h('div', { className: 'jci-index-header' },
        h('div', { className: 'jci-index-brand' },
          h('span', { className: 'jci-index-logo' }, h(JCodeIndexPanelIcon, { size: 26 })),
          h('div', null, h('h1', { className: 'jci-index-title' }, t('panel.title')), h('p', { className: 'jci-index-sub' }, t('panel.subtitle'))),
        ),
        h('div', { className: 'jci-index-toolbar' },
          h('button', { type: 'button', className: 'jci-button jci-button-small', disabled: refreshing || Boolean(busy), onClick: () => load(false) }, refreshing ? t('panel.loading') : t('panel.refresh')),
          h('button', { type: 'button', className: 'jci-button jci-button-small jci-button-primary', disabled: Boolean(busy), onClick: () => { setNotice(null); setAddOpen(true) } }, `+ ${t('panel.add')}`),
          h('button', { type: 'button', className: 'jci-button jci-button-small', disabled: busy.startsWith('layout:'), onClick: () => { setBusy('layout:'); try { openSettings() } finally { setBusy('') } } }, t('panel.openSettings')),
        ),
      )

      const styleSheet = h('style', null, CSS)
      if (loading && !overview) return h('div', { className: 'jci-index-page' }, styleSheet, header, h('div', { className: 'jci-index-banner' }, h('span', { className: 'jci-index-spin' }), t('panel.loading')))
      if (error && !overview) return h('div', { className: 'jci-index-page' }, styleSheet, header, h('p', { className: 'jci-index-notice jci-index-notice-error', role: 'alert' }, t('panel.loadFailed', { message: error })), button(t('panel.retry'), () => load(false)))

      let runtimeNode = null
      let serviceNode = null
      if (overview) {
        const active = overview.runtime && overview.runtime.active
        if (overview.runtimeReady && active) {
          const text = active.kind === 'java' ? t('panel.runtime.java', { version: active.version }) : t('panel.runtime.native')
          runtimeNode = h('div', { className: 'jci-index-banner' },
            h('span', { className: 'jci-status-dot jci-status-dot-ok' }),
            h('strong', null, text), h('span', { className: 'jci-index-banner-path jci-mono' }, t('panel.runtime.path', { path: active.path })),
          )
        } else {
          runtimeNode = h('div', { className: 'jci-index-banner jci-index-banner-warn' },
            h('span', { className: 'jci-status-dot jci-status-dot-err' }),
            h('strong', null, t('panel.runtime.missing')),
            h('span', null, t('panel.runtime.hint')),
            overview.error ? h('span', { className: 'jci-index-path' }, overview.error) : null,
            h('button', { type: 'button', className: 'jci-button jci-button-small', onClick: openSettings }, t('panel.openSettings')),
          )
        }
        if (isDownloadBusy(overview.download)) {
          runtimeNode = h(React.Fragment, null, runtimeNode, h('div', { className: 'jci-index-banner' }, t('panel.runtime.downloading', { message: overview.download.message || overview.download.phase || '', percent: overview.download.percent == null ? '—' : overview.download.percent })))
        }
        const service = overview.service
        if (service && service.available === false) {
          serviceNode = h('div', { className: 'jci-index-banner jci-index-banner-warn', role: 'status' },
            h('span', { className: 'jci-status-dot jci-status-dot-err' }),
            h('strong', null, t('panel.service.title')),
            service.error ? h('span', { className: 'jci-index-path' }, service.error) : null,
            h('span', null, t(service.legacyFallback ? 'panel.service.legacy' : 'panel.service.blocked')),
          )
        }
      }

      const usage = summarizeUsage(overview)
      const usageTitle = t(usage.disabled ? 'panel.stat.usageDisabledHint' : 'panel.stat.usageHint')
      const statsRow = overview ? h('div', { className: 'jci-index-stats' }, ...[
        ['panel.stat.projects', summary.total], ['panel.stat.ready', summary.ready], ['panel.stat.indexing', summary.indexing], ['panel.stat.stale', summary.stale], ['panel.stat.unavailable', summary.unavailable],
        ['panel.stat.symbols', summary.totalSymbols], ['panel.stat.files', summary.totalFiles], ['panel.stat.storage', formatBytes(summary.totalBytes)],
        ['panel.stat.usageCalls', usage.calls == null ? t('panel.unknown') : String(usage.calls)],
        ['panel.stat.usageBytes', usage.bytes == null ? t('panel.unknown') : formatBytes(usage.bytes)],
      ].map(([key, value]) => h('div', { key, className: `jci-index-stat${key.startsWith('panel.stat.usage') ? ' jci-index-stat-usage' : ''}`, title: key.startsWith('panel.stat.usage') ? usageTitle : undefined }, h('span', { className: 'jci-index-stat-label' }, t(key)), h('span', { className: 'jci-index-stat-value' }, value)))) : null

      // —— AI 使用统计页：四个结论 KPI 在上，索引对比 / 工具分布 / 提示与路由三张证据卡在下 ——
      const usageDashboard = summarizeUsageDashboard(overview)
      const usageExport = overview && overview.metrics ? metricsExportLink(overview.metrics) : null
      const unknown = t('panel.unknown')
      const dashCount = (value) => (value == null ? unknown : String(value))
      const dashRate = (value) => (value == null ? unknown : formatMetricsRate(value))
      const dashAvg = (value) => (value == null ? unknown : (Math.round(value * 10) / 10).toFixed(1))
      const perCallBytes = (value) => (value == null ? unknown : formatBytes(Math.round(value)))
      const tabsNode = overview ? h('div', { className: 'jci-index-tabs', role: 'tablist', 'aria-label': t('panel.title') },
        h('button', { type: 'button', role: 'tab', 'aria-selected': view === 'projects', className: `jci-index-tab${view === 'projects' ? ' jci-index-tab-on' : ''}`, onClick: () => setView('projects') }, t('panel.tab.projects')),
        h('button', { type: 'button', role: 'tab', 'aria-selected': view === 'usage', className: `jci-index-tab${view === 'usage' ? ' jci-index-tab-on' : ''}`, onClick: () => setView('usage') }, t('panel.tab.usage')),
      ) : null
      let usageNode = null
      if (overview) {
        const ud = usageDashboard
        const kpi = (key, value, sub, main) => h('div', { key, className: `jci-usage-kpi${main ? ' jci-usage-kpi-main' : ''}` },
          h('span', { className: 'jci-usage-kpi-label' }, t(key)),
          h('span', { className: 'jci-usage-kpi-value' }, value),
          h('span', { className: 'jci-usage-kpi-sub' }, sub))
        const kpis = h('div', { className: 'jci-usage-kpis' },
          kpi('usage.kpi.calls', dashCount(ud.calls), t('usage.kpi.callsSub', { sessions: dashCount(ud.sessions), avg: dashAvg(ud.avgCallsPerSession) }), true),
          kpi('usage.kpi.bytes', ud.bytes == null ? unknown : formatBytes(ud.bytes), t('usage.kpi.bytesSub', { perCall: perCallBytes(ud.bytesPerCall) }), false),
          kpi('usage.kpi.summaryOnly', dashRate(ud.summaryOnlyRate), t('usage.kpi.summaryOnlySub', { calls: dashCount(ud.summaryOnlyCalls) }), false),
          kpi('usage.kpi.adoption', dashRate(ud.adoptionRate), t('usage.kpi.adoptionSub', { adopted: dashCount(ud.adoptionAdopted), eligible: dashCount(ud.adoptionEligible) }), false))
        const sharePct = ud.jcodeShare == null ? 0 : Math.max(0, Math.min(100, ud.jcodeShare * 100))
        const shareCard = h('section', { className: 'jci-usage-card' },
          h('div', null, h('h3', { className: 'jci-usage-card-title' }, t('usage.share.title')), h('p', { className: 'jci-usage-card-sub' }, t('usage.share.subtitle'))),
          h('span', { className: 'jci-usage-share-value' }, dashRate(ud.jcodeShare)),
          h('span', { className: 'jci-usage-card-sub' }, t('usage.share.jcodeShare')),
          h('div', { className: 'jci-usage-sharebar', role: 'img', 'aria-label': `${t('usage.share.jcodeShare')} ${dashRate(ud.jcodeShare)}` },
            h('span', { className: 'jci-usage-sharebar-jcode', style: { width: `${sharePct}%` } }),
            h('span', { className: 'jci-usage-sharebar-native', style: { width: `${100 - sharePct}%` } })),
          h('ul', { className: 'jci-usage-legend' },
            h('li', null, h('span', { className: 'jci-usage-swatch jci-usage-swatch-jcode' }), `${t('usage.share.jcode')} ${dashCount(ud.calls)}`),
            h('li', null, h('span', { className: 'jci-usage-swatch jci-usage-swatch-native' }), `${t('usage.share.native')} ${dashCount(ud.nativeTotal)}（${t('usage.share.grep', { n: dashCount(ud.native.grep) })} · ${t('usage.share.read', { n: dashCount(ud.native.read) })}）`)),
          h('p', { className: 'jci-usage-card-sub' }, t('usage.share.followup', { grep: dashCount(ud.nativeFollowup.grep), read: dashCount(ud.nativeFollowup.read) })),
          h('p', { className: 'jci-index-note' }, t('usage.share.footnote')))
        const topTools = ud.tools.slice(0, 10)
        const maxCalls = topTools.reduce((max, row) => Math.max(max, row.calls || 0), 1)
        const toolsCard = h('section', { className: 'jci-usage-card' },
          h('div', null, h('h3', { className: 'jci-usage-card-title' }, t('usage.tools.title')), h('p', { className: 'jci-usage-card-sub' }, `${t('usage.tools.name')} · ${dashCount(ud.tools.length)}`)),
          topTools.length === 0 ? h('p', { className: 'jci-index-note' }, t('usage.tools.empty')) : h('div', { className: 'jci-usage-tools' }, ...topTools.map((row) => h('div', { key: row.name, className: 'jci-usage-toolrow' },
            h('span', { className: 'jci-usage-toolname' }, row.name),
            h('span', { className: 'jci-usage-toolmeta' }, `${t('usage.tools.calls', { n: row.calls })} · ${t('usage.tools.avgBytes', { n: perCallBytes(row.bytesPerCall) })} · ${t('usage.tools.bytes', { n: row.bytes == null ? unknown : formatBytes(row.bytes) })}`),
            h('div', { className: 'jci-usage-bar', title: dashRate(row.share) }, h('span', { style: { width: `${Math.max(2, Math.round((row.calls / maxCalls) * 100))}%` } })),
          ))),
          ud.tools.length > topTools.length ? h('p', { className: 'jci-index-note' }, t('usage.tools.more', { n: ud.tools.length - topTools.length })) : null)
        const modeBox = (key, value) => h('div', { key, className: 'jci-usage-mode' },
          h('span', { className: 'jci-usage-mode-name' }, t(key)),
          h('span', { className: 'jci-usage-mode-main' }, t('usage.signals.calls', { n: dashCount(value && value.calls) })),
          h('span', { className: 'jci-usage-mode-sub' }, t('usage.signals.sessions', { n: dashCount(value && value.sessions) })))
        const hintTypeRows = ud.hintsByType ? Object.entries(ud.hintsByType)
          .sort((a, b) => b[1].shown - a[1].shown || a[0].localeCompare(b[0])).slice(0, 8) : []
        const hintTypes = ud.hintsByType == null ? null
          : hintTypeRows.length === 0 ? h('p', { className: 'jci-usage-card-sub' }, t('usage.signals.noHintTypes'))
            : h('div', { className: 'jci-usage-hinttypes' },
              h('p', { className: 'jci-usage-card-sub' }, t('usage.signals.hintTypes')),
              ...hintTypeRows.map(([key, row]) => h('p', { key, className: 'jci-usage-card-sub' }, t('usage.signals.hintType', { key, converted: dashCount(row.converted), shown: dashCount(row.shown) }))))
        const dashIntervalText = (iv) => (iv == null ? unknown : formatMetricsInterval(iv))
        const dashRatio = (a, b) => (a == null || b == null || b <= 0 ? null : a / b)
        const adoptionSubs = [
          h('p', { key: 'funnel', className: 'jci-usage-card-sub' }, t('usage.signals.summaryFunnel', { calls: dashCount(ud.summaryOnlyFacadeCalls), drilldowns: dashCount(ud.summaryOnlyDrilldowns), rate: dashRate(ud.summaryDrilldownRate) })),
          h('p', { key: 'adoption-signals', className: 'jci-usage-card-sub' }, t('usage.signals.adoptionSignals', {
            adopted: dashCount(ud.adoptionUsed), edited: dashCount(ud.adoptionEdited), verified: dashCount(ud.adoptionVerifyRun), eligible: dashCount(ud.adoptionEligible),
            readRate: dashRate(dashRatio(ud.adoptionUsed, ud.adoptionEligible)),
            editRate: dashRate(dashRatio(ud.adoptionEdited, ud.adoptionEligible)),
            verifyRate: dashRate(dashRatio(ud.adoptionVerifyRun, ud.adoptionEligible)),
          })),
          ud.adoptionIntervals
            ? h('p', { key: 'adoption-ci', className: 'jci-usage-card-sub' }, t('usage.signals.adoptionCI', {
                readCI: dashIntervalText(ud.adoptionIntervals.read), editCI: dashIntervalText(ud.adoptionIntervals.edited), verifyCI: dashIntervalText(ud.adoptionIntervals.verifyRun),
              }))
            : null,
          ud.hintConversionInterval
            ? h('p', { key: 'hint-ci', className: 'jci-usage-card-sub' }, t('usage.signals.hintCI', { ci: formatMetricsInterval(ud.hintConversionInterval) }))
            : null,
          ud.versions && ud.versions.length > 0
            ? h('p', { key: 'versions', className: 'jci-usage-card-sub' }, t('usage.signals.versions', { versions: formatMetricsVersions(ud.versions) }))
            : null,
        ].filter(Boolean)
        const signalsCard = h('section', { className: 'jci-usage-card' },
          h('h3', { className: 'jci-usage-card-title' }, t('usage.signals.title')),
          h('div', { className: 'jci-usage-signal-row' }, h('span', { className: 'jci-usage-signal-label' }, t('usage.signals.hints')), h('span', { className: 'jci-usage-signal-value' }, dashRate(ud.hintConversionRate))),
          h('p', { className: 'jci-usage-card-sub' }, t('usage.signals.hintsSub', { converted: dashCount(ud.hintsConverted), shown: dashCount(ud.hintsShown) })),
          h('p', { className: 'jci-usage-card-sub' }, t('usage.signals.diagnostics', { calls: dashCount(ud.facadeCalls), errors: dashCount(ud.facadeErrors), noEvidence: dashCount(ud.facadeNoEvidenceCalls) })),
          ...adoptionSubs,
          hintTypes,
          h('p', { className: 'jci-index-note' }, t('usage.signals.semantics')),
          h('div', { className: 'jci-usage-divider' }),
          h('p', { className: 'jci-usage-card-sub' }, ud.audits ? t('usage.signals.audits', { generated: dashCount(ud.audits.reportsGenerated), opened: dashCount(ud.audits.reportsOpened) }) : t('usage.signals.noAudits')),
          h('div', { className: 'jci-usage-divider' }),
          h('p', { className: 'jci-usage-card-sub' }, t('usage.signals.mode')),
          h('div', { className: 'jci-usage-modes' }, ud.byMode ? [modeBox('usage.signals.eager', ud.byMode.eager), modeBox('usage.signals.onDemand', ud.byMode.onDemand)] : h('span', { className: 'jci-usage-signal-sub' }, unknown)))
        usageNode = h('section', { className: 'jci-usage', 'aria-label': t('usage.title') },
          ud.disabled ? h('div', { className: 'jci-index-banner jci-index-banner-warn', role: 'status' }, t('usage.disabled')) : null,
          h('div', { className: 'jci-usage-head' },
            h('div', null, h('h2', { className: 'jci-usage-title' }, t('usage.title')), h('p', { className: 'jci-usage-sub' }, t('usage.subtitle'))),
            usageExport ? h('a', { className: 'jci-button jci-button-small jci-link-button', href: usageExport.href, download: usageExport.fileName, title: usageExport.fileName }, t('usage.export')) : null),
          !ud.available
            ? h('p', { className: 'jci-index-note' }, t('usage.unavailable'))
            : h(React.Fragment, null, kpis, h('div', { className: 'jci-usage-grid' }, shareCard, toolsCard, signalsCard),
                h('p', { className: 'jci-index-note' }, t('usage.note.retention', { sessions: dashCount(ud.retention && ud.retention.maxSessions), time: ud.retention && ud.retention.generatedAt ? (formatIndexTime(Date.parse(ud.retention.generatedAt)) || ud.retention.generatedAt) : unknown }))))
      }

      const filterRow = projects.length > 0 ? h('div', { className: 'jci-index-filters', role: 'tablist', 'aria-label': t('panel.title') }, ...filterNames.map((name) => {
        const count = name === 'all' ? summary.total : summary[name]
        return h('button', { key: name, type: 'button', role: 'tab', 'aria-selected': filter === name, className: `jci-index-filter${filter === name ? ' jci-index-filter-on' : ''}`, onClick: () => setFilter(name) }, t(`panel.filter.${name}`, { n: count }))
      })) : null

      const cards = shown.map((project) => {
        const key = pathKey(project.root)
        const running = project.state === 'indexing'
        const job = project.job
        const stats = project.stats || { available: false }
        const storage = project.storage || {}
        const thisBusy = busyKey === key
        const viewFreshness = project.freshness && typeof project.freshness === 'object' ? project.freshness : {}
        const configError = project.state === 'unknown' && viewFreshness.detection === 'config_error'
        const astEvidenceStale = project.state === 'stale' && (viewFreshness.astUsageComplete === false || ['ast_usage_missing', 'ast_usage_incomplete', 'ast_usage_version_mismatch', 'ast_usage_pending_files'].includes(viewFreshness.detection))
        const stateKey = configError ? 'panel.state.configError' : astEvidenceStale ? 'panel.state.staleAst' : `panel.state.${project.state || 'unindexed'}`
        const actionLabel = running ? t('panel.reindexing') : project.state === 'unindexed' || project.state === 'empty' ? t('panel.start') : project.state === 'error' ? t('panel.retry') : t('panel.rebuild')
        const actionTitle = !overview.runtimeReady ? t('panel.rebuildDisabled') : !canSchedule ? t('panel.serviceDisabled') : undefined
        const metric = (label, value) => h('div', { className: 'jci-index-metric' }, h('dt', null, label), h('dd', null, value))
        const indexedText = formatIndexTime(stats.lastIndexedAt) || t('panel.neverIndexed')
        let jobNode = null
        if (running) {
          const started = job && job.startedAt ? job.startedAt : now
          const phase = phaseLabel(job && job.phase, t)
          const progress = formatJobProgress(job)
          const detail = [
            phase ? t('panel.stage', { phase }) : '',
            progress ? t('panel.progress', { progress }) : '',
            job && job.message ? job.message : '',
          ].filter(Boolean)
          jobNode = h('div', { className: 'jci-index-job jci-index-job-running', role: 'status' },
            h('span', null, t('panel.running', { time: formatElapsed(Math.max(0, now - started)) })),
            detail.length > 0 ? h('span', { className: 'jci-index-job-detail' }, ...detail.map((text, index) => h('span', { key: index }, text))) : null,
          )
        } else if (job && job.state === 'error') {
          jobNode = h('div', { className: 'jci-index-job jci-index-job-error', role: 'alert' }, h('span', null, t('panel.failed', { message: job.error || '—' })))
        } else if (job && job.state === 'success' && job.startedAt && job.finishedAt) {
          const remarks = jobDiagnostics(job)
          const elapsed = formatElapsed(job.finishedAt - job.startedAt)
          const hasRemarks = remarks.warnings.length > 0 || remarks.errors.length > 0 || remarks.pending.length > 0
          const summary = remarks.pending.length > 0
            ? t('panel.finishedPending', { time: elapsed, count: remarks.pending.length })
            : hasRemarks
              ? t('panel.finishedWithWarnings', { time: elapsed, count: remarks.warnings.length + remarks.errors.length })
              : t('panel.finished', { time: elapsed })
          jobNode = h('div', { className: `jci-index-job${hasRemarks ? ' jci-index-job-warn' : ''}`, role: 'status' }, h('span', null, summary))
        }
        if (!jobNode && project.state === 'error' && stats.reason) jobNode = h('div', { className: 'jci-index-job jci-index-job-error', role: 'alert' }, h('span', null, t('panel.statsUnavailable', { reason: stats.reason })))
        let freshnessNode = null
        const freshnessText = freshnessNotice(project, t)
        if (freshnessText) {
          freshnessNode = h('div', { className: `jci-index-freshness jci-index-freshness-${project.state}`, role: project.state === 'stale' ? 'status' : 'alert' },
            h('strong', null, freshnessText),
          )
        }
        const commitLineText = typeof viewFreshness.commitLine === 'string' ? viewFreshness.commitLine.trim() : ''
        const commitNode = commitLineText
          ? h('div', { className: 'jci-index-note jci-index-commit', style: { overflowWrap: 'anywhere' } }, h('span', { className: 'jci-mono' }, t('panel.commitLine', { line: commitLineText })))
          : null
        if (jobNode && job) {
          const remarks = jobDiagnostics(job)
          const remarkBlocks = [
            ['panel.job.warnings', remarks.warnings],
            ['panel.job.errors', remarks.errors],
            ['panel.job.pending', remarks.pending],
          ].filter(([, items]) => items.length > 0)
          jobNode = h(React.Fragment, null, jobNode,
            remarkBlocks.length > 0 ? h('details', { className: 'jci-index-log' }, h('summary', { className: 'jci-details-summary', style: { fontSize: '12px' } }, t('panel.jobDetails')),
              ...remarkBlocks.map(([key, items]) => h('div', { key, className: 'jci-index-remark' }, h('span', { className: 'jci-index-remark-title' }, t(key, { count: items.length })), h('pre', { className: 'jci-output' }, items.join('\n')))),
            ) : null,
            job.output ? h('details', { className: 'jci-index-log' }, h('summary', { className: 'jci-details-summary', style: { fontSize: '12px' } }, t('panel.log')), h('pre', { className: 'jci-output' }, job.output)) : null,
          )
        }
        const projectAudits = audits.filter((item) => item && pathKey(item.root || '') === key)
        const reportList = Array.isArray(project.reports) ? project.reports : []
        const auditDisabled = Boolean(busy) || Boolean(confirmRemove) || running || !canSchedule || !overview.runtimeReady
        const auditNode = h('div', { className: 'jci-index-maint jci-index-audit' },
          h('div', { className: 'jci-index-maint-head' },
            h('h3', { className: 'jci-index-maint-title' }, t('audit.title')),
            h('div', { className: 'jci-index-audit-actions' }, ...auditKinds.map((kind) => {
              const label = t(`audit.kind.${kind}`)
              return h('button', {
                key: kind, type: 'button', className: 'jci-button jci-button-small', disabled: auditDisabled,
                title: auditDisabled && !busy ? t('audit.unavailable') : label,
                onClick: () => runAudit(project, kind),
              }, label)
            })),
          ),
          h('p', { className: 'jci-index-note' }, t('audit.desc')),
          ...projectAudits.map((item) => {
            const kindLabel = t(`audit.kind.${item.kind}`)
            if (item.state === 'running') {
              const elapsed = formatElapsed(Math.max(0, now - (item.startedAt || now)))
              return h('div', { key: item.id, className: 'jci-index-job jci-index-job-running', role: 'status' },
                h('span', null, t('audit.running', { kind: kindLabel, time: elapsed })),
                item.stage ? h('span', { className: 'jci-index-job-detail' }, item.stage) : null,
              )
            }
            if (item.state === 'error') {
              return h('div', { key: item.id, className: 'jci-index-job jci-index-job-error', role: 'alert' },
                h('span', null, t('audit.failed', { message: item.error || '—' })),
                item.needsIndex || item.hint ? h('span', { className: 'jci-index-job-detail' }, item.needsIndex ? t('audit.needsIndex') : item.hint) : null,
              )
            }
            return h('div', { key: item.id, className: `jci-index-job${item.stale ? ' jci-index-job-warn' : ''}`, role: 'status' },
              h('span', null, t(item.stale ? 'audit.successStale' : 'audit.success', { kind: kindLabel, count: item.findingsTotal ?? 0, n: Array.isArray(item.reports) ? item.reports.length : 0 })),
              item.stale ? h('span', { className: 'jci-index-job-detail' }, t('audit.staleHint')) : null,
            )
          }),
          h('div', { className: 'jci-index-audit-reports' },
            h('span', { className: 'jci-index-maint-title' }, `${t('audit.reports')}（${reportList.length}）`),
            reportList.length === 0
              ? h('p', { className: 'jci-index-note' }, t('audit.noReports'))
              : h('ul', { className: 'jci-index-audit-report-list' }, ...reportList.map((entry) => h('li', { key: entry.name, className: 'jci-index-audit-report' },
                  h('span', { className: 'jci-mono' }, entry.name),
                  h('span', { className: 'jci-index-maint-tag' }, String(entry.format || '').toUpperCase()),
                  h('span', { className: 'jci-hint' }, formatBytes(entry.size)),
                  h('button', { type: 'button', className: 'jci-button jci-button-small', disabled: Boolean(reportBusy) || Boolean(busy), onClick: () => openReport(project, entry.name) }, reportBusy === entry.name ? t('audit.loadingReport') : t('audit.open')),
                ))),
          ),
        )
        const storageNode = h('div', { className: 'jci-index-storage' },
          h('h3', { className: 'jci-index-storage-title' }, t('panel.storage.title')),
          h('dl', { className: 'jci-index-storage-grid' },
            h('div', { className: 'jci-index-storage-item' }, h('dt', null, t('panel.storage.db')), h('dd', null, formatBytes(storage.dbBytes))),
            h('div', { className: 'jci-index-storage-item jci-index-storage-wal' }, h('dt', null, t('panel.storage.wal')), h('dd', null, formatBytes(storage.walBytes))),
            h('div', { className: 'jci-index-storage-item' }, h('dt', null, t('panel.storage.shm')), h('dd', null, formatBytes(storage.shmBytes))),
            h('div', { className: 'jci-index-storage-item' }, h('dt', null, t('panel.storage.total')), h('dd', null, formatBytes(storage.totalBytes))),
            storage.source === 'core' && Number(storage.pageSize) > 0
              ? h('div', { className: 'jci-index-storage-item' }, h('dt', null, t('panel.storage.freeEstimate')), h('dd', null, formatBytes(storage.freeBytesEstimate)))
              : null,
          ),
          h('p', { className: 'jci-index-note' }, t('panel.storage.walHint')),
          storage.source === 'core' && Number(storage.pageSize) > 0 ? h('p', { className: 'jci-index-note' }, t('panel.storage.freeHint')) : null,
        )
        const maintenance = project.maintenance && typeof project.maintenance === 'object' ? project.maintenance : null
        const maintenanceBusy = busy === `maintenance:${key}`
        const maintenanceState = maintenance && maintenance.state === 'checkpointing' ? 'checkpointing' : 'idle'
        const receipt = maintenance && maintenance.last && typeof maintenance.last === 'object' ? maintenance.last : null
        const maintenanceDisabled = running || !maintenance || !canCheckpointWal(project) || Boolean(busy) || Boolean(confirmRemove)
        const maintenanceTitle = !maintenance ? undefined : (busy || running) ? t('panel.maintenance.busyHint') : t('panel.maintenance.cleanupTitle')
        const maintenanceNode = maintenance ? h('div', { className: 'jci-index-maint' },
          h('div', { className: 'jci-index-maint-head' },
            h('h3', { className: 'jci-index-maint-title' }, t('panel.maintenance.title')),
            h('span', { className: `jci-index-maint-state${maintenanceState === 'checkpointing' ? ' jci-index-maint-state-run' : ''}`, role: 'status' }, t(maintenanceState === 'checkpointing' ? 'panel.maintenance.checkpointing' : 'panel.maintenance.idle')),
            h('button', { type: 'button', title: maintenanceTitle, className: 'jci-button jci-button-small', disabled: maintenanceDisabled, onClick: () => checkpointWal(project) }, maintenanceBusy || maintenanceState === 'checkpointing' ? t('panel.maintenance.cleanupBusy') : t('panel.maintenance.cleanup')),
          ),
          receipt ? h('div', { className: 'jci-index-maint-receipt', role: 'status' },
            h('strong', null, t('panel.maintenance.last')),
            h('span', { className: `jci-index-maint-tag jci-index-maint-tag-${receipt.status || 'failed'}` }, maintenanceStatusLabel(receipt, t)),
            h('span', { className: 'jci-index-maint-tag' }, maintenanceTriggerLabel(receipt.trigger, t)),
            h('span', null, t('panel.maintenance.reclaimed'), ' ', h('strong', null, formatBytes(receipt.reclaimedBytes))),
            receipt.finishedAt ? h('span', null, t('panel.maintenance.finishedAt'), ' ', h('strong', null, formatIndexTime(receipt.finishedAt))) : null,
            Number.isFinite(Number(receipt.durationMs)) ? h('span', null, t('panel.maintenance.duration'), ' ', h('strong', null, formatDurationMs(receipt.durationMs))) : null,
            h('span', null, t('panel.maintenance.frames', { done: receipt.checkpointedFrames == null ? '—' : receipt.checkpointedFrames, log: receipt.logFrames == null ? '—' : receipt.logFrames })),
            receipt.busy ? h('span', null, t('panel.maintenance.busyFlag')) : null,
            receipt.message ? h('p', { className: 'jci-index-maint-message' }, t('panel.maintenance.reason', { message: receipt.message })) : null,
          ) : h('p', { className: 'jci-index-maint-message' }, t('panel.maintenance.none')),
        ) : null
        return h('article', { key, className: `jci-index-project jci-index-project-${project.state}` },
          h('div', { className: 'jci-index-project-head' },
            h('div', { className: 'jci-index-project-id' },
              h('h2', { className: 'jci-index-project-name' }, project.name, h('span', { className: `jci-index-state jci-index-state-${project.state}` }, h('span', { className: 'jci-index-dot' }), t(stateKey))),
              h('span', { className: 'jci-index-path jci-mono' }, project.root),
            ),
            h('div', { className: 'jci-index-project-actions' },
              h('button', { type: 'button', title: actionTitle, className: 'jci-button jci-button-small jci-button-primary', disabled: running || !canSchedule || Boolean(busy) || Boolean(confirmRemove), onClick: () => reindex(project) }, busy === `reindex:${key}` ? t('panel.reindexing') : actionLabel),
              h('button', { type: 'button', className: 'jci-button jci-button-small jci-index-button-danger', disabled: Boolean(busy), onClick: () => setConfirmRemove(project) }, busy === `remove:${key}` ? t('panel.removeBusy') : t('panel.remove')),
            ),
          ),
          freshnessNode,
          commitNode,
          h('dl', { className: 'jci-index-metrics' },
            metric(t('panel.symbols'), stats.available ? stats.symbols : t('panel.unknown')),
            metric(t('panel.files'), stats.available ? stats.files : t('panel.unknown')),
            metric(t('panel.refs'), stats.available ? stats.references : t('panel.unknown')),
            metric(t('panel.chunks'), stats.available ? stats.chunks : t('panel.unknown')),
            metric(t('panel.storage'), formatBytes(storage.totalBytes)),
            metric(t('panel.lastIndexed'), indexedText),
          ),
          storageNode,
          maintenanceNode,
          auditNode,
          jobNode,
        )
      })

      let body
      if (projects.length === 0) {
        body = h('div', { className: 'jci-index-empty' },
          h(JCodeIndexPanelIcon, { size: 34 }), h('h2', null, t('panel.empty')), h('p', null, t('panel.empty.desc')),
          h('button', { type: 'button', className: 'jci-button jci-button-small jci-button-primary', disabled: Boolean(busy), onClick: () => setAddOpen(true) }, `+ ${t('panel.add')}`),
        )
      } else {
        body = h(React.Fragment, null, filterRow, shown.length === 0 ? h('div', { className: 'jci-index-banner' }, t('panel.filterEmpty')) : h('div', { className: 'jci-index-list' }, ...cards))
      }

      const availableWorkspaces = overview && Array.isArray(overview.workspaces) ? overview.workspaces.filter((w) => w && !w.tracked && typeof w.path === 'string' && w.path.trim()) : []
      const addDialog = addOpen && overview ? h('div', { className: 'jci-index-veil' },
        h('div', { className: 'jci-index-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('panel.add') },
          h('div', { className: 'jci-index-dialog-head' }, h('h2', { className: 'jci-index-dialog-title' }, t('panel.add')), h('button', { type: 'button', className: 'jci-button jci-button-small', disabled: Boolean(busy), onClick: () => setAddOpen(false) }, t('panel.close'))),
          availableWorkspaces.length === 0 ? h('p', { className: 'jci-index-dialog-desc' }, t('panel.noWorkspaces')) : h('div', { className: 'jci-index-dialog-list' }, ...availableWorkspaces.map((workspace) => {
            const k = pathKey(workspace.path)
            return h('button', { key: k, type: 'button', className: 'jci-button jci-index-choice', disabled: Boolean(busy), onClick: () => addWorkspace(workspace) },
              h('span', { className: 'jci-index-choice-body' }, h('span', { className: 'jci-index-choice-title' }, workspace.title || workspace.name || workspace.path), h('span', { className: 'jci-index-path jci-mono' }, workspace.path)),
              h('span', { className: 'jci-hint' }, busy === `add:${k}` ? t('panel.addBusy') : `+ ${t('panel.add')}`),
            )
          })),
        ),
      ) : null
      const removeDialog = confirmRemove ? h('div', { className: 'jci-index-veil' },
        h('div', { className: 'jci-index-dialog', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': t('panel.confirmRemoveTitle') },
          h('h2', { className: 'jci-index-dialog-title' }, t('panel.confirmRemoveTitle')),
          h('p', { className: 'jci-index-dialog-desc' }, t('panel.confirmRemoveDesc', { name: confirmRemove.name })),
          h('div', { className: 'jci-index-dialog-actions' },
            h('button', { type: 'button', className: 'jci-button jci-button-small', disabled: Boolean(busy), onClick: () => setConfirmRemove(null) }, t('panel.cancel')),
            h('button', { type: 'button', className: 'jci-button jci-button-small jci-index-button-danger', disabled: Boolean(busy), onClick: () => removeWorkspace(confirmRemove) }, busy ? t('panel.removeBusy') : t('panel.confirm')),
          ),
        ),
      ) : null
      const reportDialog = report ? h('div', { className: 'jci-index-veil' },
        h('div', { className: 'jci-index-dialog jci-audit-report-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('audit.reportTitle', { name: report.name }) },
          h('div', { className: 'jci-index-dialog-head' },
            h('h2', { className: 'jci-index-dialog-title' }, t('audit.reportTitle', { name: report.name })),
            h('button', { type: 'button', className: 'jci-button jci-button-small', onClick: () => setReport(null) }, t('audit.close')),
          ),
          report.format ? h('span', { className: 'jci-index-maint-tag' }, String(report.format).toUpperCase()) : null,
          h('pre', { className: 'jci-audit-report-content' }, report.content),
        ),
      ) : null

      return h('div', { className: 'jci-index-page' },
        styleSheet, header, runtimeNode,
        serviceNode,
        error ? h('p', { className: 'jci-index-notice jci-index-notice-error', role: 'alert' }, t('panel.loadFailed', { message: error })) : null,
        notice ? h('p', { className: `jci-index-notice jci-index-notice-${notice.kind}`, role: notice.kind === 'error' ? 'alert' : 'status' }, notice.text) : null,
        tabsNode,
        view === 'usage' ? usageNode : statsRow,
        view === 'usage' ? null : body,
        h('p', { className: 'jci-index-note' }, t('panel.footnote')),
        addDialog, removeDialog, reportDialog,
      )
    }

    // —— 1.0.0 facade 工具结果卡片：answer-first 呈现，未知形态降级为原文 ——
    const FACADE_CSS = `
.jci-fv { display: flex; flex-direction: column; gap: 8px; margin: 4px 0; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-settings-card-fill); color: var(--dsw-alias-label-primary); font-size: 12.5px; line-height: 1.55; overflow-wrap: anywhere; }
.jci-fv-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.jci-fv-brand { display: inline-flex; align-items: center; gap: 6px; min-width: 0; font-weight: 600; }
.jci-fv-name { font-family: var(--dsw-font-family-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); }
.jci-fv-status { flex: none; padding: 0 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px; color: var(--dsw-alias-state-warn-primary); font-size: 11px; }
.jci-fv-answer { margin: 0; font-size: 13px; font-weight: 500; white-space: pre-wrap; }
.jci-fv-list { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none; }
.jci-fv-item { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px; padding: 4px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; }
.jci-fv-loc, .jci-fv-symbol { font-family: var(--dsw-font-family-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); font-size: 12px; }
.jci-fv-symbol { color: var(--dsw-alias-label-primary); font-weight: 600; }
.jci-fv-kind { color: var(--dsw-alias-label-tertiary); font-size: 11.5px; }
.jci-fv-next { display: flex; flex-direction: column; gap: 3px; padding: 6px 8px; border: 1px solid var(--dsw-alias-state-business-primary); border-radius: 6px; background: var(--dsw-alias-interactive-bg-hover-accent); }
.jci-fv-label { color: var(--dsw-alias-label-tertiary); font-size: 11.5px; font-weight: 600; }
.jci-fv-cursor { font-family: var(--dsw-font-family-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); font-size: 11.5px; overflow-wrap: anywhere; }
.jci-fv-hint { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.jci-fv-meta { display: flex; flex-direction: column; gap: 3px; }
.jci-fv-metarow { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.jci-fv-details { color: var(--dsw-alias-label-tertiary); font-size: 11.5px; }
.jci-fv-details summary { cursor: pointer; }
.jci-fv-raw { margin: 0; padding: 8px; max-height: 260px; overflow: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); font-family: var(--dsw-font-family-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); font-size: 11.5px; white-space: pre-wrap; overflow-wrap: anywhere; }
.jci-fv-error { border-color: var(--dsw-alias-state-error-primary); }
.jci-fv-pending .jci-fv-status { color: var(--dsw-alias-label-tertiary); }
.jci-fv-notice { padding: 6px 8px; border: 1px solid var(--dsw-alias-state-warn-primary); border-radius: 6px; }
`

    function JCodeIndexFacadeView(props) {
      const p = props && typeof props === 'object' ? props : {}
      const t = typeof p.t === 'function' ? p.t : bindTranslator(null)
      const toolName = typeof p.toolName === 'string' ? p.toolName : ''
      const shortName = toolName.indexOf('__') !== -1 ? toolName.slice(toolName.lastIndexOf('__') + 2) : toolName
      const styleSheet = h('style', null, FACADE_CSS)
      const header = (statusText) => h(
        'div',
        { className: 'jci-fv-head' },
        h(
          'span',
          { className: 'jci-fv-brand' },
          h('img', { src: MENU_ICON_SRC, width: 14, height: 14, alt: '', draggable: false, 'aria-hidden': 'true' }),
          h('span', { className: 'jci-fv-name' }, `${t('view.title')} · ${shortName || 'facade'}`),
        ),
        statusText ? h('span', { className: 'jci-fv-status' }, statusText) : null,
      )

      if (p.phase !== 'result') {
        return h(
          'div',
          { className: 'jci-fv jci-fv-pending' },
          styleSheet,
          header(p.phase === 'preparing' ? t('view.preparing') : t('view.running')),
        )
      }

      const block = p.block && typeof p.block === 'object' ? p.block : {}
      const rawText = facadeRawText(block)
      const parsed = parseFacadePayload(rawText)
      const blockError = block.error && typeof block.error === 'object'
        ? (typeof block.error.message === 'string' ? block.error.message : (typeof block.error.reason === 'string' ? block.error.reason : ''))
        : ''

      if (block.isError === true || parsed.kind === 'error') {
        const message = parsed.kind === 'error' ? parsed.message : (blockError || rawText || '')
        return h(
          'div',
          { className: 'jci-fv jci-fv-error' },
          styleSheet,
          header(t('view.errorTitle')),
          h('p', { className: 'jci-fv-answer' }, t('view.errorTitle')),
          h('p', { className: 'jci-fv-hint' }, t(facadeErrorHintKey(message))),
          message ? h('pre', { className: 'jci-fv-raw' }, message) : null,
        )
      }

      if (parsed.kind === 'envelope') {
        const idx = parsed.index
        const idxParts = []
        if (idx.state) idxParts.push(idx.state)
        if (idx.refreshing) idxParts.push(t('view.indexRefreshing'))
        const indexLine = `${idxParts.join(' · ')}${idxParts.length > 0 && idx.committedLine ? ' — ' : ''}${idx.committedLine}`
        const notice = parsed.indexNotice
        const noticeState = idx.state || (notice ? notice.state : '')
        const needsNotice = Boolean(notice) || idx.refreshing || (noticeState !== '' && noticeState !== 'fresh')
        const noticeKey = noticeState === 'stale' ? 'view.indexNoticeStale' : noticeState === 'empty' ? 'view.indexNoticeEmpty' : 'view.indexNoticeGeneric'
        const noticeNode = needsNotice
          ? h('div', { className: 'jci-fv-notice', role: 'status' },
              h('p', { className: 'jci-fv-hint' }, t(noticeKey)),
            )
          : null
        const negativeNode = idx.negativeClaimSafe === false
          ? h('div', { className: 'jci-fv-notice', role: 'status' },
              h('p', { className: 'jci-fv-hint' }, t('view.negativeUnsafe')),
            )
          : null
        const reportBits = summarizeFacadeReport(parsed.report)
        const countBits = summarizeFacadeCounts(parsed.counts)
        const countsNode = countBits.length > 0
          ? h('div', { className: 'jci-fv-metarow' },
              h('span', { className: 'jci-fv-label' }, t('view.counts')),
              h('span', null, countBits.map((b) => `${b.label}=${b.value}`).join(' · ')),
            )
          : null
        const verifyNode = parsed.verify.length > 0
          ? h('div', { className: 'jci-fv-verify' },
              h('span', { className: 'jci-fv-label' }, t('view.verify')),
              h('ul', { className: 'jci-fv-list', 'aria-label': t('view.verify') },
                parsed.verify.map((item, i) => h('li', { className: 'jci-fv-item', key: `verify-${i}` }, h('code', { className: 'jci-fv-loc' }, item))),
              ),
            )
          : null
        const evidenceNode = parsed.evidence.length > 0
          ? h(
              'ul',
              { className: 'jci-fv-list', 'aria-label': t('view.evidence') },
              parsed.evidence.map((ev, i) => h(
                'li',
                { className: 'jci-fv-item', key: `ev-${i}` },
                h('code', { className: 'jci-fv-loc' }, `${ev.file || '?'}${ev.line === null ? '' : `:${ev.line}`}`),
                ev.symbol ? h('span', { className: 'jci-fv-symbol' }, ev.symbol) : null,
                ev.kind ? h('span', { className: 'jci-fv-kind' }, ev.kind) : null,
                ev.note ? h('span', { className: 'jci-fv-kind' }, ev.note) : null,
              )),
            )
          : null
        const nextNode = parsed.nextCursor
          ? h(
              'div',
              { className: 'jci-fv-next' },
              h('span', { className: 'jci-fv-label' }, t('view.next')),
              h('code', { className: 'jci-fv-cursor' }, parsed.nextCursor),
              h('p', { className: 'jci-fv-hint' }, t('view.nextHint')),
            )
          : (parsed.truncated ? h('p', { className: 'jci-fv-hint' }, t('view.nextAbsent')) : null)
        return h(
          'div',
          { className: 'jci-fv' },
          styleSheet,
          header(parsed.truncated ? t('view.truncated') : null),
          h('p', { className: 'jci-fv-answer' }, parsed.answer),
          noticeNode,
          negativeNode,
          evidenceNode,
          verifyNode,
          nextNode,
          h(
            'div',
            { className: 'jci-fv-meta' },
            indexLine ? h('div', { className: 'jci-fv-metarow' }, h('span', { className: 'jci-fv-label' }, t('view.index')), h('span', null, indexLine)) : null,
            countsNode,
            reportBits.length > 0
              ? h('div', { className: 'jci-fv-metarow' }, h('span', { className: 'jci-fv-label' }, t('view.report')), h('span', null, reportBits.map((b) => `${b.label}=${b.value}`).join(' · ')))
              : null,
            parsed.verbose ? h('p', { className: 'jci-fv-hint' }, t('view.verboseNote')) : null,
          ),
          h(
            'details',
            { className: 'jci-fv-details' },
            h('summary', null, t('view.raw')),
            h('pre', { className: 'jci-fv-raw' }, rawText.length > 24000 ? `${rawText.slice(0, 24000)}\n…` : rawText),
          ),
        )
      }

      return h(
        'div',
        { className: 'jci-fv' },
        styleSheet,
        header(null),
        h('p', { className: 'jci-fv-hint' }, t('view.rawFallback')),
        h('pre', { className: 'jci-fv-raw' }, rawText.length > 8000 ? `${rawText.slice(0, 8000)}\n…` : rawText),
      )
    }

    /** Client entry: dictionaries, sidebar Code Index panel, workspace menus and the bundle settings card. */
    function apply(ctx) {
      if (ctx.locale && typeof ctx.locale.register === 'function') {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-jcodeindex: client dictionaries')
      }

      // 给本插件贡献的右键菜单项挂上 JCodeIndex 品牌图标。
      // contextMenu.icon 是 keyed 槽：每个贡献者注册自己的 key + 渲染组件。
      if (ctx.slots && typeof ctx.slots.inject === 'function' && typeof ctx.slots.register === 'function') {
        ctx.slots.inject('contextMenu.icon', () =>
          ctx.slots.register({ name: 'contextMenu.icon', key: MENU_ICON_KEY }, JCodeIndexMenuIcon),
        )

        const openPlugins = () => {
          try {
            const layout = typeof ctx.get === 'function' ? ctx.get('layout') : undefined
            if (layout && typeof layout.selectPanel === 'function') {
              layout.selectPanel('plugins')
              return true
            }
          } catch (error) {
            if (typeof console !== 'undefined' && console.warn) console.warn('[dsh-jcodeindex] 无法打开插件设置：', errorMessage(error))
          }
          return false
        }
        // 独立左侧栏入口 + 按同一 id 寻址的全页面板。
        ctx.effect(
          () => ctx.slots.inject('sidebar.panellist', () =>
            ctx.slots.register({
              name: 'sidebar.panellist',
              id: INDEX_PANEL_ID,
              order: 80,
              label: () => (/^zh/i.test(typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'zh-CN') ? '代码索引' : 'Code Index'),
            }, JCodeIndexPanelIcon),
          ),
          'dsh-jcodeindex: sidebar Code Index icon',
        )
        ctx.effect(
          () => ctx.slots.inject('main', () =>
            ctx.slots.register({ name: 'main', key: INDEX_PANEL_ID, locale: NS, inject: () => ({ openPlugins }) }, JCodeIndexPanelPage),
          ),
          'dsh-jcodeindex: Code Index page',
        )
        // 1.0.0：core 档的六个任务型 facade 用专用卡片呈现 brief 信封。
        // 仅按 wire 名认领这几个工具；其它工具与 full 档底层工具继续走 DSH 通用视图。
        for (const wireName of FACADE_WIRE_NAMES) {
          ctx.effect(
            () => ctx.slots.inject('tool.call.toolview', () =>
              ctx.slots.register({ name: 'tool.call.toolview', key: wireName, locale: NS }, JCodeIndexFacadeView),
            ),
            `dsh-jcodeindex: facade tool view ${wireName}`,
          )
        }
      }

      // 会话/工作区目录右键菜单：启用索引、重新索引、移除索引。
      if (ctx.contextMenus && typeof ctx.contextMenus.register === 'function') {
        const notify = (text, ok) => {
          try {
            if (typeof ctx.contextMenus.notify === 'function') ctx.contextMenus.notify(text, ok)
          } catch (error) {
            if (typeof console !== 'undefined' && console.warn) console.warn('[dsh-jcodeindex]', errorMessage(error))
          }
        }
        const language = typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'zh-CN'
        const zhUi = /^zh/i.test(language)
        ctx.effect(
          () => ctx.contextMenus.register({
            id: 'dsh-jcodeindex.workspace',
            target: 'workspace',
            order: 50,
            resolve: async (target) => {
              const raw = target && target.value ? target.value : target
              const path = raw && (raw.path || raw.cwd)
              if (typeof path !== 'string' || !path.trim()) return []
              let info
              try {
                info = await callControl({ action: 'membership', path })
              } catch {
                return []
              }
              const title = raw.displayTitle || raw.title || raw.name || path.split(/[\\/]/).filter(Boolean).pop() || path
              if (!info.tracked) {
                return [{
                  id: 'dsh-jcodeindex.enable',
                  label: zhUi ? '使用 JCodeIndex 索引' : 'Index with JCodeIndex',
                  icon: MENU_ICON,
                  run: async () => {
                    try {
                      const result = await callControl({ action: 'addWorkspace', path, title })
                      if (result.indexStarted === true) {
                        notify(zhUi
                          ? `已启用 JCodeIndex 索引并开始后台索引：${title}（项目 ${result.name}）`
                          : `JCodeIndex indexing enabled and started in the background: ${title} (project ${result.name})`, true)
                      } else if (result.indexError) {
                        notify(zhUi
                          ? `已启用 JCodeIndex 索引，但未能自动开始索引：${title}（${result.indexError}）。可在配置页点“重新索引”重试。`
                          : `JCodeIndex indexing enabled, but automatic indexing could not start: ${title} (${result.indexError}). Use Reindex in the settings page to retry.`, false)
                      } else {
                        notify(zhUi ? `已启用 JCodeIndex 索引：${title}（项目 ${result.name}）` : `JCodeIndex indexing enabled: ${title} (project ${result.name})`, true)
                      }
                    } catch (error) {
                      notify(zhUi ? `启用 JCodeIndex 索引失败：${errorMessage(error)}` : `Failed to enable JCodeIndex indexing: ${errorMessage(error)}`, false)
                    }
                  },
                }]
              }
              return [
                {
                  id: 'dsh-jcodeindex.reindex',
                  label: zhUi ? '重新索引（JCodeIndex）' : 'Reindex with JCodeIndex',
                  icon: MENU_ICON,
                  run: async () => {
                    try {
                      await callControl({ action: 'reindex', path })
                      notify(zhUi ? `已开始重新索引：${title}` : `Reindex started: ${title}`, true)
                    } catch (error) {
                      notify(zhUi ? `重新索引失败：${errorMessage(error)}` : `Reindex failed: ${errorMessage(error)}`, false)
                    }
                  },
                },
                {
                  id: 'dsh-jcodeindex.remove',
                  label: zhUi ? '从 JCodeIndex 移除索引' : 'Remove from JCodeIndex',
                  icon: MENU_ICON,
                  run: async () => {
                    try {
                      const result = await callControl({ action: 'removeWorkspace', path })
                      notify(result.changed
                        ? (zhUi ? `已从 JCodeIndex 移除：${title}` : `Removed from JCodeIndex: ${title}`)
                        : (zhUi ? '该目录不在 JCodeIndex 索引中' : `${title} is not indexed by JCodeIndex`), true)
                    } catch (error) {
                      notify(zhUi ? `移除 JCodeIndex 索引失败：${errorMessage(error)}` : `Failed to remove JCodeIndex indexing: ${errorMessage(error)}`, false)
                    }
                  },
                },
              ]
            },
          }),
          'dsh-jcodeindex: workspace context menu',
        )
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
      inject: ['slots', 'locale', 'configForms', 'contextMenus'],
      apply,
    __test: { makeDraft, draftEquals, parseEnv, parseSeconds, validateDraft, canonicalConfig, configsEqual, desiredConfig, buildOps, isDownloadBusy, pathKey, jobForPath, formatBytes, formatElapsed, formatIndexTime, formatDurationMs, summarizeProjects, summarizeUsage, summarizeUsageDashboard, filterOverviewProjects, phaseLabel, formatJobProgress, canScheduleIndex, overviewPollInterval, freshnessNotice, jobDiagnostics, maintenanceStatusLabel, maintenanceTriggerLabel, canCheckpointWal, autoMaintenanceNotice, INDEX_PANEL_ID, FACADE_WIRE_NAMES, FACADE_TOOL_NAMES, facadeRawText, parseFacadePayload, facadeErrorHintKey, summarizeFacadeReport, summarizeFacadeCounts, formatMetricsRate, formatMetricsInterval, formatMetricsVersions, metricsExportLink, JCodeIndexFacadeView },
    }
  },
})
