// plugins/beeftv-plugin-tela/lib/media.mjs
export function mediaToRef(media) {
  const value = media?.dataUrl || media?.url;
  if (!value) throw new Error("缺少可用的参考素材内容");
  return value;
}

export function collectImageRefs(request) {
  const refs = [];
  let firstFrame;
  let lastFrame;
  for (const item of request?.images || []) {
    const ref = mediaToRef(item);
    if (item.role === "first_frame") firstFrame = ref;
    else if (item.role === "last_frame") lastFrame = ref;
    else refs.push(ref);
  }
  return { refs, firstFrame, lastFrame };
}

export function collectVideoAudioRefs(request) {
  const image = collectImageRefs(request);
  const videoRefs = (request?.videos || []).map(mediaToRef);
  const audioRefs = (request?.audios || []).map(mediaToRef);
  return {
    imageRefs: image.refs,
    firstFrame: image.firstFrame,
    lastFrame: image.lastFrame,
    videoRefs,
    audioRefs,
  };
}

export function assertRefLimits({ images = 0, videos = 0, audios = 0 }) {
  if (images > 9) throw new Error("参考图最多 9 张，请减少后重试");
  if (videos > 16) throw new Error("参考视频最多 16 条，请减少后重试");
  if (audios > 16) throw new Error("参考音频最多 16 条，请减少后重试");
}
