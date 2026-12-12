# BeefTV 接入 Tela 能力

日期：2026-12-13

## 目标

在 BeefTV 中接入本机/远程 `tela serve`（MiniMax-H3 推理引擎），让画布与自定义渠道能使用 Tela 的图片与视频能力，并覆盖标准生成操作之外的深度能力（RefMod、Remake、canvas+mask inpaint、shots/分镜、长视频分窗）。

## 已定决策

- **范围**：渠道接入（A）与深度能力（B）同一条交付线；深度能力按全量 C 规划。
- **拓扑**：默认本机 `http://127.0.0.1:8765`，也允许用户改成远程 GPU 上的 Base URL。
- **进程生命周期**：用户自行启动/停止 `tela serve`。BeefTV 只连接、健康检查与报错提示，不内嵌启停或安装 Tela 二进制。
- **实现形态**：方案 2 — 声明式插件骨架 + JS module 提供商，包名 `beeftv-plugin-tela`。
- **不走**：新建内置 Go channel；经 ComfyUI 中转；修改 Tela 服务端协议。

## 架构与包边界

做一个 BeefTV 插件 `beeftv-plugin-tela`，代码落在仓库 `plugin-packages/beeftv-plugin-tela/`（JS module provider），并写入 `bundled-plugin-dirs.txt` / `BundledBuiltinPluginNames`，随包默认启用，使自定义渠道可直接选「Tela」：

| 层 | 职责 |
| --- | --- |
| 渠道配置 | 用户自定义渠道：Base URL（默认 `http://127.0.0.1:8765`）、可选 Bearer/空 Key |
| 健康检查 | 连渠道时请求 `GET /health`；失败提示先启动 serve / 检查 URL |
| 图片 provider | JS module：`POST /v1/images/generations`、`POST /v1/images/edits` |
| 视频 provider | JS module：`POST /v1/videos` → poll `GET /v1/videos/{id}` → `GET .../content` → `DELETE` |
| 能力目录 | 声明 BeefTV 标准 operation，并暴露 Tela 扩展参数 |
| 运行时 | 任务在 plugin-host 执行 JS module；任务记录、去重、重启后续查、结果入库由 BeefTV 负责 |

数据流：画布节点 → BeefTV generation 任务 → plugin-host module → Tela HTTP → 结果写入本地工作区。

## 能力映射

| BeefTV 侧 | Tela 侧 | 说明 |
| --- | --- | --- |
| 文生图 | `POST /v1/images/generations` | `prompt`、`size`、`seed`、`model` |
| 图编辑 / 参考图 | `POST /v1/images/edits` | `refs`（data URI 或可访问 URL） |
| canvas + mask inpaint | `POST /v1/images/edits` + `options` | `canvas=`、`mask=`、`denoise=` |
| 文生视频 | `POST /v1/videos` | 无 refs；BeefTV `duration`/`seconds` 映射到 Tela 文档中的帧数/时长字段（实现计划锁定公式） |
| 图生视频（首/尾帧） | `/v1/videos` + refs | `first_frame` / `last_frame` → refs |
| 参考生视频（图/视频/音频） | `/v1/videos` + refs | 参考打包进 `refs`；引擎上限图 9 / 视频 16 / 音频 16，UI 可先按画布常用上限收敛 |
| RefMod | `/v1/videos` 或 edits + `options` | `refmod=<name/path>` |
| Viggle Remake | `/v1/videos` + `options` | 入口为参考视频 + Remake 参数；具体 `options` 键名以实现时对照 `tela/docs/cli.md` 与 serve 任务文档锁定的清单为准 |
| storyboard / shots | `/v1/videos` + `options` | 分镜/shots 参数进入 `options`；键名同上锁定清单 |
| 长视频分窗 | `/v1/videos` + `options` | MultiDiffusion / windowing 进入 `options`；键名同上锁定清单 |
| 模型列表 | `GET /v1/models` | 优先从 Tela 拉取；失败允许手动填 model id |

约定：

- 标准字段走 BeefTV 统一 generation request。
- Tela 独有能力一律进入该渠道的高级参数 / `options` 透传表，不污染全局 schema。
- 视频一律异步：create → poll → download → delete。
- 本机与远程共用同一套映射，只换 Base URL。

## UX

- 设置 → 自定义渠道：接口格式选「Tela」，Base URL 默认本机端口，可改远程；API Key 可选。
- 保存/测试连接：调用 `/health`，展示可达性与可选的 GPU/VRAM 摘要。
- 画布：选择 Tela 图/视频模型后，标准节点照常工作；RefMod / Remake / shots / 分窗出现在该渠道高级参数区；未配置时不阻挡标准生成。
- 文档与错误文案明确：需用户自行启动 `tela serve`。

## 错误处理

- 连接失败：明确「无法连接 Tela（检查 serve 是否启动、URL、防火墙）」。
- 任务失败：透出 Tela `failed` 原因；超时/取消停止轮询，并尽量 `DELETE` 清理。
- 远程场景素材不可达：统一转为 data URI 或 BeefTV 可读上传形态，禁止 silently 丢弃 ref。
- 超限 refs：提交前校验并提示，不发送半残请求。

## 测试与验收

- `beeftv plugin validate` / `plugin try`：健康检查、文生图、首尾帧视频、参考生视频各至少一条。
- 自动化：module 单测覆盖 roles→refs、options 组装、poll 状态机。
- 人工：本机默认 URL 与远程 URL 各跑通一次图片、一次视频。

## 非目标

- BeefTV 内嵌启动、停止或安装 Tela 二进制
- 经 ComfyUI 间接调用 Tela
- 修改 Tela HTTP 协议或引擎本身
- 把独立「分镜导演台」产品重新加回 BeefTV（已移除）；shots 仅作为 Tela 视频高级参数

## 参考

- Tela HTTP：`tela serve` 默认 `127.0.0.1:8765`；`/health`、`/v1/models`、`/v1/images/*`、`/v1/videos`
- BeefTV 插件：`docs/content/docs/plugins/plugin-generation.mdx`（JS module provider）
- 相近协议包：`plugin-packages/openai-videos-media-json`、`plugin-packages/openai-images`
