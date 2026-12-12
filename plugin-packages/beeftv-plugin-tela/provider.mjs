import { submitImage } from "./lib/image.mjs";
import { queryVideo, submitVideo } from "./lib/video.mjs";
import { listModels, fetchHealth } from "./lib/http.mjs";

export async function submit(request, ctx) {
  const health = await fetchHealth(ctx);
  if (!health.ok) return { status: "failed", message: health.message };
  const videos = request.videos;
  const hasVideos = Array.isArray(videos) ? videos.length > 0 : Boolean(videos);
  const capability = request.capability || (hasVideos || request.duration || request.operation?.includes("video") ? "video" : "image");
  if (capability === "video") return submitVideo(request, ctx);
  return submitImage(request, ctx);
}

export async function query(taskId, request, ctx) {
  return queryVideo(taskId, request, ctx);
}

export async function models(ctx) {
  return listModels(ctx);
}
