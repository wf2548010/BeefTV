export type StoryboardMode = "reference" | "frames";
export type StoryboardAspect = "16:9" | "9:16";
export type StoryboardSeconds = 5 | 7 | 10 | 15;
export type StoryboardAudioMode = "generate" | "source";

export type StoryboardMedia = {
    id: string;
    name: string;
    url?: string;
    storageKey?: string;
};

export type StoryboardCast = {
    id: string;
    name: string;
    picture?: StoryboardMedia;
    voice?: StoryboardMedia;
};

export type StoryboardShot = {
    id: string;
    title: string;
    picture: string;
    dialogue: string;
    seconds: StoryboardSeconds;
    run: boolean;
    continuity: boolean;
    extra?: StoryboardMedia;
    extras?: StoryboardMedia[];
    start?: StoryboardMedia;
    end?: StoryboardMedia;
    videoUrl?: string;
    videoStorageKey?: string;
    lastFrameUrl?: string;
    lastFrameStorageKey?: string;
    status: "idle" | "running" | "generated" | "failed";
};

export type StoryboardScene = {
    id: string;
    place: string;
    tag: string;
    shots: StoryboardShot[];
};

export type StoryboardPiece = {
    title: string;
    mode: StoryboardMode;
    aspect: StoryboardAspect;
    model: string;
    audioMode: StoryboardAudioMode;
    commonPrompt: string;
    cast: StoryboardCast[];
    scenes: StoryboardScene[];
    selected: { sceneId: string; shotId: string };
    filmUrl?: string;
    filmStorageKey?: string;
    filmStatus?: "idle" | "ready" | "failed";
};

export type StoryboardJob = {
    sceneId: string;
    shotId: string;
    title: string;
    prompt: string;
    seconds: StoryboardSeconds;
    width: number;
    height: number;
    size: string;
    operation: "reference_to_video" | "image_to_video";
    images: StoryboardMedia[];
    firstFrame?: StoryboardMedia;
    lastFrame?: StoryboardMedia;
    voices: StoryboardMedia[];
    audioMode: "generate" | "source" | "mute";
    model: string;
};

export const STORYBOARD_REFERENCE_CAP = 9;
export const STORYBOARD_STORAGE_KEY = "beeftv.storyboard-desk.v3";
const STORYBOARD_STORAGE_KEY_V2 = "beeftv.storyboard-desk.v2";

const PREVIOUS_FRAME_HINT = "是上一段结尾画面，只锁定人物座位、左右、距离和朝向。本段可以换机位。";
const SIZES: Record<StoryboardAspect, { width: number; height: number }> = {
    "16:9": { width: 960, height: 544 },
    "9:16": { width: 544, height: 960 },
};

type StoryboardStorage = {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
};

function shot(partial: Omit<StoryboardShot, "status"> & { status?: StoryboardShot["status"] }): StoryboardShot {
    return { status: "idle", ...partial };
}

export function createStoryboardPiece(): StoryboardPiece {
    return {
        title: "",
        mode: "reference",
        aspect: "16:9",
        model: "",
        audioMode: "generate",
        commonPrompt: "",
        cast: [],
        scenes: [],
        selected: { sceneId: "", shotId: "" },
    };
}

function mediaReady(media?: StoryboardMedia) {
    return Boolean(media?.url || media?.storageKey);
}

function normalizeMedia(raw: unknown): StoryboardMedia | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const media = raw as StoryboardMedia;
    if (!media.name && !media.url && !media.storageKey) return undefined;
    return {
        id: media.id || "media",
        name: media.name || "",
        ...(media.url ? { url: media.url } : {}),
        ...(media.storageKey ? { storageKey: media.storageKey } : {}),
    };
}

function normalizeSeconds(value: unknown): StoryboardSeconds {
    return value === 5 || value === 7 || value === 10 || value === 15 ? value : 5;
}

function normalizeShot(raw: unknown, index: number): StoryboardShot {
    const shotValue = raw && typeof raw === "object" ? raw as Partial<StoryboardShot> : {};
    const legacy = shotValue as Partial<StoryboardShot> & { prompt?: string };
    const picture = shotValue.picture || legacy.prompt || "";
    const dialogue = shotValue.dialogue || "";
    return shot({
        id: shotValue.id || `shot-${index + 1}`,
        title: shotValue.title || `分镜 ${index + 1}`,
        picture,
        dialogue,
        seconds: normalizeSeconds(shotValue.seconds),
        run: shotValue.run !== false,
        continuity: index > 0 && Boolean(shotValue.continuity),
        extras: normalizeExtras(shotValue),
        start: normalizeMedia(shotValue.start),
        end: normalizeMedia(shotValue.end),
        videoUrl: shotValue.videoUrl,
        videoStorageKey: shotValue.videoStorageKey,
        lastFrameUrl: shotValue.lastFrameUrl,
        lastFrameStorageKey: shotValue.lastFrameStorageKey,
        status: shotValue.status === "generated" || shotValue.status === "running" || shotValue.status === "failed" ? shotValue.status : "idle",
    });
}

function normalizeExtras(shotValue: Partial<StoryboardShot>): StoryboardMedia[] {
    const listed = Array.isArray(shotValue.extras) ? shotValue.extras : [];
    return [shotValue.extra, ...listed].flatMap((item) => {
        const media = normalizeMedia(item);
        return media ? [media] : [];
    });
}

function normalizeScene(raw: unknown, index: number): StoryboardScene | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const scene = raw as Partial<StoryboardScene>;
    const shots = Array.isArray(scene.shots) ? scene.shots.map(normalizeShot) : [];
    if (!shots.length) return undefined;
    return {
        id: scene.id || `scene-${index + 1}`,
        place: scene.place?.trim() || "新的一场",
        tag: scene.tag?.trim() || "",
        shots,
    };
}

export function readStoryboardPiece(raw: unknown): StoryboardPiece {
    const base = createStoryboardPiece();
    if (!raw || typeof raw !== "object") return base;
    const value = raw as Partial<StoryboardPiece>;
    const scenes = Array.isArray(value.scenes) ? value.scenes.flatMap((scene, index) => {
        const normalized = normalizeScene(scene, index);
        return normalized ? [normalized] : [];
    }) : base.scenes;
    const selectedScene = scenes.find((scene) => scene.id === value.selected?.sceneId) || scenes[0];
    const selectedShot = selectedScene?.shots.find((item) => item.id === value.selected?.shotId) || selectedScene?.shots[0];
    return {
        title: value.title?.trim() || "",
        mode: value.mode === "frames" ? "frames" : "reference",
        aspect: value.aspect === "9:16" ? "9:16" : "16:9",
        model: typeof value.model === "string" ? value.model : "",
        audioMode: value.audioMode === "source" ? "source" : "generate",
        commonPrompt: typeof value.commonPrompt === "string" ? value.commonPrompt : "",
        cast: Array.isArray(value.cast) ? value.cast.map((item, index) => {
            const person = item as StoryboardCast;
            return {
                id: person.id || `cast-${index + 1}`,
                name: person.name || `人物 ${index + 1}`,
                picture: normalizeMedia(person.picture),
                voice: normalizeMedia(person.voice),
            };
        }) : [],
        scenes,
        selected: selectedScene && selectedShot ? { sceneId: selectedScene.id, shotId: selectedShot.id } : { sceneId: "", shotId: "" },
        ...(typeof value.filmUrl === "string" ? { filmUrl: value.filmUrl } : {}),
        ...(typeof value.filmStorageKey === "string" ? { filmStorageKey: value.filmStorageKey } : {}),
        ...(value.filmStatus === "idle" || value.filmStatus === "ready" || value.filmStatus === "failed" ? { filmStatus: value.filmStatus } : {}),
    };
}

export function formatStoryboardClock(seconds: number) {
    const safe = Math.max(0, Math.round(seconds));
    return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

function walkShots(piece: StoryboardPiece) {
    let cursor = 0;
    let shotCount = 0;
    let runCount = 0;
    const scenes = piece.scenes.map((scene, sceneIndex) => {
        const start = cursor;
        let queued = 0;
        const shots = scene.shots.map((item, shotIndex) => {
            const len = `${formatStoryboardClock(cursor)} · ${item.seconds} 秒`;
            cursor += item.seconds;
            shotCount += 1;
            const label = !item.picture.trim() ? "缺少画面" : item.status === "running" ? "生成中" : item.status === "failed" ? "失败" : item.status === "generated" ? "完成" : "待生成";
            const pending = Boolean(item.picture.trim()) && item.status !== "generated";
            if (pending) {
                queued += 1;
                runCount += 1;
            }
            return { ...item, ord: String(shotIndex + 1).padStart(2, "0"), len, runLabel: label };
        });
        const previous = piece.scenes[sceneIndex - 1];
        const previousShot = previous?.shots.at(-1);
        return {
            id: scene.id,
            no: `场 ${sceneIndex + 1}`,
            place: scene.place,
            tag: scene.tag,
            handoff: previousShot ? `上一场停在「${previousShot.title}」` : "",
            time: `${formatStoryboardClock(start)} – ${formatStoryboardClock(cursor)}`,
            queued,
            shots,
        };
    });
    return { scenes, cursor, shotCount, runCount };
}

export function storyboardSummary(piece: StoryboardPiece) {
    const walked = walkShots(piece);
    return {
        start: "00:00",
        end: formatStoryboardClock(walked.cursor),
        sceneCount: piece.scenes.length,
        shotCount: walked.shotCount,
        runCount: walked.runCount,
        label: `00:00 – ${formatStoryboardClock(walked.cursor)} · ${piece.scenes.length} 场 · ${walked.shotCount} 段`,
    };
}

export function storyboardSceneCards(piece: StoryboardPiece) {
    return walkShots(piece).scenes;
}

function locate(piece: StoryboardPiece, shotId: string) {
    for (const scene of piece.scenes) {
        const index = scene.shots.findIndex((item) => item.id === shotId);
        if (index >= 0) return { scene, index, shot: scene.shots[index] };
    }
    return undefined;
}

const SCRIPT_FIELDS = ["picture", "dialogue", "seconds", "continuity", "extras", "extra", "start", "end"] as const;

function clearShot(shot: StoryboardShot): StoryboardShot {
    return { ...shot, status: "idle", videoUrl: undefined, videoStorageKey: undefined, lastFrameUrl: undefined, lastFrameStorageKey: undefined };
}

function clearFilm(piece: StoryboardPiece): StoryboardPiece {
    return { ...piece, filmUrl: undefined, filmStorageKey: undefined, filmStatus: "idle" };
}

export function reviseStoryboardShot(piece: StoryboardPiece, shotId: string, partial: Partial<StoryboardShot>): StoryboardPiece {
    const affectsFilm = SCRIPT_FIELDS.some((field) => field in partial);
    if (!affectsFilm) return patchStoryboardShot(piece, shotId, partial);
    const found = locate(piece, shotId);
    if (!found) return piece;
    const patched = patchStoryboardShot(clearFilm(piece), shotId, partial);
    return {
        ...patched,
        scenes: patched.scenes.map((scene) => {
            if (scene.id !== found.scene.id) return scene;
            let clearing = false;
            return {
                ...scene,
                shots: scene.shots.map((shot, index) => {
                    if (index < found.index) return shot;
                    if (index === found.index) {
                        clearing = true;
                        return clearShot(shot);
                    }
                    if (!clearing || !shot.continuity) {
                        clearing = false;
                        return shot;
                    }
                    return clearShot(shot);
                }),
            };
        }),
    };
}

export function reviseStoryboardSettings(piece: StoryboardPiece, partial: Partial<Pick<StoryboardPiece, "model" | "mode" | "aspect" | "audioMode" | "commonPrompt" | "cast">>): StoryboardPiece {
    const next = clearFilm({ ...piece, ...partial });
    return {
        ...next,
        scenes: next.scenes.map((scene) => ({ ...scene, shots: scene.shots.map(clearShot) })),
    };
}

export function storyboardFilmNote(piece: StoryboardPiece): string {
    if (piece.filmStatus === "failed") return "拼接失败";
    const failed = piece.scenes.flatMap((scene) => scene.shots).find((shot) => shot.status === "failed");
    if (failed) return `停在「${failed.title}」`;
    if (piece.filmUrl) return "成片";
    return "成片会在每一镜完成后出现在这里";
}

export function patchStoryboardShot(piece: StoryboardPiece, shotId: string, partial: Partial<StoryboardShot>): StoryboardPiece {
    return {
        ...piece,
        scenes: piece.scenes.map((scene) => ({
            ...scene,
            shots: scene.shots.map((item, index) => {
                if (item.id !== shotId) return item;
                const next = { ...item, ...partial };
                return { ...next, seconds: normalizeSeconds(next.seconds), continuity: index > 0 && Boolean(next.continuity) };
            }),
        })),
    };
}

export function selectStoryboardShot(piece: StoryboardPiece, sceneId: string, shotId: string): StoryboardPiece {
    const scene = piece.scenes.find((item) => item.id === sceneId);
    if (!scene?.shots.some((item) => item.id === shotId)) return piece;
    return { ...piece, selected: { sceneId, shotId } };
}

export function storyboardEditor(piece: StoryboardPiece) {
    const scene = piece.scenes.find((item) => item.id === piece.selected.sceneId) || piece.scenes[0];
    if (!scene?.shots.length) return undefined;
    const index = Math.max(0, scene.shots.findIndex((item) => item.id === piece.selected.shotId));
    const current = scene.shots[index];
    const first = index === 0;
    return {
        sceneId: scene.id,
        shotId: current.id,
        title: current.title,
        picture: current.picture,
        dialogue: current.dialogue,
        seconds: current.seconds,
        run: current.run,
        continuity: !first && current.continuity,
        continuityEnabled: !first,
        continuityLabel: first ? "开场" : "接上一段",
    };
}

function nextId(prefix: string) {
    return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

export function addStoryboardShot(piece: StoryboardPiece, sceneId: string): StoryboardPiece {
    const scene = piece.scenes.find((item) => item.id === sceneId);
    if (!scene) return piece;
    const id = nextId("shot");
    const created = shot({
        id,
        title: "新的一段",
        picture: "",
        dialogue: "",
        seconds: 5,
        run: true,
        continuity: scene.shots.length > 0,
    });
    return selectStoryboardShot({
        ...piece,
        scenes: piece.scenes.map((item) => item.id === sceneId ? { ...item, shots: [...item.shots, created] } : item),
    }, sceneId, id);
}

export function addStoryboardScene(piece: StoryboardPiece): StoryboardPiece {
    const sceneId = nextId("scene");
    const shotId = nextId("shot");
    const scene: StoryboardScene = {
        id: sceneId,
        place: "新的一场",
        tag: "",
        shots: [shot({ id: shotId, title: "新的一段", picture: "", dialogue: "", seconds: 5, run: true, continuity: false })],
    };
    return selectStoryboardShot({ ...piece, scenes: [...piece.scenes, scene] }, sceneId, shotId);
}

export function addStoryboardCast(piece: StoryboardPiece, name: string): StoryboardPiece {
    return { ...piece, cast: [...piece.cast, { id: nextId("cast"), name }] };
}

export function removeStoryboardShot(piece: StoryboardPiece, shotId: string): StoryboardPiece {
    const found = locate(piece, shotId);
    if (!found) return piece;
    const scenes = piece.scenes.flatMap((scene) => {
        if (scene.id !== found.scene.id) return [scene];
        let clearing = false;
        const shots = scene.shots.flatMap((item) => {
            if (item.id === shotId) {
                clearing = true;
                return [];
            }
            if (clearing && item.continuity) return [clearShot(item)];
            clearing = false;
            return [item];
        }).map((item, index) => ({ ...item, continuity: index > 0 && item.continuity }));
        return shots.length ? [{ ...scene, shots }] : [];
    });
    const next = clearFilm({ ...piece, scenes });
    if (!scenes.length) return { ...next, selected: { sceneId: "", shotId: "" } };
    if (piece.selected.shotId !== shotId && scenes.some((scene) => scene.id === piece.selected.sceneId && scene.shots.some((item) => item.id === piece.selected.shotId))) return next;
    const scene = scenes.find((item) => item.id === found.scene.id) || scenes[0];
    const shotIndex = Math.min(found.index, scene.shots.length - 1);
    return selectStoryboardShot(next, scene.id, scene.shots[shotIndex].id);
}

function storyboardSize(piece: StoryboardPiece) {
    const size = SIZES[piece.aspect];
    return { ...size, size: `${size.width}x${size.height}` };
}

function shotWillRun(item: StoryboardShot) {
    return Boolean(item.picture.trim()) && item.status !== "generated";
}

export function storyboardExtraRoom(piece: StoryboardPiece, shotId: string) {
    const found = locate(piece, shotId);
    if (!found) return 0;
    const castCount = piece.cast.filter((person) => mediaReady(person.picture)).length;
    const reserve = found.index > 0 && found.shot.continuity ? 1 : 0;
    const extras = (found.shot.extras || []).filter(mediaReady).length;
    return Math.max(0, STORYBOARD_REFERENCE_CAP - castCount - reserve - extras);
}

export function planStoryboardJobs(piece: StoryboardPiece): StoryboardJob[] {
    const shots = piece.scenes.flatMap((scene) => scene.shots);
    if (!shots.some((item) => item.picture.trim())) throw new Error("请先写画面。");
    const spoken = shots.some((item) => shotWillRun(item) && item.dialogue.trim());
    if (piece.mode === "reference" && piece.audioMode === "source" && spoken && !piece.cast.some((person) => mediaReady(person.voice))) {
        throw new Error("请先给人物挂上音色。");
    }
    const size = storyboardSize(piece);
    const jobs: StoryboardJob[] = [];
    piece.scenes.forEach((scene) => {
        scene.shots.forEach((item, index) => {
            if (!item.picture.trim() || item.status === "generated") return;
            const previous = index > 0 && item.continuity ? scene.shots[index - 1] : undefined;
            const previousFrame = previous && (previous.lastFrameUrl || previous.lastFrameStorageKey)
                ? { id: `${previous.id}-last`, name: previous.title, ...(previous.lastFrameUrl ? { url: previous.lastFrameUrl } : {}), ...(previous.lastFrameStorageKey ? { storageKey: previous.lastFrameStorageKey } : {}) }
                : undefined;
            const spokenShot = Boolean(item.dialogue.trim());
            const audioMode: StoryboardJob["audioMode"] = piece.mode === "reference" && !spokenShot ? "mute" : piece.audioMode;
            const voices = audioMode === "mute" ? [] : piece.cast.flatMap((person) => mediaReady(person.voice) && item.dialogue.includes(person.name) ? [person.voice!] : []).slice(0, STORYBOARD_REFERENCE_CAP);
            if (piece.mode === "frames") {
                const firstFrame = mediaReady(item.start) ? item.start : previousFrame;
                jobs.push({
                    sceneId: scene.id,
                    shotId: item.id,
                    title: item.title,
                    prompt: firstFrame && !mediaReady(item.start) ? `${item.picture.trim()}\n首帧是上一段结尾。保持人物座位、左右和距离，从这一帧继续动作。` : item.picture,
                    seconds: item.seconds,
                    ...size,
                    operation: "image_to_video",
                    images: [],
                    firstFrame,
                    lastFrame: mediaReady(item.end) ? item.end : undefined,
                    voices: [],
                    audioMode: "mute",
                    model: piece.model,
                });
                return;
            }
            const keptExtras = (item.extras || []).filter(mediaReady).slice(0, STORYBOARD_REFERENCE_CAP - (previousFrame ? 1 : 0));
            const castPictures = piece.cast.flatMap((person) => mediaReady(person.picture) ? [person.picture!] : []).slice(0, Math.max(0, STORYBOARD_REFERENCE_CAP - keptExtras.length - (previousFrame ? 1 : 0)));
            const images = [...castPictures, ...keptExtras, ...(previousFrame ? [previousFrame] : [])];
            const prompt = [piece.commonPrompt.trim(), item.picture.trim(), item.dialogue.trim()].filter(Boolean).join("\n");
            jobs.push({
                sceneId: scene.id,
                shotId: item.id,
                title: item.title,
                prompt: previousFrame ? `${prompt}\n<Picture ${images.length}> ${PREVIOUS_FRAME_HINT}` : prompt,
                seconds: item.seconds,
                ...size,
                operation: "reference_to_video",
                images,
                voices,
                audioMode,
                model: piece.model,
            });
        });
    });
    return jobs;
}

export function saveStoryboardPiece(piece: StoryboardPiece, storage: StoryboardStorage) {
    storage.setItem(STORYBOARD_STORAGE_KEY, JSON.stringify(piece));
}

export function loadStoryboardPiece(storage: StoryboardStorage): StoryboardPiece {
    try {
        const current = storage.getItem(STORYBOARD_STORAGE_KEY);
        if (current) return readStoryboardPiece(JSON.parse(current));
        const legacy = storage.getItem(STORYBOARD_STORAGE_KEY_V2);
        if (!legacy) return createStoryboardPiece();
        const piece = readStoryboardPiece(JSON.parse(legacy));
        saveStoryboardPiece(piece, storage);
        return piece;
    } catch {
        return createStoryboardPiece();
    }
}
