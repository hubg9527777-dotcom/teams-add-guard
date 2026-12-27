# teams-add-guard

**v1.0.0 · Teams 个人版网页群聊加人防误触卫士**

适用于 Microsoft Teams 个人版网页端 `https://teams.live.com/v2/`，支持 Chrome / Edge（Chromium 111 及以上）。非 Microsoft 官方产品。

Teams 新增成员可能使其看到群历史消息。本扩展在识别到的群内新增人员操作前提供二次确认，显示候选账号与目标群，并可在独立标签页核实一对一私聊。

## 安装

1. 在 [Releases](https://github.com/hubg9527777-dotcom/teams-add-guard/releases) 下载 `teams-add-guard-v1.0.0.zip` 并解压，或克隆本仓库。
2. 打开 `chrome://extensions/` 或 `edge://extensions/`，启用开发者模式，加载包含 `manifest.json` 的 **teams-add-guard** 文件夹。
3. 只保留一份扩展。重新加载扩展后刷新所有 Teams 标签页。

## 使用

- 群标题右上角新增人员、聊天框输入 @ 后选择「將某人新增至聊天」是识别范围。
- 确认弹窗会显示从页面获取的目标人及群聊信息；点人员卡片核实私聊，原弹窗保留。
- 确认需独立手势及 1.5 秒延迟；Esc 取消。若原名单收起，会尝试恢复；无法恢复时，仅允许在短时内重选经唯一标识核对的同一账号及群。若 Teams 原生界面仍要求点击「新增」，需完成该步骤。
- 面板提供状态、脱敏诊断与最近 20 条本地记录的清空功能。启用扩展时防护不提供独立关闭开关。

## 隐私与限制

只申请 `storage`；脚本限 Teams 个人版相关页面。无第三方依赖、遥测或外部服务。Teams 本身仍正常联网。最近操作记录可能包含人名与群名，可在面板清空。不要公开发布真实人员标识、聊天内容或截图。

扩展依赖 Teams 页面结构和内部标识，无法保证拦截全部未来界面变化或 Web Worker 请求。未显示保护徽标时不要在敏感群中试验。核实失败不得仅以昵称认定身份。是否成功添加以 Teams 实际成员列表为准。

## 开发与验证

无需安装 npm 依赖或构建；建议 Node.js 20 及以上用于本地模拟测试：

```bash
node --test tests/regression.cjs tests/entry-a.cjs tests/entry-b.cjs
```

详细操作：[安装目录说明](teams-add-guard/README.txt) · [安全审核](SECURITY-REVIEW.md) · [漏洞报告](SECURITY.md) · [变更记录](CHANGELOG.md)。

发布版本号固定为 1.0.0，内部构建标识仅用于检测新旧脚本是否混用。
