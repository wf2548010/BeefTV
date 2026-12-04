import { useEffect, useRef, useState, type ReactNode } from "react";
import { modelDisplayName, useConfigStore } from "@/stores/use-config-store";
import {
    addStoryboardCast,
    addStoryboardScene,
    addStoryboardShot,
    loadStoryboardPiece,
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
    type StoryboardMedia,
    type StoryboardPiece,
} from "@/lib/storyboard/storyboard-desk";
import { runStoryboardPiece } from "@/lib/storyboard/storyboard-run";
import "./storyboard-page.css";

function StoryboardRow({ count, children }: { count: number; children: ReactNode }) {
    const row = useRef<HTMLDivElement>(null);
    const track = useRef<HTMLDivElement>(null);
    const [bar, setBar] = useState({ max: 0, left: 0, width: 0 });

    useEffect(() => {
        const el = row.current;
        if (!el) return;
        const sync = () => {
            const max = Math.max(0, el.scrollWidth - el.clientWidth);
            const trackWidth = track.current?.clientWidth || el.clientWidth;
            const width = max > 1 ? Math.max(36, trackWidth * (el.clientWidth / el.scrollWidth)) : trackWidth;
            const left = max > 1 ? (el.scrollLeft / max) * (trackWidth - width) : 0;
            setBar({ max, left, width });
        };
        sync();
        el.addEventListener("scroll", sync, { passive: true });
        const observer = new ResizeObserver(sync);
        observer.observe(el);
        return () => {
            el.removeEventListener("scroll", sync);
            observer.disconnect();
        };
    }, [count]);

    function seek(clientX: number) {
        const el = row.current;
        const rail = track.current;
        if (!el || !rail || bar.max <= 1) return;
        const rect = rail.getBoundingClientRect();
        const travel = Math.max(1, rect.width - bar.width);
        el.scrollLeft = Math.min(bar.max, Math.max(0, ((clientX - rect.left - bar.width / 2) / travel) * bar.max));
    }

    return (
        <div className="storyboard-strip">
            <div className="storyboard-row" ref={row}>{children}</div>
            <div
                className={bar.max > 1 ? "storyboard-scroll" : "storyboard-scroll is-off"}
                ref={track}
                role="scrollbar"
                aria-orientation="horizontal"
                aria-valuemin={0}
                aria-valuemax={Math.round(bar.max)}
                aria-valuenow={Math.round(row.current?.scrollLeft || 0)}
                aria-label="横向滚动镜头"
                onPointerDown={(event) => {
                    seek(event.clientX);
                    event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                    if (event.currentTarget.hasPointerCapture(event.pointerId)) seek(event.clientX);
                }}
            >
                <span style={{ width: bar.width, transform: `translateX(${bar.left}px)` }} />
            </div>
        </div>
    );
}

function storage() {
    if (typeof localStorage === "undefined") return { getItem: () => null, setItem: () => undefined };
    return localStorage;
}

function readDataUrl(file: File) {
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

function pickMedia(accept: string, onReady: (media: StoryboardMedia) => void) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => {
        const file = input.files?.[0];
        if (!file) return;
        void readDataUrl(file).then((url) => onReady({ id: file.name, name: file.name, url }));
    };
    input.click();
}

function Still({ id }: { id: string }) {
    if (id === "s2") return <svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice"><rect width="320" height="180" fill="#1c1f27" /><path d="M0 128h320" stroke="#343846" /><circle cx="206" cy="40" r="11" fill="#efe8dc" /><path d="M206 51v77" stroke="#efe8dc" /><path d="M138 128c8-30 22-36 32-6" fill="none" stroke="#efe8dc" /></svg>;
    if (id === "s3") return <svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice"><rect width="320" height="180" fill="#1c1f27" /><path d="M28 52c86 14 150 42 262 12" fill="none" stroke="#efe8dc" /><circle cx="168" cy="132" r="2" fill="#efe8dc" /></svg>;
    if (id === "h1") return <svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice"><rect width="320" height="180" fill="#2a241c" /><path d="M40 150V70h70v80" fill="none" stroke="#efe8dc" /><path d="M150 150V90h90v60" fill="none" stroke="#8d8376" /></svg>;
    if (id === "h2") return <svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice"><rect width="320" height="180" fill="#2a241c" /><path d="M40 130h100v20H40zM180 130h100v20H180z" fill="none" stroke="#efe8dc" /></svg>;
    if (id === "a1") return <svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice"><rect width="320" height="180" fill="#1c1f27" /><path d="M0 140h320" stroke="#343846" /><path d="M70 140V60h28v80" fill="none" stroke="#efe8dc" /></svg>;
    if (id === "a2") return <svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice"><rect width="320" height="180" fill="#1c1f27" /><path d="M120 48c40 20 70 20 90 0" fill="none" stroke="#efe8dc" /><path d="M164 70v70" stroke="#efe8dc" /></svg>;
    return <svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice"><rect width="320" height="180" fill="#1c1f27" /><path d="M0 128h320" stroke="#343846" /><path d="M96 86c42 8 78-20 108 2" fill="none" stroke="#efe8dc" /><path d="M128 128c16-40 42-40 56 0" fill="#171a22" stroke="#efe8dc" /></svg>;
}

export function StoryboardPage() {
    const config = useConfigStore((state) => state.config);
    const [piece, setPiece] = useState<StoryboardPiece>(() => loadStoryboardPiece(storage()));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const pieceRef = useRef(piece);
    const busyRef = useRef(busy);
    const abortRef = useRef<AbortController | null>(null);
    pieceRef.current = piece;
    busyRef.current = busy;
    useEffect(() => {
        try { saveStoryboardPiece(piece, storage()); } catch { /* 参考图过大时保留当前编辑，不让存储配额打断页面。 */ }
    }, [piece]);
    useEffect(() => () => abortRef.current?.abort(), []);

    const summary = storyboardSummary(piece);
    const cards = storyboardSceneCards(piece);
    const editor = storyboardEditor(piece);
    const selectedModel = piece.model || config.videoModel;
    const models = config.videoModels.length ? config.videoModels : selectedModel ? [selectedModel] : [];
    const canGenerate = summary.runCount > 0 || (piece.filmStatus !== "ready" && piece.scenes.some((scene) => scene.shots.some((shot) => shot.picture.trim() && shot.status === "generated")));

    function change(next: StoryboardPiece) {
        if (busyRef.current) return;
        setPiece(next);
    }
    function acceptFile(build: (current: StoryboardPiece) => StoryboardPiece | null) {
        if (busyRef.current) return;
        const next = build(pieceRef.current);
        if (!next) return;
        change(next);
    }
    function jump(sceneId: string) {
        const scene = piece.scenes.find((item) => item.id === sceneId);
        if (!scene?.shots[0]) return;
        change(selectStoryboardShot(piece, sceneId, scene.shots[0].id));
        document.getElementById(`storyboard-scene-${sceneId}`)?.scrollIntoView({ block: "nearest" });
    }
    async function generate() {
        setError("");
        setBusy(true);
        const controller = new AbortController();
        abortRef.current = controller;
        try {
            await runStoryboardPiece({ ...piece, model: selectedModel }, config, { signal: controller.signal, onPiece: setPiece });
        } catch (reason) {
            if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "生成失败");
        } finally {
            setBusy(false);
        }
    }

    return (
        <main className="storyboard-page" aria-label="分镜导演台">
            <header className="storyboard-header">
                <div className="storyboard-intro">
                    <input className="storyboard-title" aria-label="片名" placeholder="未命名" value={piece.title} disabled={busy} onChange={(event) => change({ ...piece, title: event.target.value })} />
                    <p className="storyboard-summary">{summary.label}</p>
                    {piece.mode === "reference" ? <input className="storyboard-common" aria-label="全片提示" placeholder="全片里要保持一致的人物和场景" value={piece.commonPrompt} disabled={busy} onChange={(event) => change(reviseStoryboardSettings(piece, { commonPrompt: event.target.value }))} /> : null}
                </div>
                <div className="storyboard-cast" aria-label="全片人物">
                    {piece.cast.map((person, index) => (
                        <div className="storyboard-who" key={person.id}>
                            <button type="button" aria-label={`为${person.name || "人物"}选择参考图`} disabled={busy} onClick={() => pickMedia("image/*", (picture) => acceptFile((current) => reviseStoryboardSettings(current, { cast: current.cast.map((item) => item.id === person.id ? { ...item, picture } : item) })))}>
                                <i className={`storyboard-portrait${index % 2 ? " is-alt" : ""}`} style={person.picture?.url ? { backgroundImage: `url(${JSON.stringify(person.picture.url)})` } : undefined} />
                            </button>
                            <input aria-label="人物名" value={person.name} disabled={busy} onChange={(event) => change({ ...piece, cast: piece.cast.map((item) => item.id === person.id ? { ...item, name: event.target.value } : item) })} />
                            <button type="button" disabled={busy} onClick={() => pickMedia("audio/*", (voice) => acceptFile((current) => reviseStoryboardSettings(current, { cast: current.cast.map((item) => item.id === person.id ? { ...item, voice } : item) })))}>{person.voice ? "已选音色" : "音色未选"}</button>
                        </div>
                    ))}
                    <button type="button" className="storyboard-who" disabled={busy} onClick={() => change(addStoryboardCast(piece, "新人物"))}><i className="storyboard-portrait is-add" /><span>添加人物</span><small>全片共用</small></button>
                </div>
                <div className="storyboard-actions">
                <div className="storyboard-settings">
                    <label className="storyboard-model">
                        <select aria-label="视频模型" value={selectedModel} disabled={busy} onChange={(event) => change(reviseStoryboardSettings(piece, { model: event.target.value }))}>
                            {models.length ? models.map((model) => <option key={model} value={model}>{modelDisplayName(config, model).split("/").pop()?.replace(/\.json$/, "")}</option>) : <option value="">尚未配置视频模型</option>}
                        </select>
                    </label>
                    <button type="button" className={piece.mode === "reference" ? "is-on" : undefined} disabled={busy} onClick={() => { if (piece.mode !== "reference") change(reviseStoryboardSettings(piece, { mode: "reference" })); }}>参考图</button>
                    <button type="button" className={piece.mode === "frames" ? "is-on" : undefined} disabled={busy} onClick={() => { if (piece.mode !== "frames") change(reviseStoryboardSettings(piece, { mode: "frames" })); }}>首尾帧</button>
                    <button type="button" disabled={busy} onClick={() => change(reviseStoryboardSettings(piece, { aspect: piece.aspect === "16:9" ? "9:16" : "16:9" }))}>{piece.aspect}</button>
                    <button type="button" className={piece.audioMode === "generate" ? "is-on" : undefined} disabled={busy} onClick={() => change(reviseStoryboardSettings(piece, { audioMode: piece.audioMode === "generate" ? "source" : "generate" }))}>{piece.audioMode === "generate" ? "配音" : "原声"}</button>
                </div>
                <button type="button" className="storyboard-go" disabled={busy || !canGenerate} onClick={() => void generate()}>{busy ? "正在生成…" : "生成全片"}</button>
                </div>
            </header>
            {error ? <p className="storyboard-error" role="alert">{error}</p> : null}
            <div className="storyboard-layout">
                <nav className="storyboard-index" aria-label="场次">
                    {cards.map((scene) => (
                        <button type="button" key={scene.id} className={scene.id === editor?.sceneId ? "is-on" : undefined} onClick={() => jump(scene.id)}>
                            <b>{scene.no}</b><span>{scene.place}</span><small>{scene.queued} 段待生成</small>
                        </button>
                    ))}
                    <button type="button" className="storyboard-add-scene" disabled={busy} onClick={() => change(addStoryboardScene(piece))}>加一场</button>
                </nav>
                <div>
                    {piece.scenes.length === 0 ? <p className="storyboard-empty">还没有场次。先加一场，再往里面加段。</p> : null}
                    {piece.scenes.map((scene) => {
                        const card = cards.find((item) => item.id === scene.id);
                        if (!card) return null;
                        const durations = editor?.sceneId === scene.id && editor.seconds === 7 ? [5, 7, 10, 15] as const : [5, 10, 15] as const;
                        return (
                            <section className="storyboard-scene" id={`storyboard-scene-${scene.id}`} key={scene.id}>
                                <div className="storyboard-scene-head">
                                    <span className="no">{card.no}</span>
                                    <input className="place" aria-label="场次名" value={scene.place} disabled={busy} onChange={(event) => change({ ...piece, scenes: piece.scenes.map((item) => item.id === scene.id ? { ...item, place: event.target.value } : item) })} />
                                    <input className="tag" aria-label="场次说明" placeholder="内 · 夜" value={scene.tag} disabled={busy} onChange={(event) => change({ ...piece, scenes: piece.scenes.map((item) => item.id === scene.id ? { ...item, tag: event.target.value } : item) })} />
                                    {card.handoff ? <span className="handoff">{card.handoff}</span> : null}
                                    <span className="time">{card.time}</span>
                                </div>
                                <StoryboardRow count={card.shots.length}>
                                    {card.shots.map((item) => (
                                        <div className={`storyboard-card${item.id === editor?.shotId ? " is-on" : ""}`} key={item.id}>
                                            <span className="storyboard-pic" style={{ aspectRatio: piece.aspect.replace(":", " / ") }}>
                                                {item.videoUrl ? <video src={item.videoUrl} controls playsInline /> : <Still id={item.id} />}
                                            </span>
                                            <button type="button" className="storyboard-card-pick" onClick={() => change(selectStoryboardShot(piece, scene.id, item.id))}>
                                                <span className="storyboard-card-title"><span className="ord">{item.ord}</span><span className="nm">{item.title}</span></span>
                                                <span className="storyboard-line">{item.picture}</span>
                                                <span className="storyboard-meta"><span>{item.len}</span><span>{item.runLabel}</span></span>
                                            </button>
                                        </div>
                                    ))}
                                    <button type="button" className="storyboard-card is-add" disabled={busy} onClick={() => change(addStoryboardShot(piece, scene.id))}>加一段</button>
                                </StoryboardRow>
                                {editor?.sceneId === scene.id ? (
                                    <form className="storyboard-editor" onSubmit={(event) => event.preventDefault()}>
                                        <input className="storyboard-name" aria-label="镜头名" value={editor.title} disabled={busy} onChange={(event) => change(reviseStoryboardShot(piece, editor.shotId, { title: event.target.value }))} />
                                        <textarea className="storyboard-text" aria-label="画面" placeholder="这一镜的画面" rows={2} value={editor.picture} disabled={busy} onChange={(event) => change(reviseStoryboardShot(piece, editor.shotId, { picture: event.target.value }))} />
                                        <textarea className="storyboard-text" aria-label="对白" placeholder="这一镜的对白" rows={2} value={editor.dialogue} disabled={busy} onChange={(event) => change(reviseStoryboardShot(piece, editor.shotId, { dialogue: event.target.value }))} />
                                        <div className="storyboard-editor-row">
                                            <div className="storyboard-seg" role="group" aria-label="时长">
                                                {durations.map((seconds) => <button type="button" key={seconds} className={editor.seconds === seconds ? "is-on" : undefined} disabled={busy} onClick={() => { if (seconds !== editor.seconds) change(reviseStoryboardShot(piece, editor.shotId, { seconds })); }}>{seconds} 秒</button>)}
                                            </div>
                                            <label className="storyboard-join"><input type="checkbox" checked={editor.continuity} disabled={busy || !editor.continuityEnabled} onChange={(event) => change(reviseStoryboardShot(piece, editor.shotId, { continuity: event.target.checked }))} /><span>{editor.continuityLabel}</span></label>
                                            {piece.mode === "reference" ? <>
                                                {(scene.shots.find((item) => item.id === editor.shotId)?.extras || []).map((extra, index, extras) => <button type="button" className="storyboard-well" key={`${extra.id}-${index}`} disabled={busy} onClick={() => change(reviseStoryboardShot(piece, editor.shotId, { extras: extras.filter((_, extraIndex) => extraIndex !== index) }))}>{extra.name || "参考图"} ×</button>)}
                                                <button type="button" className="storyboard-well" disabled={busy || storyboardExtraRoom(piece, editor.shotId) <= 0} onClick={() => pickMedia("image/*", (extra) => acceptFile((current) => {
                                                    if (storyboardExtraRoom(current, editor.shotId) <= 0) return null;
                                                    const extras = current.scenes.flatMap((item) => item.shots).find((item) => item.id === editor.shotId)?.extras || [];
                                                    return reviseStoryboardShot(current, editor.shotId, { extras: [...extras, extra] });
                                                }))}>加参考图</button>
                                            </> : null}
                                            {piece.mode === "frames" ? <>
                                                <button type="button" className="storyboard-well" disabled={busy} onClick={() => pickMedia("image/*", (start) => acceptFile((current) => reviseStoryboardShot(current, editor.shotId, { start })))}>{scene.shots.find((item) => item.id === editor.shotId)?.start ? "已选首帧" : "首帧"}</button>
                                                <button type="button" className="storyboard-well" disabled={busy} onClick={() => pickMedia("image/*", (end) => acceptFile((current) => reviseStoryboardShot(current, editor.shotId, { end })))}>{scene.shots.find((item) => item.id === editor.shotId)?.end ? "已选尾帧" : "尾帧"}</button>
                                            </> : null}
                                            <button type="button" className="storyboard-delete" disabled={busy} onClick={() => change(removeStoryboardShot(piece, editor.shotId))}>删除这段</button>
                                        </div>
                                    </form>
                                ) : null}
                            </section>
                        );
                    })}
                    <section className="storyboard-film" aria-label="成片">
                        {piece.filmUrl ? <video src={piece.filmUrl} controls playsInline /> : <p>{storyboardFilmNote(piece)}</p>}
                    </section>
                </div>
            </div>
        </main>
    );
}
