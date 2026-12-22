import { createTexture } from './glUtils';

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
  let lastStateKey = '';
  let blurSigma = baseBlurSigma;
  const layerTextures = [];
  let videoEl = null;
  let videoSyncHandle = 0;
  let videoFrameDirty = false;
  let videoHasSync = false;

  function isVisible(el) {
    return !!(el && el.offsetParent !== null && el.getClientRects().length > 0);
  }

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

  function createLayerInfo(el, kind, key) {
    return {
      el,
      kind,
      key,
      opacity: 1,
      z: 0,
      order: 0,
      invX: 1,
      invY: 0,
      invZ: 0,
      invW: 1,
      biasX: 0,
      biasY: 0,
      clipCenterX: 0,
      clipCenterY: 0,
      clipRadius: -1,
      filterBlur: 0,
    };
  }

  // 解析元素的 CSS 实时状态（透明度、变换、圆形裁剪、模糊滤镜），供 WebGL 复现切换动画
  function applyStyleState(layerInfo, cs) {
    const width = getWidth();
    const height = getHeight();
    const opacity = parseFloat(cs.opacity);
    layerInfo.opacity = Number.isFinite(opacity) ? Math.min(Math.max(opacity, 0), 1) : 1;
    let a = 1;
    let b = 0;
    let c = 0;
    let d = 1;
    let tx = 0;
    let ty = 0;
    const t = cs.transform;
    if (t && t !== 'none') {
      const m2 = t.match(/^matrix\(([^)]+)\)$/);
      const m3 = t.match(/^matrix3d\(([^)]+)\)$/);
      if (m2) {
        const v = m2[1].split(',').map(Number);
        if (v.length === 6) {
          a = v[0];
          b = v[1];
          c = v[2];
          d = v[3];
          tx = v[4];
          ty = v[5];
        }
      } else if (m3) {
        const v = m3[1].split(',').map(Number);
        if (v.length === 16) {
          a = v[0];
          b = v[1];
          c = v[4];
          d = v[5];
          tx = v[12];
          ty = v[13];
        }
      }
    }
    const det = a * d - b * c || 1;
    const ia = d / det;
    const ib = -b / det;
    const ic = -c / det;
    const id = a / det;
    const ox = width / 2;
    const oy = height / 2;
    // CSS 变换围绕元素中心：S = M * L + (O - M * O + T)，求逆得到 L = M^-1 * S + bias
    const cx = ox - (a * ox + c * oy) + tx;
    const cy = oy - (b * ox + d * oy) + ty;
    layerInfo.invX = ia;
    layerInfo.invY = ib;
    layerInfo.invZ = ic;
    layerInfo.invW = id;
    layerInfo.biasX = -(ia * cx + ic * cy);
    layerInfo.biasY = -(ib * cx + id * cy);
    layerInfo.clipRadius = -1;
    const cp = cs.clipPath;
    if (cp && cp !== 'none') {
      const m = cp.match(/circle\(\s*([\d.]+)(%|px)\s+at\s+([\d.]+)(%|px)\s+([\d.]+)(%|px)\s*\)/);
      if (m) {
        const ref = Math.hypot(width, height) / Math.SQRT2;
        const radius = m[2] === '%' ? (parseFloat(m[1]) / 100) * ref : parseFloat(m[1]);
        const clipX = m[4] === '%' ? (parseFloat(m[3]) / 100) * width : parseFloat(m[3]);
        const clipY = m[6] === '%' ? (parseFloat(m[5]) / 100) * height : parseFloat(m[5]);
        if (radius >= 0) {
          layerInfo.clipRadius = radius;
          layerInfo.clipCenterX = clipX;
          layerInfo.clipCenterY = clipY;
        }
      }
    }
    layerInfo.filterBlur = 0;
    const f = cs.filter;
    if (f && f !== 'none') {
      const fm = f.match(/blur\(\s*([\d.]+)px\s*\)/);
      if (fm) layerInfo.filterBlur = parseFloat(fm[1]) || 0;
    }
  }

  // 读取当前背景可见图层（支持静态图、幻灯片切换中的多层动画、视频）
  function collectBackgroundLayers() {
    const layer = document.querySelector('.background-layer');
    if (!layer || layer.offsetParent === null) return null;
    const staticImg = layer.querySelector('img.static');
    if (isVisible(staticImg) && staticImg.complete && staticImg.naturalWidth > 0) {
      const src = staticImg.currentSrc || staticImg.src;
      const info = createLayerInfo(staticImg, 'image', `img:${src}`);
      applyStyleState(info, getComputedStyle(staticImg));
      return [info];
    }
    const slide = layer.querySelector('.slide');
    if (slide && isVisible(slide)) {
      const els = [
        slide.querySelector('.current-image'),
        slide.querySelector('.next-image'),
        slide.querySelector('.prev-image'),
      ];
      const layers = [];
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        if (!el || !el.complete || !el.naturalWidth) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const opacity = parseFloat(cs.opacity);
        if (!(opacity > 0.001)) continue;
        const src = el.currentSrc || el.src;
        const info = createLayerInfo(el, 'image', `img:${src}`);
        info.order = i;
        const z = parseInt(cs.zIndex, 10);
        info.z = Number.isFinite(z) ? z : 0;
        applyStyleState(info, cs);
        layers.push(info);
      }
      if (layers.length) {
        layers.sort((a, b) => a.z - b.z || a.order - b.order);
        return layers;
      }
    }
    const video = layer.querySelector('#videoContainer video');
    if (isVisible(video) && video.readyState >= 2 && video.videoWidth > 0) {
      const src = video.currentSrc || video.src;
      attachVideoSync(video);
      return [createLayerInfo(video, 'video', `video:${src}`)];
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
        coverScaleX: 1,
        coverScaleY: 1,
        coverOffsetX: 0,
        coverOffsetY: 0,
      };
      layerTextures.push(slot);
    }
    return slot;
  }

  function uploadLayerTexture(slot, layerInfo) {
    const width = getWidth();
    const height = getHeight();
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
    const scale = Math.max(width / sw, height / sh);
    const drawW = sw * scale;
    const drawH = sh * scale;
    const offX = (width - drawW) / 2;
    const offY = (height - drawH) / 2;
    slot.coverScaleX = width / drawW;
    slot.coverScaleY = height / drawH;
    slot.coverOffsetX = -offX / drawW;
    slot.coverOffsetY = -offY / drawH;
    return true;
  }

  // 按图层顺序把实时背景状态合成到低分辨率场景（4x4 盒式降采样 + CSS 变换/透明度/裁剪）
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
    gl.uniform2f(layerProgram.loc('u_offset'), 0, 0);
    gl.uniform1i(layerProgram.loc('u_tex'), 0);
    gl.uniform2f(layerProgram.loc('u_targetRes'), bgW, bgH);
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i];
      const slot = slots[i];
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, slot.tex);
      gl.uniform4f(layerProgram.loc('u_inv'), l.invX, l.invY, l.invZ, l.invW);
      gl.uniform2f(layerProgram.loc('u_bias'), l.biasX, l.biasY);
      gl.uniform4f(
        layerProgram.loc('u_cover'),
        slot.coverScaleX,
        slot.coverScaleY,
        slot.coverOffsetX,
        slot.coverOffsetY
      );
      gl.uniform1f(layerProgram.loc('u_opacity'), l.opacity);
      gl.uniform2f(layerProgram.loc('u_clipCenter'), l.clipCenterX, l.clipCenterY);
      gl.uniform1f(layerProgram.loc('u_clipRadius'), l.clipRadius);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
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

    const activeKeys = new Set();
    for (let i = 0; i < layers.length; i++) activeKeys.add(layers[i].key);
    const slots = [];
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

    // 实时状态签名：切换动画期间变换/透明度/裁剪/模糊逐帧变化，需要逐帧重算场景与模糊
    let stateKey = '';
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i];
      stateKey += `${l.key}|${l.opacity.toFixed(3)}|${l.invX.toFixed(4)},${l.invY.toFixed(4)},${l.invZ.toFixed(4)},${l.invW.toFixed(4)}|${l.biasX.toFixed(2)},${l.biasY.toFixed(2)}|${l.clipCenterX.toFixed(2)},${l.clipCenterY.toFixed(2)},${l.clipRadius.toFixed(2)}|${l.filterBlur.toFixed(2)};`;
    }
    if (!needUpload && bgReady && stateKey === lastStateKey) return true;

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
    lastStateKey = stateKey;
    bgReady = true;
    return bgReady;
  }

  function resetForLayout() {
    lastStateKey = '';
    failedKey = '';
    bgReady = false;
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
