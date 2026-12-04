import { describe, expect, test } from "bun:test";
import { storyboardFilmProject } from "@/lib/storyboard/storyboard-film";
import { storyboardTaskDraft } from "@/lib/storyboard/storyboard-run";
import {
    addStoryboardCast,
    addStoryboardScene,
    addStoryboardShot,
    createStoryboardPiece,
    loadStoryboardPiece,
    patchStoryboardShot,
    planStoryboardJobs,
    readStoryboardPiece,
    removeStoryboardShot,
    reviseStoryboardSettings,
    reviseStoryboardShot,
    saveStoryboardPiece,
    selectStoryboardShot,
    storyboardEditor,
    storyboardExtraRoom,
    storyboardFilmNote,
    storyboardSceneCards,
    storyboardSummary,
    STORYBOARD_REFERENCE_CAP,
    type StoryboardPiece,
} from "@/lib/storyboard/storyboard-desk";

function samplePiece(): StoryboardPiece {
    return {
        title: "雨夜重逢",
        mode: "reference",
        aspect: "16:9",
        model: "",
        audioMode: "generate",
        commonPrompt: "人物与场景在各段保持一致。",
        cast: [
            { id: "c-lin", name: "林夏" },
            { id: "c-chen", name: "陈屿" },
        ],
        scenes: [
            {
                id: "street",
                place: "雨夜街道",
                tag: "外 · 夜 · 林夏",
                shots: [
                    { id: "s1", title: "撑伞入画", picture: "林夏撑黑伞从画面左侧走进雨夜街道。", dialogue: "", seconds: 5, run: true, continuity: false, status: "idle" },
                    { id: "s2", title: "路灯下回头", picture: "她停在路灯下，回头看向来路。", dialogue: "", seconds: 5, run: true, continuity: true, status: "idle" },
                    { id: "s3", title: "伞沿特写", picture: "镜头推近伞沿。", dialogue: "", seconds: 5, run: false, continuity: true, status: "idle" },
                ],
            },
            {
                id: "hall",
                place: "别墅客厅",
                tag: "内 · 夜",
                shots: [
                    { id: "h1", title: "推门而入", picture: "林夏推开别墅门。", dialogue: "", seconds: 5, run: true, continuity: false, status: "idle" },
                    { id: "h2", title: "对坐", picture: "两人在沙发对坐。", dialogue: "", seconds: 7, run: true, continuity: true, status: "idle" },
                ],
            },
            {
                id: "alley",
                place: "巷口",
                tag: "外 · 夜 · 林夏",
                shots: [
                    { id: "a1", title: "巷口等候", picture: "林夏站在巷口。", dialogue: "", seconds: 5, run: true, continuity: false, status: "idle" },
                    { id: "a2", title: "伞收起", picture: "她把伞收拢。", dialogue: "", seconds: 5, run: true, continuity: true, status: "idle" },
                ],
            },
        ],
        selected: { sceneId: "street", shotId: "s2" },
    };
}

describe("分镜导演台", () => {
    test("首次进入是空白成片，场次和人物都要自己加", () => {
        const piece = createStoryboardPiece();
        expect(piece.title).toBe("");
        expect(piece.commonPrompt).toBe("");
        expect(piece.cast).toEqual([]);
        expect(piece.scenes).toEqual([]);
        expect(storyboardSummary(piece).label).toBe("00:00 – 00:00 · 0 场 · 0 段");
        expect(storyboardEditor(piece)).toBeUndefined();
        const scene = addStoryboardScene(piece);
        expect(storyboardSummary(scene).label).toBe("00:00 – 00:05 · 1 场 · 1 段");
        expect(storyboardEditor(scene)?.continuityLabel).toBe("开场");
        expect(storyboardEditor(scene)?.picture).toBe("");
    });

    test("一段可以带上 9 张参考图，接戏帧仍占最后一个位置", () => {
        expect(STORYBOARD_REFERENCE_CAP).toBe(9);
        const extras = Array.from({ length: 10 }, (_, index) => ({ id: `extra-${index}`, name: `参考 ${index}`, url: `https://example.com/extra-${index}.png` }));
        const piece = patchStoryboardShot(samplePiece(), "s2", { extras });
        const ready = patchStoryboardShot(piece, "s1", { lastFrameUrl: "https://example.com/prev.png" });
        const joined = planStoryboardJobs(ready).find((job) => job.shotId === "s2");
        expect(joined?.images).toHaveLength(9);
        expect(joined?.images.at(-1)?.url).toBe("https://example.com/prev.png");
        expect(joined?.images.filter((image) => image.url?.includes("/extra-"))).toHaveLength(8);
    });

    test("默认成片按场次计时，未勾选的段仍占时长", () => {
        const piece = samplePiece();
        const summary = storyboardSummary(piece);
        expect(summary.label).toBe("00:00 – 00:37 · 3 场 · 7 段");
        expect(summary.runCount).toBe(7);
        const cards = storyboardSceneCards(piece);
        expect(cards.map((scene) => scene.time)).toEqual(["00:00 – 00:15", "00:15 – 00:27", "00:27 – 00:37"]);
        expect(cards[0].handoff).toBe("");
        expect(cards[1].handoff).toBe("上一场停在「伞沿特写」");
        expect(cards[2].handoff).toBe("上一场停在「对坐」");
        expect(cards[0].queued).toBe(3);
        expect(cards[0].shots[2].runLabel).toBe("待生成");
        expect(cards[0].shots[1].len).toBe("00:05 · 5 秒");
    });

    test("改时长后，后面的场和总时长一起后移", () => {
        const piece = patchStoryboardShot(samplePiece(), "s2", { seconds: 10 });
        expect(storyboardSummary(piece).label).toBe("00:00 – 00:42 · 3 场 · 7 段");
        expect(storyboardSceneCards(piece)[1].time).toBe("00:20 – 00:32");
    });

    test("一场的第一段只能是开场，后一段才能接上一段", () => {
        const piece = samplePiece();
        const opening = storyboardEditor(selectStoryboardShot(piece, "street", "s1"));
        expect(opening.continuityEnabled).toBe(false);
        expect(opening.continuityLabel).toBe("开场");
        const joined = storyboardEditor(piece);
        expect(joined.shotId).toBe("s2");
        expect(joined.continuityEnabled).toBe(true);
        expect(joined.continuityLabel).toBe("接上一段");
        const forced = patchStoryboardShot(piece, "s1", { continuity: true });
        expect(forced.scenes[0].shots[0].continuity).toBe(false);
        expect(storyboardEditor(selectStoryboardShot(forced, "street", "s1")).continuityEnabled).toBe(false);
    });

    test("加一段和加一场后，新场的第一段仍是开场", () => {
        const withShot = addStoryboardShot(samplePiece(), "street");
        expect(storyboardSceneCards(withShot)[0].shots).toHaveLength(4);
        expect(storyboardEditor(withShot).continuityLabel).toBe("接上一段");
        const withScene = addStoryboardScene(samplePiece());
        expect(storyboardSummary(withScene).label).toContain("4 场");
        expect(storyboardEditor(withScene).continuityLabel).toBe("开场");
        expect(storyboardSceneCards(withScene).at(-1)?.place).toBe("新的一场");
    });

    test("删除一段后重新编号，删光一场则去掉该场", () => {
        const removed = removeStoryboardShot(samplePiece(), "s2");
        expect(storyboardSceneCards(removed)[0].shots.map((shot) => shot.ord)).toEqual(["01", "02"]);
        expect(storyboardEditor(removed).shotId).not.toBe("s2");
        const only = removeStoryboardShot(removeStoryboardShot(samplePiece(), "h2"), "h1");
        expect(storyboardSceneCards(only).map((scene) => scene.place)).toEqual(["雨夜街道", "巷口"]);
    });

    test("参考图模式规划有画面的段，每段参考图不超过上限，接戏帧优先保留", () => {
        let piece = samplePiece();
        piece = addStoryboardCast(piece, "路人甲");
        piece = addStoryboardCast(piece, "路人乙");
        const pictures = ["林夏", "陈屿", "路人甲", "路人乙"].map((name, index) => ({
            id: `pic-${index}`,
            name,
            url: `https://example.com/${index}.png`,
        }));
        piece = {
            ...piece,
            cast: piece.cast.map((person, index) => ({ ...person, picture: pictures[index] })),
        };
        piece = patchStoryboardShot(piece, "s1", { lastFrameUrl: "https://example.com/prev.png" });
        const jobs = planStoryboardJobs(piece);
        expect(jobs.map((job) => job.shotId)).toEqual(["s1", "s2", "s3", "h1", "h2", "a1", "a2"]);
        const joined = jobs.find((job) => job.shotId === "s2");
        expect(joined?.images.length).toBeLessThanOrEqual(STORYBOARD_REFERENCE_CAP);
        expect(joined?.images.at(-1)?.url).toBe("https://example.com/prev.png");
        expect(joined?.prompt).toContain("上一段结尾画面");
        expect(joined?.operation).toBe("reference_to_video");
        const nextScene = jobs.find((job) => job.shotId === "h1");
        expect(nextScene?.images.some((image) => image.url === "https://example.com/prev.png")).toBe(false);
        expect(nextScene?.prompt).not.toContain("上一段结尾画面");
    });

    test("首尾帧模式使用本段首尾帧，没有首帧时才借用上一段结尾", () => {
        const piece = patchStoryboardShot(
            { ...samplePiece(), mode: "frames" },
            "s2",
            { start: { id: "start", name: "路灯", url: "https://example.com/start.png" }, end: { id: "end", name: "回头", url: "https://example.com/end.png" } },
        );
        const job = planStoryboardJobs(piece).find((item) => item.shotId === "s2");
        expect(job?.operation).toBe("image_to_video");
        expect(job?.images).toEqual([]);
        expect(job?.firstFrame?.url).toBe("https://example.com/start.png");
        expect(job?.lastFrame?.url).toBe("https://example.com/end.png");
        expect(job?.size).toBe("960x544");
    });

    test("对白才带人物音色，画面里的人名不挂音色", () => {
        const spoken = patchStoryboardShot(samplePiece(), "s2", { dialogue: "林夏：「你来了。」", picture: "她停在路灯下。" });
        const withVoice = {
            ...spoken,
            cast: spoken.cast.map((person) => person.name === "林夏" ? { ...person, voice: { id: "voice", name: "林夏", url: "https://example.com/lin.wav" } } : person),
        };
        const job = planStoryboardJobs(withVoice).find((item) => item.shotId === "s2");
        expect(job?.voices.map((voice) => voice.name)).toEqual(["林夏"]);
        expect(job?.prompt).toContain("她停在路灯下。");
        expect(job?.prompt).toContain("林夏：「你来了。」");
        const namedOnlyInPicture = patchStoryboardShot(withVoice, "s1", { picture: "林夏撑伞。", dialogue: "" });
        expect(planStoryboardJobs(namedOnlyInPicture).find((item) => item.shotId === "s1")?.voices).toEqual([]);
        expect(() => planStoryboardJobs({ ...withVoice, audioMode: "source", cast: spoken.cast })).toThrow("请先给人物挂上音色。");
    });

    test("没有画面的镜不生成，勾选与否不影响", () => {
        const piece = patchStoryboardShot(samplePiece(), "s3", { picture: "", run: true });
        expect(planStoryboardJobs(piece).some((job) => job.shotId === "s3")).toBe(false);
        expect(storyboardSceneCards(piece)[0].shots[2].runLabel).toBe("缺少画面");
        const silent = piece.scenes.reduce((current, scene) => scene.shots.reduce((next, shot) => patchStoryboardShot(next, shot.id, { run: false }), current), piece);
        expect(planStoryboardJobs(silent).map((job) => job.shotId)).toEqual(["s1", "s2", "h1", "h2", "a1", "a2"]);
        const emptied = silent.scenes.reduce((current, scene) => scene.shots.reduce((next, shot) => patchStoryboardShot(next, shot.id, { picture: "" }), current), silent);
        expect(() => planStoryboardJobs(emptied)).toThrow("请先写画面。");
        const finished = samplePiece().scenes.reduce((current, scene) => scene.shots.reduce((next, shot) => patchStoryboardShot(next, shot.id, { status: "generated", videoUrl: "https://example.com/ready.mp4" }), current), samplePiece());
        expect(planStoryboardJobs(finished)).toEqual([]);
    });

    test("已经完成的镜不会再次进入任务", () => {
        const done = patchStoryboardShot(samplePiece(), "s1", { status: "generated", videoUrl: "https://example.com/s1.mp4" });
        expect(planStoryboardJobs(done).some((job) => job.shotId === "s1")).toBe(false);
    });

    test("接戏时参考图要给尾帧留一格", () => {
        const piece = samplePiece();
        expect(storyboardExtraRoom(piece, "s1")).toBe(9);
        const joined = patchStoryboardShot(piece, "s2", { continuity: true });
        expect(storyboardExtraRoom(joined, "s2")).toBe(8);
    });

    test("坏数据退回空作品", () => {
        expect(readStoryboardPiece(null).title).toBe("");
        expect(readStoryboardPiece(null).scenes).toEqual([]);
        expect(readStoryboardPiece({ title: "  旧稿  ", mode: "nope", aspect: "9:16" }).title).toBe("旧稿");
        expect(readStoryboardPiece({ title: "  旧稿  ", aspect: "9:16" }).aspect).toBe("9:16");
    });

    test("成片可以经存储往返", () => {
        const memory = new Map<string, string>();
        const storage = {
            getItem: (key: string) => memory.get(key) ?? null,
            setItem: (key: string, value: string) => { memory.set(key, value); },
        };
        const piece = patchStoryboardShot(samplePiece(), "s2", { title: "回头" });
        saveStoryboardPiece(piece, storage);
        expect(loadStoryboardPiece(storage).scenes[0].shots[1].title).toBe("回头");
        expect(loadStoryboardPiece({ getItem: () => "{", setItem: () => undefined }).scenes).toEqual([]);
    });

    test("生成请求使用成片所选模型，并把接戏需要的尾帧要回来", () => {
        const job = planStoryboardJobs({ ...samplePiece(), model: "channel::video" })[0];
        const draft = storyboardTaskDraft(job);
        expect(draft.mode).toBe("video");
        expect(draft.model).toBe("channel::video");
        expect(draft.videoSeconds).toBe("5");
        expect(draft.videoReturnLastFrame).toBe("true");
        expect(draft.operation).toBe("reference_to_video");
        expect(draft.videoGenerateAudio).toBe("false");
    });

    test("旧剧本的 prompt 读成画面，对白为空", () => {
        const piece = readStoryboardPiece({
            title: "旧稿",
            scenes: [{ id: "s", place: "街道", shots: [{ id: "a", title: "入画", prompt: "林夏撑伞。", dialogue: "" }] }],
        });
        expect(piece.scenes[0].shots[0].picture).toBe("林夏撑伞。");
        expect(piece.scenes[0].shots[0].dialogue).toBe("");
        const memory = new Map<string, string>();
        memory.set("beeftv.storyboard-desk.v2", JSON.stringify({ title: "旧稿", scenes: [{ id: "s", place: "街道", shots: [{ id: "a", prompt: "旧画面" }] }] }));
        const storage = { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => { memory.set(key, value); } };
        expect(loadStoryboardPiece(storage).scenes[0].shots[0].picture).toBe("旧画面");
        expect(memory.has("beeftv.storyboard-desk.v3")).toBe(true);
        expect(JSON.parse(memory.get("beeftv.storyboard-desk.v2") || "{}").scenes[0].shots[0].prompt).toBe("旧画面");
    });

    test("删除一段会清掉成片，并清掉后面还在接戏的镜头", () => {
        const filmed = {
            ...samplePiece(),
            filmUrl: "https://example.com/film.mp4",
            filmStorageKey: "video:film",
            filmStatus: "ready" as const,
        };
        const withVideo = ["s1", "s2", "s3", "h1"].reduce((current, id) => patchStoryboardShot(current, id, {
            status: "generated",
            videoUrl: `https://example.com/${id}.mp4`,
            videoStorageKey: `video:${id}`,
            lastFrameUrl: `https://example.com/${id}-last.png`,
        }), filmed);
        const removed = removeStoryboardShot(withVideo, "s1");
        expect(removed.filmUrl).toBeUndefined();
        expect(removed.filmStorageKey).toBeUndefined();
        expect(removed.filmStatus).toBe("idle");
        expect(removed.scenes[0].shots.map((shot) => shot.videoUrl)).toEqual([undefined, undefined]);
        expect(removed.scenes[0].shots[0].status).toBe("idle");
        expect(removed.scenes[0].shots[0].videoStorageKey).toBeUndefined();
        expect(removed.scenes[0].shots[0].lastFrameUrl).toBeUndefined();
        expect(removed.scenes[1].shots[0].videoUrl).toBe("https://example.com/h1.mp4");
        const opened = removeStoryboardShot(patchStoryboardShot(withVideo, "s3", { continuity: false }), "s1");
        expect(opened.scenes[0].shots[0].videoUrl).toBeUndefined();
        expect(opened.scenes[0].shots[1].id).toBe("s3");
        expect(opened.scenes[0].shots[1].videoUrl).toBe("https://example.com/s3.mp4");
        expect(opened.filmUrl).toBeUndefined();
    });

    test("改画面会清掉这一镜、同场后续接戏镜和成片", () => {
        const filmed = {
            ...samplePiece(),
            filmUrl: "https://example.com/film.mp4",
            filmStatus: "ready" as const,
        };
        const withVideo = ["s1", "s2", "s3"].reduce((current, id) => patchStoryboardShot(current, id, {
            status: "generated",
            videoUrl: `https://example.com/${id}.mp4`,
            lastFrameUrl: `https://example.com/${id}-last.png`,
        }), filmed);
        const revised = reviseStoryboardShot(withVideo, "s2", { picture: "她加快脚步。" });
        expect(revised.scenes[0].shots[0].videoUrl).toBe("https://example.com/s1.mp4");
        expect(revised.scenes[0].shots[1].videoUrl).toBeUndefined();
        expect(revised.scenes[0].shots[1].status).toBe("idle");
        expect(revised.scenes[0].shots[2].videoUrl).toBeUndefined();
        expect(revised.filmUrl).toBeUndefined();
        const renamed = reviseStoryboardShot(withVideo, "s2", { title: "回头" });
        expect(renamed.scenes[0].shots[1].videoUrl).toBe("https://example.com/s2.mp4");
        expect(renamed.filmUrl).toBe("https://example.com/film.mp4");
        const reopened = reviseStoryboardShot(patchStoryboardShot(withVideo, "s3", { continuity: false }), "s1", { picture: "换一个起幅。" });
        expect(reopened.scenes[0].shots[2].videoUrl).toBe("https://example.com/s3.mp4");
    });

    test("改模型会清掉全部镜头和成片，改片名不会", () => {
        const filmed = patchStoryboardShot({ ...samplePiece(), filmUrl: "https://example.com/film.mp4", filmStatus: "ready" }, "s1", { status: "generated", videoUrl: "https://example.com/s1.mp4" });
        expect(reviseStoryboardSettings(filmed, { model: "channel::other" }).scenes[0].shots[0].videoUrl).toBeUndefined();
        expect({ ...filmed, title: "新名字" }.scenes[0].shots[0].videoUrl).toBe("https://example.com/s1.mp4");
        expect(storyboardFilmNote(patchStoryboardShot(filmed, "s2", { status: "failed" }))).toBe("停在「路灯下回头」");
        expect(storyboardFilmNote({ ...filmed, filmUrl: undefined, filmStatus: "failed" })).toBe("拼接失败");
    });
});

test("成片时间线按剧本顺序首尾相接，未完成时不产生", () => {
    expect(storyboardFilmProject(samplePiece())).toBeUndefined();
    const ready = samplePiece().scenes.reduce((current, scene) => scene.shots.reduce((next, shot) => patchStoryboardShot(next, shot.id, {
        status: "generated",
        videoUrl: `https://example.com/${shot.id}.mp4`,
        videoStorageKey: `video:${shot.id}`,
    }), current), samplePiece());
    const film = storyboardFilmProject(ready);
    expect(film?.timeline.clips.map((clip) => clip.nodeId)).toEqual(["s1", "s2", "s3", "h1", "h2", "a1", "a2"]);
    expect(film?.timeline.clips.map((clip) => clip.startMs)).toEqual([0, 5000, 10000, 15000, 20000, 27000, 32000]);
    expect(film?.timeline.durationMs).toBe(37000);
    expect(film?.timeline.output).toEqual({ width: 960, height: 544, burnSubtitles: false });
    expect(film?.sources.map((source) => source.storageKey)).toEqual(["video:s1", "video:s2", "video:s3", "video:h1", "video:h2", "video:a1", "video:a2"]);
});
