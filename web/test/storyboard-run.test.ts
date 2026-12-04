import { expect, mock, test } from "bun:test";

const generated: string[] = [];
mock.module("@/services/api/generation-task", () => ({
    isGenerationTaskCancelled: () => false,
    runBackendGenerationTask: async (input: { prompt: string }) => {
        generated.push(input.prompt);
        if (input.prompt.includes("伞沿")) throw new Error("这一镜失败");
        return { video: { url: "https://example.com/shot.mp4", storageKey: "video:shot", lastFrame: { url: "https://example.com/last.png" } } };
    },
}));

const { runStoryboardPiece } = await import("@/lib/storyboard/storyboard-run");
const { sampleForRun } = await import("./storyboard-run-fixture");

test("失败的镜停下，后面的镜不在同一次里运行", async () => {
    const piece = sampleForRun();
    await expect(runStoryboardPiece(piece, { videoModel: "channel::video" } as never, { assemble: async (current) => current })).rejects.toThrow("这一镜失败");
    expect(generated.some((prompt) => prompt.includes("推开别墅门"))).toBe(false);
});
