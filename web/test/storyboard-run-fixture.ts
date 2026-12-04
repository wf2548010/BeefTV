import type { StoryboardPiece } from "@/lib/storyboard/storyboard-desk";

function shot(id: string, title: string, picture: string): StoryboardPiece["scenes"][number]["shots"][number] {
    return {
        id,
        title,
        picture,
        dialogue: "",
        seconds: 5,
        run: true,
        continuity: false,
        status: "idle",
    };
}

export function sampleForRun(): StoryboardPiece {
    return {
        title: "雨夜重逢",
        mode: "reference",
        aspect: "16:9",
        model: "",
        audioMode: "generate",
        commonPrompt: "",
        cast: [],
        scenes: [
            {
                id: "street",
                place: "雨夜街道",
                tag: "外 · 夜",
                shots: [
                    shot("s1", "撑伞", "撑伞"),
                    shot("s2", "回头", "回头"),
                    shot("s3", "伞沿", "伞沿"),
                ],
            },
            {
                id: "hall",
                place: "别墅客厅",
                tag: "内 · 夜",
                shots: [
                    shot("h1", "推门", "推开别墅门"),
                ],
            },
        ],
        selected: { sceneId: "street", shotId: "s1" },
    };
}
