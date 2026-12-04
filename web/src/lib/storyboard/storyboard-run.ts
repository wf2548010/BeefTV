import { isGenerationTaskCancelled, runBackendGenerationTask } from "@/services/api/generation-task";
import { exportTimelineToMp4 } from "@/lib/timeline/timeline-export";
import { uploadMediaFile } from "@/services/file-storage";
import type { AiConfig } from "@/stores/use-config-store";
import type { ReferenceImage } from "@/types/image";
import type { ReferenceAudio } from "@/types/media";
import { patchStoryboardShot, planStoryboardJobs, type StoryboardJob, type StoryboardMedia, type StoryboardPiece } from "./storyboard-desk";
import { storyboardFilmProject } from "./storyboard-film";

export type StoryboardTaskDraft = {
    mode: "video";
    prompt: string;
    model: string;
    size: string;
    videoSeconds: string;
    videoReturnLastFrame: "true";
    videoGenerateAudio: "true" | "false";
    operation: StoryboardJob["operation"];
    imageIds: string[];
    audioIds: string[];
    startFrameId?: string;
    endFrameId?: string;
};

function mediaImage(media: StoryboardMedia): ReferenceImage {
    return {
        id: media.id,
        name: media.name,
        type: "image/png",
        dataUrl: media.url?.startsWith("data:") ? media.url : "",
        url: media.url,
        storageKey: media.storageKey,
    };
}

function mediaAudio(media: StoryboardMedia): ReferenceAudio {
    return { id: media.id, name: media.name, type: "audio/wav", url: media.url || "", storageKey: media.storageKey };
}

export function storyboardTaskDraft(job: StoryboardJob): StoryboardTaskDraft {
    const frames = job.operation === "image_to_video" ? [job.firstFrame, job.lastFrame].filter((item): item is StoryboardMedia => Boolean(item)) : job.images;
    return {
        mode: "video",
        prompt: job.prompt,
        model: job.model,
        size: job.size,
        videoSeconds: String(job.seconds),
        videoReturnLastFrame: "true",
        videoGenerateAudio: job.audioMode === "mute" ? "false" : "true",
        operation: job.operation,
        imageIds: frames.map((item) => item.id),
        audioIds: job.voices.map((item) => item.id),
        ...(job.firstFrame ? { startFrameId: job.firstFrame.id } : {}),
        ...(job.lastFrame ? { endFrameId: job.lastFrame.id } : {}),
    };
}

export async function assembleStoryboardFilm(piece: StoryboardPiece, signal?: AbortSignal): Promise<StoryboardPiece> {
    const project = storyboardFilmProject(piece);
    if (!project) return piece;
    const size = project.timeline.output;
    const blob = await exportTimelineToMp4(project.timeline, project.sources, {
        signal,
        context: { width: size?.width, height: size?.height, burnSubtitles: false },
    });
    const uploaded = await uploadMediaFile(blob, "video");
    return { ...piece, filmUrl: uploaded.url, filmStorageKey: uploaded.storageKey, filmStatus: "ready" };
}

export async function runStoryboardPiece(piece: StoryboardPiece, config: AiConfig, options: { signal?: AbortSignal; onPiece?: (piece: StoryboardPiece) => void; assemble?: (piece: StoryboardPiece) => Promise<StoryboardPiece> } = {}) {
    const model = piece.model || config.videoModel;
    if (!model) throw new Error("请先选择视频模型。");
    const ids = planStoryboardJobs({ ...piece, model }).map((job) => job.shotId);
    let current = { ...piece, model };
    for (const shotId of ids) {
        const job = planStoryboardJobs(current).find((item) => item.shotId === shotId);
        if (!job) continue;
        current = patchStoryboardShot(current, shotId, { status: "running" });
        options.onPiece?.(current);
        const draft = storyboardTaskDraft(job);
        const frames = job.operation === "image_to_video" ? [job.firstFrame, job.lastFrame].filter((item): item is StoryboardMedia => Boolean(item)) : job.images;
        let result;
        try {
            result = await runBackendGenerationTask({
                mode: "video",
                prompt: draft.prompt,
                config: { ...config, model: draft.model, size: draft.size, videoSeconds: draft.videoSeconds, videoReturnLastFrame: draft.videoReturnLastFrame, videoGenerateAudio: draft.videoGenerateAudio },
                referenceImages: frames.map(mediaImage),
                referenceAudios: job.voices.map(mediaAudio),
                metadata: {
                    source: "storyboard-desk",
                    shotId,
                    videoEditOperation: draft.operation,
                    ...(draft.startFrameId ? { videoStartFrameNodeId: draft.startFrameId } : {}),
                    ...(draft.endFrameId ? { videoEndFrameNodeId: draft.endFrameId } : {}),
                },
                signal: options.signal,
            });
        } catch (error) {
            if (!isGenerationTaskCancelled(error, options.signal)) {
                current = patchStoryboardShot(current, shotId, { status: "failed" });
                options.onPiece?.(current);
            }
            throw error;
        }
        const video = result.video;
        const videoUrl = video?.url || video?.dataUrl;
        const videoStorageKey = video?.storageKey;
        const lastFrameUrl = video?.lastFrame?.url || video?.lastFrame?.dataUrl;
        const lastFrameStorageKey = video?.lastFrame?.storageKey;
        if (!videoUrl && !videoStorageKey) {
            const error = new Error("这一镜没有视频");
            if (!isGenerationTaskCancelled(error, options.signal)) {
                current = patchStoryboardShot(current, shotId, { status: "failed" });
                options.onPiece?.(current);
            }
            throw error;
        }
        current = patchStoryboardShot(current, shotId, {
            status: "generated",
            videoUrl,
            videoStorageKey,
            lastFrameUrl,
            lastFrameStorageKey,
        });
        options.onPiece?.(current);
    }
    const assemble = options.assemble || ((next: StoryboardPiece) => assembleStoryboardFilm(next, options.signal));
    if (storyboardFilmProject(current)) {
        try {
            current = await assemble(current);
            options.onPiece?.(current);
        } catch (error) {
            if (!isGenerationTaskCancelled(error, options.signal)) {
                current = { ...current, filmStatus: "failed" };
                options.onPiece?.(current);
            }
            throw error;
        }
    }
    return current;
}
