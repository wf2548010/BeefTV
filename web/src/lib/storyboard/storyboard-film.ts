import type { TimelineProject } from "@/types/timeline";
import type { TimelineRenderSource } from "@/lib/timeline/timeline-to-ffmpeg";
import type { StoryboardPiece } from "./storyboard-desk";

const SIZES = { "16:9": { width: 960, height: 544 }, "9:16": { width: 544, height: 960 } };

export function storyboardFilmProject(piece: StoryboardPiece): { timeline: TimelineProject; sources: TimelineRenderSource[] } | undefined {
    const shots = piece.scenes.flatMap((scene) => scene.shots).filter((shot) => shot.picture.trim());
    if (!shots.length || shots.some((shot) => shot.status !== "generated" || (!shot.videoUrl && !shot.videoStorageKey))) return undefined;
    let cursor = 0;
    const clips = shots.map((shot) => {
        const durationMs = shot.seconds * 1000;
        const clip = {
            id: shot.id,
            kind: "video" as const,
            nodeId: shot.id,
            trackId: "video",
            startMs: cursor,
            durationMs,
            sourceStartMs: 0,
            sourceDurationMs: durationMs,
            title: shot.title,
            directMedia: { id: shot.id, kind: "video" as const, title: shot.title, url: shot.videoUrl, storageKey: shot.videoStorageKey, durationMs, mimeType: "video/mp4" },
        };
        cursor += durationMs;
        return clip;
    });
    const size = SIZES[piece.aspect];
    return {
        timeline: {
            version: 2,
            tracks: [{ id: "video", kind: "video", label: "成片", order: 0 }],
            clips,
            durationMs: cursor,
            output: { width: size.width, height: size.height, burnSubtitles: false },
        },
        sources: shots.map((shot) => ({
            nodeId: shot.id,
            fileName: `${shot.id}.mp4`,
            durationMs: shot.seconds * 1000,
            hasAudio: true,
            url: shot.videoUrl,
            storageKey: shot.videoStorageKey,
        })),
    };
}
