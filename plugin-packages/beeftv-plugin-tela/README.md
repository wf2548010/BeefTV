# beeftv-plugin-tela

把 BeefTV 接到你自己启动的 `tela serve`，用于 MiniMax-H3 图片与视频。BeefTV 只连接，不负责拉起 Tela。

## 安装与试用

`beeftv-plugin-tela` 是随包内置插件（与 LL2 / 银盛等同级）。新工作区启动后会自动出现在服务商列表，无需手动安装。

1. **先自行启动 Tela。** 在装有模型的机器上运行 `tela serve`。默认监听 `http://127.0.0.1:8765`。BeefTV 不会代你启动或管理这个进程。
2. **添加模型服务。** 打开 **模型配置 → 添加模型服务**，在服务商列表里选 **「Tela」**。
   - **Base URL** 默认是 `http://127.0.0.1:8765`（本机 `tela serve`）。
   - 远程 GPU 时，把 Base URL 改成那台机器上 `tela serve` 的地址。
   - **API Key** 可选。本机常见部署留空即可；服务要求 Bearer 时再填写。
3. **测试连接 / 读取模型。** 保存前用「测试连接」确认能访问 `/health`，再用「读取模型」拉取 `/v1/models`。连不上时检查 `tela serve` 是否已启动、地址与防火墙。读不到列表时，也可以手动填写模型 ID。

开发机若看不到「Tela」，重启一次 BeefTV / 本地 API，让官方插件对账把随包目录装进当前工作区。

图片走 Tela `/v1/images/*`，视频走 `POST /v1/videos` 并轮询任务，完成后 BeefTV 使用内容地址下载成片。

## 高级：`providerOptions.tela`

在生成请求里用 `providerOptions.tela` 传 Tela 专用参数。插件把这些键映射到请求体顶层字段，或 `options: ["key=value"]`。

常用键：

| 键 | 去向 | 说明 |
| --- | --- | --- |
| `refmod` | `options` | 参考调制，例如 `dama:1.0:1` |
| `remake` | 顶层 | 非空且不是 `off` / `none` / `0` / `false` 时，参考视频排在参考图之前 |
| `window_frames` | 顶层 | 滑窗帧数 |
| `window_overlap` / `window_blend` / `window_rope` | 顶层 | 滑窗重叠、混合与 RoPE |
| `canvas` / `mask` / `denoise` | `options` | 画布、蒙版、去噪 |
| `frames` | 顶层 `frames` | 显式帧数。未给时由时长换算：`max(5, round(秒 × 24))` |
| `seed` / `audio` / `pins` / `keyframe_until` | 顶层 | 种子、音频、钉点、关键帧截止 |
| `sampler` / `steps` / `cfg` / `crf` / `pix_fmt` | 顶层 | 采样与编码 |
| `options` | 追加到 `options` | 额外的 `"key=value"` 字符串；与上表重复的键会被忽略 |

`shots` / 分镜（storyboard）、`preset`、`quant` **不能**经 HTTP 传给 Tela。写在 `providerOptions.tela` 上或 `options` 数组里的 `shots=`、`storyboard=`、`preset=`、`quant=` 都会被忽略，不会转发。`preset` 和 `quant` 请在启动 `tela serve` 时用启动参数设置。分镜 / `shots` 需要以后的 HTTP 支持。

`reset`、`device`、`models`、`spill_dir`、`ram_budget` 同样会被丢弃。上述拒绝键不区分大小写，不会发给 Tela。

参考数量上限：图片 9、视频 16、音频 16。首尾帧由请求里的参考角色映射为 `first_frame` / `last_frame`。

成功的视频会在 Tela 上保留产物，直到 Tela 自己的保留期限。BeefTV 下载的是内容 URL（`/v1/videos/{id}/content`）；插件在成功时**不会**对任务执行 `DELETE`。

## 开发

在 BeefTV 仓库根目录：

```bash
node --test plugin-packages/beeftv-plugin-tela/test/*.test.mjs
beeftv plugin validate ./plugin-packages/beeftv-plugin-tela
```
