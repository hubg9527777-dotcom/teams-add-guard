# teams-add-guard v1.0.0 发布前安全审核

审核日期：2026-12-27。基线：此前交付的 1.0.0-r06 源码；审核对象：本次发布目录和测试。行号对应修复后的发行源码。

## 1. 概况与范围

- Chrome / Edge Manifest V3，原生 JavaScript、HTML、CSS；无框架依赖、包管理器、构建依赖、服务端、数据库、CI 工作流。
- 审核 10 个运行时 JS 文件、manifest、popup HTML、样式、图标和说明，4 个测试/测试辅助文件。检查身份提取、界面捕获、确认与恢复、主线程请求拦截、核实跳转、中转页、后台消息、日志、存储和发布内容。
- Node.js v24.24.0 用于本地模拟测试；不是扩展运行时依赖。无编译步骤。
- 之前用户实际确认群标题入口 A 可用；入口 B 的修复和本次加固已进行模拟回归，未在用户已登录的 Teams 网页中进行真实添加。审核不等于安全认证。

## 2. 依赖与凭据

直接第三方依赖：0；间接第三方依赖：0。没有 package.json、package-lock.json、pnpm-lock.yaml、yarn.lock、requirements.txt、go.mod、Cargo.toml、pom.xml、Podfile 等依赖清单。无软件包可逐项检索 GitHub Advisory Database / OSV / NVD，无 npm audit 适用对象，不生成虚构 CVE 或版本。浏览器及 Teams 自身的漏洞不在本地扩展依赖扫描范围内；使用受支持、及时更新的浏览器。

检查发布源码、测试、配置、说明及归档内容中的私钥、常见 GitHub/AWS/API 密钥格式、数据库凭据 URL、Webhook，以及 password/secret/token 相关字面和网络目标。未发现确定的真实凭据。未发现 .env 或真实密钥文件；新增 .gitignore 排除常见敏感文件及本地产物。无需要迁移的环境变量，因此不建立无用途的 .env.example。当前输入是源码快照，不含原历史 Git 对象，历史泄露情况待确认。若真实凭据此前曾公开，必须在相应平台撤销并轮换。

无 SQL/NoSQL、服务端命令执行、文件上传、解压实现、加密协议、桌面 IPC、移动端组件或 CI 配置，相关攻击面不适用。归档路径另外校验。

## 3. 风险汇总

| 编号 | 类别 | 严重级别 | 位置 | 状态 |
|---|---|---|---|---|
| S01 | 代码 | High | identity.js:108–133; content.js:24–41 | 已修复 |
| S02 | 代码 | High | network-guard.js:207–221 | 已修复 |
| S03 | 代码 | Medium | network-guard.js:194–202, 216–220 | 已修复 |
| S04 | 代码 | Medium | background.js:45–58 | 已修复 |
| S05 | 代码 | Low | launcher-main.js:5–12 | 已修复 |
| S06 | 密钥 | Low | .gitignore | 已修复（发布防护） |
| R01 | 代码 | High | network-guard.js:88–149; scope.js:84–135; content.js:521–574 | 建议关注（架构边界） |
| R02 | 代码 | High | network-guard.js:79–85, 127–149; identity.js:140–163 | 建议关注（MAIN world 信任边界） |
| R03 | 代码 | Medium | shared.js:50–65; content.js:43–57 | 待开发者决定（兼容性取舍） |
| R04 | 代码 | Medium | background.js:4–43, 69–96; identity.js:195–200 | 建议关注（本机隐私） |
| R05 | 代码 | Medium | shared.js:24–31; launcher-main.js:1–26; launcher.js; verify.js | 待确认（真实站点兼容性） |
| R06 | 代码 | Medium | manifest.json; content.js:521–574 | 待确认（真实双入口及后续 Teams 更新） |

严重级别按该项目误加导致群历史泄露的潜在影响评定。未发现已证实的 Critical 漏洞；High 架构残余风险仍存在，不是“零漏洞”结论。

## 4. 本次已修复

**S01 — 群身份冲突不能降级。** 原逻辑中入口 B 发现多个身份、不一致的群 ID、私聊标识时返回空值，可能退回较弱的可见节点/名称判定。若 Teams 在弹窗期间改变会话，可能错误批准。现在保留明确冲突状态，拒绝将冲突继续解释为缺少信息；已有合法群快照仍需再次核对。覆盖同名不同群、多个冲突证据和被遮挡群标题测试。

**S02 — 同步成员请求不受页面事件否决影响。** 同步 XHR 无法停下来等待异步二次确认；此前页面事件可影响是否执行阻断。现在识别到的同步加人请求直接以 AbortError 中止，不向服务器发送。条件：页面通过已匹配的成员变更端点发送同步 XHR。新增页面监听器尝试否决阻断的回归测试。

**S03 — XHR 请求目标及请求体一致性。** method/url 经对象转换时可能在不同次转换给出不同值，使核验目标与实际目标不一致。现在仅转换一次，保存实际解析的绝对 URL；原生 open 使用该 URL。保留少参数调用的原生行为。异步批准仅允许无歧义且为字符串或空的请求体；复用或取消的旧 XHR 不继续发送。条件：主线程 XHR、可变参数对象或不确定请求体。新增转换一次验证。

**S04 — 审计追加不得变成清空。** 某些畸形 audit.append 消息可将数据传入清空逻辑；要求对象、合法层级、非空动作，拒绝空值或数组。清空仅接受已验证 popup URL 发来的清空消息。条件：可向扩展发送格式错误的内部消息。

**S05 — 启动器抑制期限。** 私聊核实中抑制客户端协议原可持续至文档结束；现在限定 30 秒，以免正常打开桌面客户端长期受阻。无法覆盖所有浏览器原生协议调度方式。新增计时到期测试。

**S06 — 发布排除项。** 新增 .gitignore 避免常用凭据文件、日志、依赖或归档误提交。未启用仓库历史扫描工具；也没有发现需要轮换的真实密钥。

**其他发布整理：** 统一 manifest.name、action.default_title、popup 标题、可见名称为 teams-add-guard，manifest 版本 1.0.0；内部构建标识 20261227-release 不替代版本号。删除旧版历史说明和发布目录外的临时调试材料，保留原图标、中文提示、两入口、私聊核实、固定防护和脱敏诊断。

## 5. 分模块安全核查

| 模块 | 核查结果 |
|---|---|
| manifest.json | 仅 storage 权限；精确 Teams HTTPS 路径注入，顶层页面，无广泛 host_permissions、cookies、webRequest 或 scripting 权限。MAIN 仅必要脚本。 |
| shared.js | 规范化 MRI、邮箱、threadId，精确账号比对、固定 HTTPS 深链和 URL 参数编码；同群单次通行须稳定 ID。保留无 ID 的原节点兼容判断（R03）。 |
| scope.js | 采用语义、明确入口和控件上下文识别；过滤无关侧栏、全局搜索、普通提及、移除按钮等，Portal 关联和几何判定并用。站点改版仍可漏判。 |
| identity.js | 提取页面已加载身份，拒绝冲突标识，不按名字单独自动定向；头像由已完成加载的原图绘至画布，不新增头像网络请求。页面信息非服务端认证证明。 |
| content.js | 捕获阶段 UI 拦截；弹窗内部冒泡隔离；独立手势确认、1.5 秒延迟、Esc、单次授权、恢复及重选校验，MutationObserver 与定时器清理；不保证请求已提交等于进群。 |
| network-guard.js | 无主动外部 API；仅辅助核对主线程已识别的 fetch/XHR 成员变更请求。请求大小、并发及等待时间约束；不能覆盖 Worker 或新端点。 |
| background.js | 校验扩展 ID、顶层 frame、来源 URL、版本/构建及消息类型；关联私聊核实标签页与原标签页，限制核实页数量，有限本机日志。 |
| verify.js | 唯一标识确认及重复结果拒绝；昵称可作为搜索词但不能单独决定自动点击；不会自行发送聊天消息。 |
| launcher.js / launcher-main.js | 中转页仅对受绑定的核实流程尝试网页版入口；短时抑制常见自定义协议，无法保证全部跳转形式。 |
| popup.js / popup.html / styles.css | 本地静态资源与 DOM 构建，版本来自 manifest，显示脱敏诊断和本地记录；无远程脚本或独立防护关闭开关。 |

静态核对：发行 JS 未发现 innerHTML、outerHTML、insertAdjacentHTML、eval、new Function；无远程 JS/CDN、外部遥测、第三方服务调用，未见禁用 TLS 校验。扩展创建 Teams 核实标签页及操作 Teams 原生控件后，Teams 本身仍需联网。Trusted Types 静态要求通过，不等于真实站点 CSP 全环境认证。

## 6. 剩余风险、取舍与建议

- **R01 / R06：** Workers、未知请求端点、React Portal/DOM 改版、其他浏览器标签页及客户端不受该实例完整保护。建议先于无敏感记录的测试群验证两个入口、鼠标/键盘、切页与恢复；未显示徽标时停止使用。无法承诺 100% 拦截或阻止已经完成的历史泄露。
- **R02：** MAIN world 与 Teams 页面共享环境，自定义事件和页面 React 元数据不能作为独立可信安全边界。恶意或被攻陷的页面可干扰甚至绕过本工具，因此不能作为恶意页面的防护。Chrome 官方也明确指出 MAIN world 与宿主网页共享执行环境。若要针对恶意页面强制防护，需要改变架构并结合服务端权限策略，非本次可直接实现。
- **R03：** 缺少稳定群 ID 时，当前仍有同 URL、同名称、同一连接 DOM 节点的原操作兼容判断，Teams 重用 DOM 时存在理论错绑风险。短时重选授权已明确要求稳定群 ID。选项 A（本次保留）：保持兼容并拒绝已知冲突；选项 B（建议用于高敏场景）：所有实际添加都必须取得稳定群 ID，否则拒绝执行，可能导致部分普通群无法加人。未经开发者确认不强行修改业务。顶级高敏群仍应采用平台级权限/隔离策略。
- **R04：** 最近 20 条操作记录存于 chrome.storage.local，包含截短后的姓名、群名，不是加密保险箱。核实目标存于 chrome.storage.session，逻辑有效期 15 分钟；过期拒用，在关闭、下次清理或会话结束时移除，不承诺计时到期立即擦除。用户可清空面板日志。若要更严格，选项为仅保存动作与时间、或每次关闭浏览器清空持久记录，会减少审计使用价值。未擅自删除日志功能。
- **R05：** 私聊目标按私聊 threadId、MRI、邮箱定位，来源群 threadId 不用于私聊深链；Microsoft 的 Web 启动器及内部路由会变化，无法保证每次直达。若账号未被确认匹配，不能用所显示的聊天作为身份依据。
- 公共仓库许可证未授权选择，未添加 LICENSE。发布前可由维护者决定是否采用 MIT 或其他许可证。不要公开真实账号、群名、原始请求或用户截图。

## 7. 验证记录

- `node --test tests/regression.cjs tests/entry-a.cjs tests/entry-b.cjs`：115 通过、0 失败。含同名身份、两个入口、侧栏筛选排除、确认/取消、恢复、原生新增、请求一致性、消息来源、启动器超时等。
- 所有发行 JS 和测试 CJS 执行 `node --check`：通过。
- Manifest JSON、所有入口脚本及图标引用、最小权限、名称版本检查：通过。
- 凭据模式扫描、危险 DOM/API 字面扫描：未发现匹配（启发式扫描不能证明绝对无漏洞）。
- 此项目没有 npm build，不能虚构 npm 构建结果；以文件校验、测试及发行归档校验代替。
- 没有在真实账号执行加人或采集真实聊天。发布前最后一道真实双入口验收由维护者在测试群完成。

## 8. 官方参考

- Chrome Content scripts: https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts
- Chrome Messaging 安全边界: https://developer.chrome.com/docs/extensions/develop/concepts/messaging
- Chrome Manifest content_scripts: https://developer.chrome.com/docs/extensions/reference/manifest/content-scripts
- GitHub CLI Release: https://cli.github.com/manual/gh_release_create
