// Generated from lib/finding-guidance.mjs; run node plugin/scripts/stage-contract.mjs
export const REASONING_SLOT_NOTICE =
  "普通渲染、翻译及未翻译视图使用 text；需要原始模型输出才使用 rawText。Content Factory 仍接收 text/running/labels，不重复处理显示文本；回调 props 用途、普通/签名流式/完成态未验证，不证明业务失败。";
export const SLOT_UNKNOWN_NOTICE =
  "槽位目标未能静态确定；动态、展开、访问器或逃逸值不证明槽位身份，回调 props 未验证。";
export const SLOT_UNREVIEWED_NOTICE =
  "槽位语义未审查；不借用邻近版本的 text/rawText 契约，回调 props 未验证。";

/** Presentation-only follow-up checks. Never changes a finding or performs work. */
export function nextSteps(finding) {
  if (!finding || typeof finding !== "object") return [];
  switch (finding.category) {
    case "client-entry-missing":
      return [
        '检查该插件 package.json 的 dsh.client 与 exports["./client"] 客户端入口声明，并在实际安装制品中核对入口文件是否存在、可读且已随包交付。',
        "把已装插件的精确版本与制品文件清单对照；如需作者处理，提供缺失入口的包内相对位置，不猜测修复版本。",
        "补充同一目标的浏览器加载结果，并实际操作客户端功能、核验实际功能结果；静态入口发现不等于业务失败已实测。",
      ];
    case "declared-incompatible":
      return [
        "复核已装插件 package.json 的 engines.dsh 与官方 peerDependencies、字段格式及目标 DSH 版本；按报告所用声明策略核对生效字段。",
        "只读核对目标 profile 的 compatibility.json 是否有该插件名、插件精确版本与目标 DSH 精确版本的记录；未观测或未授予不等于可自行添加豁免。",
        "补充该目标的实际加载与功能结果；声明冲突不证明已经实际加载失败，豁免也不证明业务通过。",
      ];
    case "host-entry-inactive": {
      const state = finding.evidence?.state;
      const step =
        state === "FAILED"
          ? "定位该包对应的 FAILED loader 条目，先在本机查看失败原因与同次启动日志，核对导入、初始化失败发生在哪一步。"
          : state === "PENDING"
            ? "定位该包对应的 PENDING loader 条目，核对顶层必需 inject 与各依赖服务的提供者是否在同一宿主实际激活。"
            : "在同一目标宿主重新读取该包映射的 loader 条目状态，核对条目身份、启用状态与采样时间，不从说明文本猜测状态。";
      return [
        step,
        "补充同一 profile、DSH 版本和时间的服务观测及 loader 状态；LOADING、禁用或无法映射的条目不能代替 FAILED 或 PENDING 证据。",
        "服务或条目状态恢复后仍需实际操作对应功能并核验结果；激活成功不能代替业务验收。",
      ];
    }
    case "unprovided-dependency": {
      const absent = finding.evidence?.status === "absent";
      const steps = [
        absent
          ? "核对本次明确 absent 的服务观测是否属于同一 profile、DSH 版本与依赖作用域，并查看该服务的提供者是否实际激活。"
          : "该依赖仍待确认：补充同一 profile、DSH 版本与有效采样时间的服务观测；省略键或未采样不能确认服务缺失，也不能确认插件挂起。",
        finding.evidence?.hardInject === true
          ? "在报告给出的源码位置检查顶层必需 inject 与激活前提，再对照实际 loader 状态；依赖声明本身不能证明已经挂起。"
          : "在报告给出的源码位置区分可选或子作用域依赖与顶层硬依赖；不推断整个插件挂起，实际操作相关功能核验影响。",
      ];
      if (finding.evidence?.status === "unreadable")
        steps.push(
          "先在本机核对采样读取失败原因；只补安全的结构观测，不执行 getter 来消除未知。",
        );
      steps.push(
        "核对服务提供者的包声明与实际运行状态；提供声明只是线索，不自动安装依赖或认定某包能提供该服务。",
      );
      return steps;
    }
    case "host-service-missing":
      return [
        "在报告给出的源码位置核对服务读取及必需 inject 的作用域，并确认 absent 观测绑定同一 profile、DSH 版本与采样时间。",
        "核对该服务的实际提供者及 loader 状态，补充相关功能操作结果；服务缺失的推断影响不等于业务失败已实测。",
      ];
    case "api-argument-invalid":
    case "api-option-unsupported":
      if (finding.service === "userQuestions")
        return [
          "先核对目标版本。阻塞提问用 ask，前台等待用 askTimed。检查超时、用户回答和调用方取消先后发生时的结果。",
          "复核倒计时和取消路径。超时或取消均不能视为用户同意。",
        ];
      if (
        finding.service === "appCastOverlays" ||
        (finding.service === "slots" && finding.evidence?.option === "key")
      )
        return [
          "核对宿主与 app-cast.overlay 的 key、data 和可选 rect。用模拟数据检查显示、隐藏与取消订阅。",
        ];
      if (
        finding.service === "slots" &&
        finding.evidence?.option === "rejectCountdown"
      )
        return [
          "核对提问快照的可选 autoReject。向审批卡传入 rejectCountdown 时，把 hold 绑定到 onClear，并测试没有倒计时的情况。",
        ];
      if (finding.evidence?.option === "stateVersion")
        return [
          "按 evidence 固定源码核对投影 stateVersion；它必须是非负安全整数，状态结构或折叠语义变化时须更新版本。",
          "发布消费者前等待 register() 完成，核验回调同步、状态 JSON 及释放路径；静态参数风险不证明实际失败。",
        ];
      return [
        "按源码位置核对选项类型、枚举、实际传值和精确目标版本，查阅 evidence 中固定源码及归档摘要；方法存在或能力守卫不证明参数有效。",
        "在独立目标会话核验草稿保留、替换或追加；本项仅是静态参数风险，不证明业务失败，也不自动修改或提交草稿。",
      ];
    case "host-method-missing":
      return [
        "在报告给出的文件与行号核对实际方法调用、Context 绑定及能力守卫，检查是否存在报告尚未识别的兜底。",
        "补充同一目标服务的完整方法结构观测，区分目录线索、未采样方法与明确缺失；实际操作对应功能核验推断影响。",
        "需要替代 API 时先查该目标版本的源码或官方契约并保留出处；本报告不猜测替代方法或修复版本。",
      ];
    case "declaration-mismatch":
      return [
        "对照已装插件的兼容声明、精确目标版本及报告中的具体 API 发现，分别核对声明范围与运行时证据。",
        "在已有源码位置检查调用与守卫，并补充同一目标的服务观测和实际功能结果；声明放行不证明业务通过。",
      ];
    default:
      return [
        "先核对该发现的类别、依据、已有包内位置和目标版本；缺少位置或状态时保留待确认，不补造证据。",
        "补充同一 profile、DSH 版本与采样时间的相关观测，再实际操作对应功能核验影响；不根据未知类别猜测修复。",
      ];
  }
}

/** Fixed producer-owned migration text; never user callback content. */
export const MIGRATION_NOTICES = Object.freeze([
  "注册是异步交接；发布消费者前 await register() 得到 handle，dispose() 释放注册；遗留 callable 返回值仅兼容。init/apply/wire.view 必须同步，状态为 JSON，stateVersion 为非负安全整数。未验证调用方 await 顺序、回调纯度或所有权路径，不证明泄漏或失败。",
  "snapshot(session, keys) 同步返回 {asOfSeq, values}，仅计算选中的客户端 wire 单元；不含 host-only 状态，不执行持久化加载或证明注册已完成。回调和缓存一致性未验证。",
  "cachedSnapshot 仍保留但已弃用：只读已物化单元，不折叠新历史，可能返回 undefined 或不完整 baseline；不能据此决定行为。需要完整客户端值时审阅 snapshot(session, keys)，Host 状态使用保留 handle；未验证调用方用途。",
  "onChanged 仍逐 key 通知；onEventChanged 每个已提交事件聚合 changes[{key,val}] 与 seq。Remote control/observeProjections 的 projection 帧改为 changes 数组，不再是顶层 key/value；baseline 与 projections 读取保持独立。回调帧消费及订阅清理未验证。",
  "agent.model.current()/agent.model.select() 管理完整 provider/model/reasoningEffort 选路，记录优先于初始 options；step 准备时捕获选择，重试保持该选择。agent/request 已弃用且必须保留选路，不能修改 messages；输出上限用 AgentOptions.maxTokens，其它逐请求控制无替代 API。返回 Agent/model、回调修改及 await 顺序未验证；get 是借用，create/resume 返回拥有 dispose 的 handle，不证明业务成功。",
  "Session events 是按 seq 分页的持久事件，observeEvent 不附快照；state/observeState 是被动运行状态读取/完整替换，wait 是有界等待而非执行成功证明。control 的 baseline 后跟替换帧；projection 帧使用 changes[{key,val}] 和 seq，未出现 key 表示未变化，observeProjections 同样聚合，follow 从 opening 快照开始跟随持久事件；projections 是独立快照读取，需迁移时可能只给缓存提示或缺失。回调协议、AbortSignal、运行状态转换及远端动态调用未验证。",
  "retain 立即返回拥有 ready/release 的 Client generation 引用；using 在回调结算后释放，binding/sessionOf/scope 仅借用，不延长生命周期或拥有 Host Agent。SessionFace 通过 getSnapshot/subscribe 读快照，prompt/cancel/updateQueue 等为异步控制，RemoteResult 须检查业务结果；cancel 保留队列，接纳不等于执行完成。回调生命周期、订阅清理、await 和运行状态未验证，不证明泄漏。",
  "草稿初始化只替换文字和内联引用，附件始终保留；默认 keep，append 追加段落，clearPreviousDraft 仅在 whenDraftExists 缺省时生效。异步导航被取代或输入阻塞可拒绝准备；不证明已提交、新建会话或草稿应用成功。",
  "tools.resolve(context) 为当前 step 捕获 condition 准入集合，不修改全局注册；executable(name, scope, toolSet) 检查同一集合，缺少集合时条件工具不可用。tools.execute 是由 Agent 选定执行器执行的批调用，无直接定义执行回退。回调 condition、集合跨 step 复用、参数及运行结果未验证，不证明工具可执行或业务成功。",
  "Agent 所有权按调用 create/resume 的 ownerCtx 建立，get 仅借用；handle.dispose 停止并等待退出、注销及释放作用域，不删除持久历史。withInitiator 保留同步值或 Promise，仅作进程内因果归属，不是权限或存活证明；withoutInitiator 清除继承归属，不清除显式字段或收拢脱离任务。返回 Agent、回调、取消及 await 顺序未验证。",
  "工具执行使用 Agent 选定的 native/PTC 执行器和同一 step 的 condition 集合，无直接定义回退。仅 isConcurrencySafe 精确返回 true 的调用可有界并行，策略与结果仍按模型顺序提交。PTC reset 释放保留环境并等待嵌套清理，不撤销工具副作用；清理失败可阻止后续程序。AttachmentError 继承 HarnessError，错误码无统一前缀；tool/result 与 turn/end 保留错误码，旧日志可为 UNKNOWN。未验证回调、预算、清理或业务结果。",
  "返回 Session 的 append 同时支持 append(type, data) 单事件和 append(eventTuples) 数组重载，分别返回事件和数组；包装器或替身须保留两种签名，可用 Proxy 与 Reflect.apply 转发。这里只定位 sessions/sessionPersistence 入口，未追踪返回对象、写入原子性、持久化完成或包装器行为，不证明重载已适配。",
  "Subagent 使用同级唯一名称和嵌套路径，旧子级可回退 Session id；工具参数 agent 替代 agent_id，list_agents 行为 name/status/description。Team 工具用 owner 名称与 unowned: true，Host agentTeams 仍读 ownerId，展示用 ownerName ?? ownerId。内置 base/Web preset 关闭 interrupt_agent（含 Team），独立插件默认仍 true；旧 Session 保留 preset 修订。新版目录载荷须先升级所有共享存储进程。未验证工具参数、返回对象、preset 或持久化迁移。",
  "listBundles 的 BundleInfo.update 为可选 registry/git，替代 updatable；registry 才能按 listVersions 列版本，非 undefined 才表示存在更新方式。ManagementError 与 ChangeResult 须处理 unexpected-package，更新须保持包身份约束。pluginManager.list 与 plugin_manager 工具未因此改变。未验证返回字段读取、动态远端调用或更新结果。",
  "MCP register 归属调用插件生命周期并返回幂等 void disposer；watch 发出合并后的完整列表，取消订阅不等于停止实例。restart 使用新重连预算，未清理实例可阻止重启；probe 可检查禁用项且不修改运行实例，配置变化或销毁会取消，须分别检查阶段结果和 cleanup。此处未执行连接、鉴权、探测或清理验收。",
  "Agent 所有权按调用 create/resume 的 ownerCtx 建立，get 仅借用；handle.dispose 停止并等待退出、注销及释放作用域，不删除持久历史。withInitiator 保留同步值或 Promise，仅作进程内因果归属，不是权限或存活证明；withoutInitiator 清除继承归属，不清除显式字段或收拢脱离任务。返回 Agent、回调、取消及 await 顺序未验证。 agent.model.current()/agent.model.select() 管理完整 provider/model/reasoningEffort 选路，记录优先于初始 options；step 准备时捕获选择，重试保持该选择。agent/request 已弃用且必须保留选路，不能修改 messages；输出上限用 AgentOptions.maxTokens，其它逐请求控制无替代 API。返回 Agent/model、回调修改及 await 顺序未验证；get 是借用，create/resume 返回拥有 dispose 的 handle，不证明业务成功。",
  "DeepSeek 拒答会以 CONTENT_REFUSED 出现在 LLM 终止块和 turn/end；普通异常与取消仍各有原契约。审查消费方是否分别处理；回调、凭据和实际响应未验证。",
  "Session events 是按 seq 分页的持久事件，observeEvent 不附快照；state/observeState 是被动运行状态读取/完整替换，wait 是有界等待而非执行成功证明。control 的 baseline 后跟替换帧；projection 帧使用 changes[{key,val}] 和 seq，未出现 key 表示未变化，observeProjections 同样聚合，follow 从 opening 快照开始跟随持久事件；projections 是独立快照读取，需迁移时可能只给缓存提示或缺失。回调协议、AbortSignal、运行状态转换及远端动态调用未验证。 DeepSeek 拒答会以 CONTENT_REFUSED 出现在 LLM 终止块和 turn/end。",
  "Session events 是按 seq 分页的持久事件，observeEvent 不附快照；state/observeState 是被动运行状态读取/完整替换，wait 是有界等待而非执行成功证明。control 的 baseline 后跟替换帧；projection 帧使用 changes[{key,val}] 和 seq，未出现 key 表示未变化，observeProjections 同样聚合，follow 从 opening 快照开始跟随持久事件；projections 是独立快照读取，需迁移时可能只给缓存提示或缺失。回调协议、AbortSignal、运行状态转换及远端动态调用未验证。 DeepSeek 拒答会以 CONTENT_REFUSED 出现在 LLM 终止块和 turn/end。",
  "Session events 是按 seq 分页的持久事件，observeEvent 不附快照；state/observeState 是被动运行状态读取/完整替换，wait 是有界等待而非执行成功证明。control 的 baseline 后跟替换帧；projection 帧使用 changes[{key,val}] 和 seq，未出现 key 表示未变化，observeProjections 同样聚合，follow 从 opening 快照开始跟随持久事件；projections 是独立快照读取，需迁移时可能只给缓存提示或缺失。回调协议、AbortSignal、运行状态转换及远端动态调用未验证。 DeepSeek 拒答会以 CONTENT_REFUSED 出现在 LLM 终止块和 turn/end。",
  "Fetch 独立选择提供方，默认 HTTP；模型路由不会替它自动切到 Messages。核对显式配置和取消信号，实际抓取未验证。",
  "显式 searchProvider 优先。自动模式按 WebSearchRequest.llmProvider 为 deepseek-official/deepseek-account 优先 Messages，其余或未传时优先 Search API。首选未注册时仅接受唯一可选提供方；核对网关独立端点、响应格式及信号传递。凭据、费用和实际调用未验证。",
  "传入与 search 请求相同的模型路由。就绪检查只询问选中提供方，选路错误由 search 返回结构化错误；就绪不证明可用、有效凭据或实际调用。",
]);
