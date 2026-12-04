import { expect, mock, test } from "bun:test";

const generated: string[] = [];
const referenceKeys: { prompt: string; keys: string[] }[] = [];
mock.module("@/services/api/generation-task", () => ({
    isGenerationTaskCancelled: () => false,
    runBackendGenerationTask: async (input: { prompt: string; referenceImages?: { storageKey?: string }[] }) => {
        generated.push(input.prompt);
        referenceKeys.push({ prompt: input.prompt, keys: (input.referenceImages || []).flatMap((item) => item.storageKey ? [item.storageKey] : []) });
        if (input.prompt.includes("伞沿")) throw new Error("这一镜失败");
        if (input.prompt.includes("没有成片")) return { video: {} };
        if (input.prompt.includes("只有存储键")) return { video: { storageKey: "video:key-only", lastFrame: { storageKey: "frame:key-only" } } };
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

test("没有地址、数据地址和存储键的结果会停下，下一场不提交", async () => {
    const piece = sampleForRun();
    piece.scenes[0].shots[0] = { ...piece.scenes[0].shots[0], picture: "没有成片" };
    piece.scenes[0].shots[1] = { ...piece.scenes[0].shots[1], picture: "不该提交的下一镜" };
    piece.scenes[0].shots[2] = { ...piece.scenes[0].shots[2], picture: "也不该提交" };
    piece.scenes[1].shots[0] = { ...piece.scenes[1].shots[0], picture: "下一场不该提交" };
    const updates: Awaited<ReturnType<typeof runStoryboardPiece>>[] = [];
    await expect(runStoryboardPiece(piece, { videoModel: "channel::video" } as never, {
        assemble: async (current) => current,
        onPiece: (next) => updates.push(next),
    })).rejects.toThrow("这一镜没有视频");
    expect(generated.some((prompt) => prompt.includes("不该提交的下一镜"))).toBe(false);
    expect(generated.some((prompt) => prompt.includes("下一场不该提交"))).toBe(false);
    expect(updates.some((item) => item.scenes[0].shots[0].status === "failed")).toBe(true);
});

test("只有存储键的视频算完成，尾帧存储键留给下一镜", async () => {
    const piece = sampleForRun();
    piece.scenes[0].shots[0] = { ...piece.scenes[0].shots[0], picture: "只有存储键" };
    piece.scenes[0].shots[1] = { ...piece.scenes[0].shots[1], picture: "接上存储键", continuity: true };
    piece.scenes[0].shots[2] = { ...piece.scenes[0].shots[2], picture: "存储键之后" };
    piece.scenes[1].shots[0] = { ...piece.scenes[1].shots[0], picture: "另一场存储键" };
    const result = await runStoryboardPiece(piece, { videoModel: "channel::video" } as never, { assemble: async (current) => current });
    const first = result.scenes[0].shots[0];
    expect(first.status).toBe("generated");
    expect(first.videoUrl).toBeUndefined();
    expect(first.videoStorageKey).toBe("video:key-only");
    expect(first.lastFrameStorageKey).toBe("frame:key-only");
    expect(generated.some((prompt) => prompt.includes("接上存储键") && prompt.includes("上一段结尾画面"))).toBe(true);
    expect(referenceKeys.find((item) => item.prompt.includes("接上存储键"))?.keys).toContain("frame:key-only");
});
