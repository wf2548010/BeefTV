import { normalizeBaseUrl } from "./base-url.mjs";
import { telaFetch } from "./http.mjs";
import { buildTelaVideoFields } from "./options.mjs";

const UNREACHABLE = "无法连接 Tela，请确认已启动 tela serve，并检查地址与防火墙设置。";
const VIDEO_FAILED = "视频生成失败，请检查模型、提示词与参数后重试。";

const LOCAL_MESSAGES = new Set([
  "缺少可用的参考素材内容",
  "参考图最多 9 张，请减少后重试",
  "参考视频最多 16 条，请减少后重试",
  "参考音频最多 16 条，请减少后重试",
]);

function containsAddress(text) {
  return /https?:\/\//i.test(text) || /\b\d{1,3}(?:\.\d{1,3}){3}\b/.test(text) || /:\d{2,5}\b/.test(text);
}

function failureText(detail) {
  const text = String(detail || "").trim();
  if (!text || containsAddress(text)) return VIDEO_FAILED;
  return `视频生成失败：${text}`;
}

async function errorDetail(response) {
  try {
    const body = await response.json();
    const message = body?.error?.message ?? body?.message;
    return typeof message === "string" ? message : "";
  } catch {
    return "";
  }
}

function failed(taskId, detail) {
  const state = { status: "failed", message: failureText(detail) };
  if (taskId) state.taskId = taskId;
  return state;
}

function localFailure(err) {
  const message = err instanceof Error ? err.message : "";
  if (LOCAL_MESSAGES.has(message) && !containsAddress(message)) {
    return { status: "failed", message };
  }
  return { status: "failed", message: VIDEO_FAILED };
}

function videoPath(taskId) {
  return `/v1/videos/${encodeURIComponent(taskId)}`;
}

function contentUrl(ctx, taskId) {
  return `${normalizeBaseUrl(ctx?.config?.baseUrl)}${videoPath(taskId)}/content`;
}

function reasonOf(payload) {
  const message = payload?.error?.message ?? payload?.message;
  return typeof message === "string" ? message : "";
}

export async function submitVideo(request, ctx) {
  let body;
  try {
    body = buildTelaVideoFields(request);
  } catch (err) {
    return localFailure(err);
  }

  let response;
  try {
    response = await telaFetch(ctx, "/v1/videos", { method: "POST", body: JSON.stringify(body) });
  } catch {
    return { status: "failed", message: UNREACHABLE };
  }
  if (!response?.ok) return failed(undefined, await errorDetail(response));

  let payload;
  try {
    payload = await response.json();
  } catch {
    return { status: "failed", message: VIDEO_FAILED };
  }
  const taskId = typeof payload?.id === "string" ? payload.id.trim() : "";
  if (!taskId) return { status: "failed", message: VIDEO_FAILED };
  if (payload.status === "failed") return failed(taskId, reasonOf(payload));
  return { taskId, status: "processing" };
}

async function bestEffortDelete(ctx, taskId) {
  try {
    await telaFetch(ctx, videoPath(taskId), { method: "DELETE" });
  } catch {
    // Completed videos are already addressable; a cleanup failure must not fail the task.
  }
}

export async function queryVideo(taskId, _request, ctx) {
  let response;
  try {
    response = await telaFetch(ctx, videoPath(taskId));
  } catch {
    return { taskId, status: "failed", message: UNREACHABLE };
  }
  if (!response?.ok) return failed(taskId, await errorDetail(response));

  let payload;
  try {
    payload = await response.json();
  } catch {
    return failed(taskId, "");
  }

  if (payload?.status === "queued" || payload?.status === "in_progress") {
    return { taskId, status: "processing" };
  }
  if (payload?.status === "failed") return failed(taskId, reasonOf(payload));
  if (payload?.status !== "completed") return { taskId, status: "processing" };

  let content;
  try {
    content = await telaFetch(ctx, `${videoPath(taskId)}/content`, {
      headers: { Accept: "video/mp4, */*" },
    });
  } catch {
    return { taskId, status: "failed", message: UNREACHABLE };
  }
  if (!content?.ok) return failed(taskId, await errorDetail(content));

  await bestEffortDelete(ctx, taskId);
  return {
    taskId,
    status: "succeeded",
    result: { videos: [{ url: contentUrl(ctx, taskId) }] },
  };
}
