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
        nativePath: str(v.nativePath),
        runtimeMode: v.runtimeMode === 'java' || v.runtimeMode === 'native' ? v.runtimeMode : 'auto',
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
        a.mode !== b.mode || a.projectRoot !== b.projectRoot || a.javaPath !== b.javaPath || a.nativePath !== b.nativePath
        || a.runtimeMode !== b.runtimeMode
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
      if (draft.runtimeMode !== 'auto' && draft.runtimeMode !== 'java' && draft.runtimeMode !== 'native') {
        errors.runtimeMode = { key: 'runtime.errorMode' }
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
        nativePath: str(v.nativePath).trim(),
        runtimeMode: v.runtimeMode === 'java' || v.runtimeMode === 'native' ? v.runtimeMode : 'auto',
        jarPath: str(v.jarPath).trim(),
        toolLoading: v.toolLoading === 'eager' ? 'eager' : 'on-demand',
        startupTimeoutMs: typeof v.startupTimeoutMs === 'number' ? v.startupTimeoutMs : 60_000,
        toolCallTimeoutMs: typeof v.toolCallTimeoutMs === 'number' ? v.toolCallTimeoutMs : 600_000,
        env,
      }
    }

    function configsEqual(a, b) {
      return a.projectRoot === b.projectRoot && a.javaPath === b.javaPath && a.nativePath === b.nativePath
        && a.runtimeMode === b.runtimeMode && a.jarPath === b.jarPath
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
        nativePath: draft.nativePath.trim(),
        runtimeMode: draft.runtimeMode,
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
      if (base.nativePath !== desired.nativePath) ops.push({ op: 'set', path: ['nativePath'], value: desired.nativePath })
      if (base.jarPath !== desired.jarPath) ops.push({ op: 'set', path: ['jarPath'], value: desired.jarPath })
      if (base.runtimeMode !== desired.runtimeMode) ops.push({ op: 'set', path: ['runtimeMode'], value: desired.runtimeMode })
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
        if (!response.ok) throw new Error((data && data.error) || `HTTP ${response.status}`)
        if (!data || data.ok !== true) throw new Error((data && data.error) || 'control request failed')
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

    /** Client entry: dictionaries + one bundle-page configuration card. */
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
      __test: { makeDraft, draftEquals, parseEnv, parseSeconds, validateDraft, canonicalConfig, configsEqual, desiredConfig, buildOps, isDownloadBusy, pathKey, jobForPath },
    }
  },
})
