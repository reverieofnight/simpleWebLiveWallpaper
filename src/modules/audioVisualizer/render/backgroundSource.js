import { createTexture } from './glUtils';
import { slideAnimationState } from '../../background/slideState';

const MAX_POLY_POINTS = 12;

// CSS ease 缓动（cubic-bezier(0.25, 0.1, 0.25, 1)）查找表，供已知切换动画直接按进度计算参数
const EASE_TABLE_SIZE = 1024;
const easeTable = new Float32Array(EASE_TABLE_SIZE + 1);
(function buildEaseTable() {
  const x1 = 0.25;
  const y1 = 0.1;
  const x2 = 0.25;
  const y2 = 1;
  const sample = (u, p1, p2) => {
    const inv = 1 - u;
    return 3 * inv * inv * u * p1 + 3 * inv * u * u * p2 + u * u * u;
  };
  for (let i = 0; i <= EASE_TABLE_SIZE; i++) {
    const target = i / EASE_TABLE_SIZE;
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 20; k++) {
      const mid = (lo + hi) / 2;
      if (sample(mid, x1, x2) < target) lo = mid;
      else hi = mid;
    }
    easeTable[i] = sample((lo + hi) / 2, y1, y2);
  }
})();

function easeProgress(progress) {
  if (progress <= 0) return 0;
  if (progress >= 1) return 1;
  const f = progress * EASE_TABLE_SIZE;
  const i = Math.floor(f);
  const frac = f - i;
  return easeTable[i] + (easeTable[i + 1] - easeTable[i]) * frac;
}

// 背景采集：读取 DOM 实时状态（静态图、幻灯片切换多层、视频），维护纹理缓存与视频帧同步
export function createBackgroundSource({
  gl,
  getWidth,
  getHeight,
  getLayerProgram,
  getQuadBuffer,
  getRawLowTarget,
  getBgSize,
  blurBackground,
  baseBlurSigma,
}) {
  let failedKey = '';
  let bgReady = false;
  // 用数值快照比较图层状态，避免每帧拼接长字符串产生垃圾
  const STATE_FIELD_COUNT = 57;
  const stateScratch = new Float64Array(STATE_FIELD_COUNT);
  let lastStateKeys = [];
  let lastStateValues = [];
  let blurSigma = baseBlurSigma;
  const layerTextures = [];
  let videoEl = null;
  let videoSyncHandle = 0;
  let videoFrameDirty = false;
  let videoHasSync = false;

  function detachVideoSync() {
    if (videoEl && videoSyncHandle && typeof videoEl.cancelVideoFrameCallback === 'function') {
      videoEl.cancelVideoFrameCallback(videoSyncHandle);
    }
    videoEl = null;
    videoSyncHandle = 0;
    videoFrameDirty = false;
    videoHasSync = false;
  }

  // 视频背景通过 requestVideoFrameCallback 与视频帧同步，避免高刷新率下重复采样造成抖动
  function attachVideoSync(video) {
    if (video === videoEl) return;
    detachVideoSync();
    videoEl = video;
    videoFrameDirty = true;
    videoHasSync = typeof video.requestVideoFrameCallback === 'function';
    if (!videoHasSync) return;
    const onVideoFrame = () => {
      if (videoEl !== video) return;
      videoFrameDirty = true;
      videoSyncHandle = video.requestVideoFrameCallback(onVideoFrame);
    };
    videoSyncHandle = video.requestVideoFrameCallback(onVideoFrame);
  }

  // 按元素复用图层状态对象与缓冲区，避免切换动画期间每帧分配对象/数组产生 GC 压力
  const layerInfoPool = new WeakMap();
  function createLayerInfo(el, kind, key) {
    let info = layerInfoPool.get(el);
    if (!info) {
      info = {
        el,
        kind,
        key,
        opacity: 1,
        z: 0,
        order: 0,
        layoutLeft: 0,
        layoutTop: 0,
        layoutW: 0,
        layoutH: 0,
        invX: 1,
        invY: 0,
        invZ: 0,
        invW: 1,
        biasX: 0,
        biasY: 0,
        clipType: 0,
        clipCenterX: 0,
        clipCenterY: 0,
        clipRadiusX: 0,
        clipRadiusY: 0,
        clipInset: [0, 0, 0, 0],
        clipInsetRadius: 0,
        clipPoly: new Float32Array(MAX_POLY_POINTS * 2),
        clipPolyCount: 0,
        colorMatrix: new Float32Array(9),
        colorOffset: new Float32Array(3),
        filterBlur: 0,
      };
      layerInfoPool.set(el, info);
    }
    info.el = el;
    info.kind = kind;
    info.key = key;
    info.opacity = 1;
    info.z = 0;
    info.order = 0;
    info.layoutLeft = 0;
    info.layoutTop = 0;
    info.layoutW = getWidth();
    info.layoutH = getHeight();
    info.invX = 1;
    info.invY = 0;
    info.invZ = 0;
    info.invW = 1;
    info.biasX = 0;
    info.biasY = 0;
    info.clipType = 0;
    info.clipCenterX = 0;
    info.clipCenterY = 0;
    info.clipRadiusX = 0;
    info.clipRadiusY = 0;
    info.clipInset[0] = 0;
    info.clipInset[1] = 0;
    info.clipInset[2] = 0;
    info.clipInset[3] = 0;
    info.clipInsetRadius = 0;
    info.clipPolyCount = 0;
    info.clipPoly.fill(0);
    const m = info.colorMatrix;
    m[0] = 1; m[1] = 0; m[2] = 0;
    m[3] = 0; m[4] = 1; m[5] = 0;
    m[6] = 0; m[7] = 0; m[8] = 1;
    info.colorOffset[0] = 0;
    info.colorOffset[1] = 0;
    info.colorOffset[2] = 0;
    info.filterBlur = 0;
    return info;
  }


  const layerList = [];
  const activeKeysScratch = new Set();
  const slotsScratch = [];

  function applyFastTransform(info, a, b, c, d, tx, ty) {
    const w = info.layoutW;
    const h = info.layoutH;
    const det = a * d - b * c || 1;
    const ia = d / det;
    const ib = -b / det;
    const ic = -c / det;
    const id = a / det;
    const ox = w / 2;
    const oy = h / 2;
    const qx = tx + ox;
    const qy = ty + oy;
    info.invX = ia;
    info.invY = ib;
    info.invZ = ic;
    info.invW = id;
    info.biasX = ox - (ia * qx + ic * qy);
    info.biasY = oy - (ib * qx + id * qy);
  }

  function addFastLayer(el, opacity, z, order) {
    if (!el || !el.complete || !el.naturalWidth) return false;
    const src = el.currentSrc || el.src;
    if (!src) return false;
    const info = createLayerInfo(el, 'image', `img:${src}`);
    info.opacity = opacity;
    info.z = z;
    info.order = order;
    layerList.push(info);
    return true;
  }

  // 已知切换动画的快路径：直接按共享状态与动画进度生成图层，跳过 DOM 样式读取与 CSS 解析
  function collectFastSlideLayers(slide) {
    const state = slideAnimationState;
    if (!state.active || !state.animation || !(state.duration > 0)) return false;
    const elapsed = (performance.now() - state.startTime) / (state.duration * 1000);
    const progress = elapsed <= 0 ? 0 : elapsed >= 1 ? 1 : elapsed;
    const e = easeProgress(progress);
    const w = getWidth();
    const h = getHeight();
    layerList.length = 0;

    if (state.animation === 'fadeIn') {
      const currentEl = slide.querySelector('.current-image');
      if (e > 0.001) {
        if (!addFastLayer(currentEl, e, 0, 0)) return false;
      }
      return true;
    }

    const prevEl = slide.querySelector('.prev-image');
    const nextEl = slide.querySelector('.next-image');
    switch (state.animation) {
      case 'fade': {
        if (!addFastLayer(nextEl, 1, 1, 1)) return false;
        const prevOpacity = 1 - e;
        if (prevOpacity > 0.001) {
          if (!addFastLayer(prevEl, prevOpacity, 2, 0)) return false;
        }
        return true;
      }
      case 'slideLeft': {
        if (!addFastLayer(nextEl, 1, 1, 1)) return false;
        if (!addFastLayer(prevEl, 1, 2, 0)) return false;
        applyFastTransform(layerList[0], 1, 0, 0, 1, w * (1 - e), 0);
        applyFastTransform(layerList[1], 1, 0, 0, 1, -w * e, 0);
        return true;
      }
      case 'slideUp': {
        if (!addFastLayer(nextEl, 1, 1, 1)) return false;
        if (!addFastLayer(prevEl, 1, 2, 0)) return false;
        applyFastTransform(layerList[0], 1, 0, 0, 1, 0, h * (1 - e));
        applyFastTransform(layerList[1], 1, 0, 0, 1, 0, -h * e);
        return true;
      }
      case 'cover': {
        if (!addFastLayer(prevEl, 1, 2, 0)) return false;
        if (!addFastLayer(nextEl, 1, 3, 1)) return false;
        applyFastTransform(layerList[1], 1, 0, 0, 1, w * (1 - e), 0);
        return true;
      }
      case 'wipe': {
        if (!addFastLayer(prevEl, 1, 2, 0)) return false;
        if (!addFastLayer(nextEl, 1, 3, 1)) return false;
        const radiusRef = Math.hypot(w, h) / Math.SQRT2;
        const next = layerList[1];
        next.clipType = 1;
        next.clipCenterX = w / 2;
        next.clipCenterY = h / 2;
        next.clipRadiusX = radiusRef * e;
        next.clipRadiusY = radiusRef * e;
        return true;
      }
      case 'zoomOut': {
        if (!addFastLayer(nextEl, 1, 1, 1)) return false;
        const prevOpacity = 1 - e;
        if (prevOpacity > 0.001) {
          if (!addFastLayer(prevEl, prevOpacity, 2, 0)) return false;
          const scale = 1 + 0.15 * e;
          applyFastTransform(layerList[1], scale, 0, 0, scale, 0, 0);
        }
        return true;
      }
      case 'focus': {
        if (!addFastLayer(nextEl, 1, 1, 1)) return false;
        layerList[0].filterBlur = 8 * (1 - e);
        return true;
      }
      default:
        return false;
    }
  }

  // 读取当前背景可见图层（纯状态驱动：静态图、幻灯片状态、视频）
  function collectBackgroundLayers() {
    layerList.length = 0;
    const layer = document.querySelector('.background-layer');
    if (!layer || layer.style.display === 'none') return null;
    const staticImg = layer.querySelector('img.static');
    if (staticImg && staticImg.style.display !== 'none' && staticImg.complete && staticImg.naturalWidth > 0) {
      const src = staticImg.currentSrc || staticImg.src;
      if (src) {
        layerList.push(createLayerInfo(staticImg, 'image', `img:${src}`));
        return layerList;
      }
    }
    const slide = layer.querySelector('.slide');
    if (slide && slide.style.display !== 'none') {
      if (collectFastSlideLayers(slide)) {
        return layerList.length ? layerList : null;
      }
      // 空闲状态：只显示当前图片
      const currentEl = slide.querySelector('.current-image');
      if (currentEl && currentEl.complete && currentEl.naturalWidth > 0) {
        const src = currentEl.currentSrc || currentEl.src;
        if (src) {
          layerList.push(createLayerInfo(currentEl, 'image', `img:${src}`));
          return layerList;
        }
      }
      return null;
    }
    const videoContainer = layer.querySelector('#videoContainer');
    if (videoContainer && videoContainer.style.display !== 'none') {
      const video = videoContainer.querySelector('video');
      if (video && video.readyState >= 2 && video.videoWidth > 0) {
        const src = video.currentSrc || video.src;
        attachVideoSync(video);
        layerList.push(createLayerInfo(video, 'video', `video:${src}`));
        return layerList;
      }
    }
    return null;
  }

  function getLayerSlot(key, activeKeys) {
    for (let i = 0; i < layerTextures.length; i++) {
      if (layerTextures[i].key === key) return layerTextures[i];
    }
    let slot = null;
    for (let i = 0; i < layerTextures.length; i++) {
      if (!layerTextures[i].key || !activeKeys.has(layerTextures[i].key)) {
        slot = layerTextures[i];
        break;
      }
    }
    if (!slot && layerTextures.length < 4) {
      const tex = createTexture(gl, 1, 1);
      if (!tex) return null;
      slot = {
        tex,
        key: '',
        naturalW: 0,
        naturalH: 0,
      };
      layerTextures.push(slot);
    }
    return slot;
  }

  function uploadLayerTexture(slot, layerInfo) {
    const el = layerInfo.el;
    const sw = layerInfo.kind === 'video' ? el.videoWidth : el.naturalWidth;
    const sh = layerInfo.kind === 'video' ? el.videoHeight : el.naturalHeight;
    if (!sw || !sh) return false;
    try {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, slot.tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      while (gl.getError() !== gl.NO_ERROR) {
        // 清空历史错误，避免误判本次上传结果
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el);
      if (gl.getError() !== gl.NO_ERROR) {
        failedKey = layerInfo.key;
        return false;
      }
    } catch (e) {
      // 跨域图片等无法上传纹理时记录失败，避免每帧重试
      failedKey = layerInfo.key;
      return false;
    }
    slot.key = layerInfo.key;
    slot.naturalW = sw;
    slot.naturalH = sh;
    return true;
  }

  // 按图层顺序把实时背景状态合成到低分辨率场景（4x4 盒式降采样 + CSS 状态复现）
  function renderLayers(layers, slots) {
    const width = getWidth();
    const height = getHeight();
    const layerProgram = getLayerProgram();
    const quadBuffer = getQuadBuffer();
    const rawLowTarget = getRawLowTarget();
    const { bgW, bgH } = getBgSize();
    gl.bindFramebuffer(gl.FRAMEBUFFER, rawLowTarget.fbo);
    gl.viewport(0, 0, bgW, bgH);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(layerProgram.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.enableVertexAttribArray(layerProgram.aPos);
    gl.vertexAttribPointer(layerProgram.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(layerProgram.loc('u_res'), width, height);
    gl.uniform2f(layerProgram.loc('u_screenRes'), width, height);
    gl.uniform2f(layerProgram.loc('u_offset'), 0, 0);
    gl.uniform1i(layerProgram.loc('u_tex'), 0);
    gl.uniform2f(layerProgram.loc('u_targetRes'), bgW, bgH);
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i];
      const slot = slots[i];
      const scale = Math.max(l.layoutW / slot.naturalW, l.layoutH / slot.naturalH);
      const drawW = slot.naturalW * scale;
      const drawH = slot.naturalH * scale;
      const offX = (l.layoutW - drawW) / 2;
      const offY = (l.layoutH - drawH) / 2;
      const coverScaleX = l.layoutW / drawW;
      const coverScaleY = l.layoutH / drawH;
      const coverOffsetX = -offX / drawW;
      const coverOffsetY = -offY / drawH;

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, slot.tex);
      gl.uniform2f(layerProgram.loc('u_layerSize'), l.layoutW, l.layoutH);
      gl.uniform4f(layerProgram.loc('u_inv'), l.invX, l.invY, l.invZ, l.invW);
      gl.uniform2f(layerProgram.loc('u_bias'), l.biasX, l.biasY);
      gl.uniform4f(layerProgram.loc('u_cover'), coverScaleX, coverScaleY, coverOffsetX, coverOffsetY);
      gl.uniform1f(layerProgram.loc('u_opacity'), l.opacity);
      gl.uniform1i(layerProgram.loc('u_clipType'), l.clipType);
      gl.uniform2f(layerProgram.loc('u_clipCenter'), l.clipCenterX, l.clipCenterY);
      gl.uniform2f(layerProgram.loc('u_clipRadius'), l.clipRadiusX, l.clipRadiusY);
      gl.uniform4f(layerProgram.loc('u_inset'), l.clipInset[0], l.clipInset[1], l.clipInset[2], l.clipInset[3]);
      gl.uniform1f(layerProgram.loc('u_insetRadius'), l.clipInsetRadius);
      gl.uniform2fv(layerProgram.loc('u_poly[0]'), l.clipPoly);
      gl.uniform1i(layerProgram.loc('u_polyCount'), l.clipPolyCount);
      gl.uniformMatrix3fv(layerProgram.loc('u_colorMatrix'), false, l.colorMatrix);
      gl.uniform3fv(layerProgram.loc('u_colorOffset'), l.colorOffset);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function fillLayerState(l, out) {
    out[0] = l.opacity;
    out[1] = l.layoutW;
    out[2] = l.layoutH;
    out[3] = l.invX;
    out[4] = l.invY;
    out[5] = l.invZ;
    out[6] = l.invW;
    out[7] = l.biasX;
    out[8] = l.biasY;
    out[9] = l.clipType;
    out[10] = l.clipCenterX;
    out[11] = l.clipCenterY;
    out[12] = l.clipRadiusX;
    out[13] = l.clipRadiusY;
    out[14] = l.clipInset[0];
    out[15] = l.clipInset[1];
    out[16] = l.clipInset[2];
    out[17] = l.clipInset[3];
    out[18] = l.clipInsetRadius;
    out[19] = l.clipPolyCount;
    for (let m = 0; m < 9; m++) out[20 + m] = l.colorMatrix[m];
    out[29] = l.colorOffset[0];
    out[30] = l.colorOffset[1];
    out[31] = l.colorOffset[2];
    out[32] = l.filterBlur;
    const polyLen = MAX_POLY_POINTS * 2;
    for (let p = 0; p < polyLen; p++) out[33 + p] = l.clipPoly[p];
  }

  // 比较当前图层状态与上一帧快照，返回是否需要重算背景场景
  function layersStateChanged(layers) {
    const count = layers.length;
    let changed = count !== lastStateKeys.length;
    for (let i = 0; i < count; i++) {
      const l = layers[i];
      fillLayerState(l, stateScratch);
      if (!changed && l.key !== lastStateKeys[i]) changed = true;
      let prev = lastStateValues[i];
      if (!prev) {
        prev = new Float64Array(STATE_FIELD_COUNT);
        lastStateValues[i] = prev;
        changed = true;
      }
      let layerChanged = false;
      for (let j = 0; j < STATE_FIELD_COUNT; j++) {
        if (stateScratch[j] !== prev[j]) {
          layerChanged = true;
          break;
        }
      }
      if (layerChanged) {
        prev.set(stateScratch);
        changed = true;
      }
      lastStateKeys[i] = l.key;
    }
    if (count < lastStateKeys.length) {
      lastStateKeys.length = count;
      lastStateValues.length = count;
      changed = true;
    }
    return changed;
  }

  // 预上传幻灯片中已加载的图片纹理（即使当前透明/隐藏），减少切换首帧上传卡顿
  function preloadOneImage(el, activeKeys) {
    if (!el || !el.complete || !el.naturalWidth) return;
    const src = el.currentSrc || el.src;
    if (!src || el.__bgPreloadedSrc === src) return;
    el.__bgPreloadedSrc = src;
    const key = `img:${src}`;
    if (key === failedKey) return;
    activeKeys.add(key);
    const slot = getLayerSlot(key, activeKeys);
    if (!slot || slot.key === key) return;
    uploadLayerTexture(slot, { el, kind: 'image', key });
  }

  function preloadSlideLayers(activeKeys) {
    const slide = document.querySelector('.background-layer .slide');
    if (!slide || slide.style.display === 'none') return;
    preloadOneImage(slide.querySelector('.current-image'), activeKeys);
    preloadOneImage(slide.querySelector('.next-image'), activeKeys);
    preloadOneImage(slide.querySelector('.prev-image'), activeKeys);
  }

  function prepare() {
    const width = getWidth();
    const height = getHeight();
    if (!width || !height) return false;
    const layers = collectBackgroundLayers();
    if (!layers) return false;
    for (let i = 0; i < layers.length; i++) {
      if (layers[i].key === failedKey) return false;
    }
    let videoLayer = null;
    for (let i = 0; i < layers.length; i++) {
      if (layers[i].kind === 'video') {
        videoLayer = layers[i];
        break;
      }
    }
    if (!videoLayer && videoEl) detachVideoSync();
    const videoDirty = !!videoLayer && (videoFrameDirty || !videoHasSync);

    const activeKeys = activeKeysScratch;
    activeKeys.clear();
    for (let i = 0; i < layers.length; i++) activeKeys.add(layers[i].key);
    const slots = slotsScratch;
    slots.length = 0;
    let needUpload = false;
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i];
      const slot = getLayerSlot(l.key, activeKeys);
      if (!slot) return false;
      slots.push(slot);
      if (l.kind === 'video') {
        if (slot.key !== l.key || videoDirty) needUpload = true;
      } else if (slot.key !== l.key) {
        needUpload = true;
      }
    }

    // 实时状态快照：切换动画期间变换/透明度/裁剪/滤镜逐帧变化，需要逐帧重算场景与模糊
    const stateChanged = layersStateChanged(layers);
    preloadSlideLayers(activeKeys);
    if (!needUpload && bgReady && !stateChanged) return true;

    if (needUpload) {
      for (let i = 0; i < layers.length; i++) {
        const l = layers[i];
        const slot = slots[i];
        const mustUpload = l.kind === 'video'
          ? (slot.key !== l.key || videoDirty)
          : slot.key !== l.key;
        if (mustUpload) {
          if (!uploadLayerTexture(slot, l)) return false;
        }
      }
    }
    if (videoLayer) videoFrameDirty = false;

    let filterBlur = 0;
    for (let i = 0; i < layers.length; i++) {
      if (layers[i].filterBlur > filterBlur) filterBlur = layers[i].filterBlur;
    }
    // 滤镜模糊与毛玻璃模糊叠加，按高斯方差合并等效半径
    blurSigma = Math.sqrt(baseBlurSigma * baseBlurSigma + filterBlur * filterBlur);
    renderLayers(layers, slots);
    if (!blurBackground(blurSigma)) return false;
    bgReady = true;
    return bgReady;
  }

  function resetForLayout() {
    lastStateKeys = [];
    lastStateValues = [];
    failedKey = '';
    bgReady = false;
    const slide = document.querySelector('.background-layer .slide');
    if (slide) {
      const imgs = ['.current-image', '.next-image', '.prev-image'];
      for (let i = 0; i < imgs.length; i++) {
        const el = slide.querySelector(imgs[i]);
        if (el) el.__bgPreloadedSrc = '';
      }
    }
    // 布局变化后背景纹理的裁剪映射需要重新计算，清空缓存键触发重新上传
    for (let i = 0; i < layerTextures.length; i++) {
      layerTextures[i].key = '';
    }
  }

  function dispose() {
    detachVideoSync();
    for (let i = 0; i < layerTextures.length; i++) {
      if (layerTextures[i].tex) gl.deleteTexture(layerTextures[i].tex);
    }
    layerTextures.length = 0;
    bgReady = false;
  }

  return {
    prepare,
    resetForLayout,
    dispose,
    isReady: () => bgReady,
    getBlurSigma: () => blurSigma,
  };
}
