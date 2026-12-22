import { createTexture } from './glUtils';

const MAX_POLY_POINTS = 12;

function parseLength(value, reference) {
  const text = String(value).trim();
  if (text.endsWith('%')) return (parseFloat(text) / 100) * reference;
  return parseFloat(text) || 0;
}

function identityMatrix() {
  return [1, 0, 0, 0, 1, 0, 0, 0, 1];
}

function multiplyMatrix(a, b) {
  const out = new Array(9);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      out[row * 3 + col] =
        a[row * 3] * b[col] +
        a[row * 3 + 1] * b[3 + col] +
        a[row * 3 + 2] * b[6 + col];
    }
  }
  return out;
}

// 颜色滤镜矩阵构造（均为 row-major，out = M * c + b）
function brightnessFilter(amount) {
  return { m: [amount, 0, 0, 0, amount, 0, 0, 0, amount], b: [0, 0, 0] };
}

function contrastFilter(amount) {
  const offset = 0.5 * (1 - amount);
  return { m: [amount, 0, 0, 0, amount, 0, 0, 0, amount], b: [offset, offset, offset] };
}

function saturateFilter(amount) {
  const lr = 0.2126;
  const lg = 0.7152;
  const lb = 0.0722;
  const inv = 1 - amount;
  return {
    m: [
      inv * lr + amount, inv * lg, inv * lb,
      inv * lr, inv * lg + amount, inv * lb,
      inv * lr, inv * lg, inv * lb + amount,
    ],
    b: [0, 0, 0],
  };
}

function grayscaleFilter(amount) {
  return saturateFilter(1 - amount);
}

function sepiaFilter(amount) {
  const inv = 1 - amount;
  const a = amount;
  return {
    m: [
      inv + a * 0.393, a * 0.769, a * 0.189,
      a * 0.349, inv + a * 0.686, a * 0.168,
      a * 0.272, a * 0.534, inv + a * 0.131,
    ],
    b: [0, 0, 0],
  };
}

function hueRotateFilter(rad) {
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    m: [
      0.213 + cos * 0.787 - sin * 0.213, 0.715 - cos * 0.715 - sin * 0.715, 0.072 - cos * 0.072 + sin * 0.928,
      0.213 - cos * 0.213 + sin * 0.143, 0.715 + cos * 0.285 + sin * 0.14, 0.072 - cos * 0.072 - sin * 0.283,
      0.213 - cos * 0.213 - sin * 0.787, 0.715 - cos * 0.715 + sin * 0.715, 0.072 + cos * 0.928 + sin * 0.072,
    ],
    b: [0, 0, 0],
  };
}

function invertFilter(amount) {
  const scale = 1 - 2 * amount;
  return { m: [scale, 0, 0, 0, scale, 0, 0, 0, scale], b: [amount, amount, amount] };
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
      layoutLeft: 0,
      layoutTop: 0,
      layoutW: getWidth(),
      layoutH: getHeight(),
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
      colorMatrix: new Float32Array(identityMatrix()),
      colorOffset: new Float32Array(3),
      filterBlur: 0,
    };
  }

  function parseTransform(cs, layerInfo) {
    const width = layerInfo.layoutW;
    const height = layerInfo.layoutH;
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
    // 解析 transform-origin（默认元素中心），让新动画使用任意原点也能自动还原
    let ox = width / 2;
    let oy = height / 2;
    const originText = cs.transformOrigin;
    if (originText && originText !== 'none') {
      const parts = originText.trim().split(/\s+/);
      if (parts.length >= 2) {
        ox = parseLength(parts[0], width);
        oy = parseLength(parts[1], height);
      }
    }
    const det = a * d - b * c || 1;
    const ia = d / det;
    const ib = -b / det;
    const ic = -c / det;
    const id = a / det;
    // 屏幕坐标 S = M*(L - O) + O + T + 布局偏移 P，反推 L = M^-1*S + bias
    const qx = layerInfo.layoutLeft + tx + ox;
    const qy = layerInfo.layoutTop + ty + oy;
    layerInfo.invX = ia;
    layerInfo.invY = ib;
    layerInfo.invZ = ic;
    layerInfo.invW = id;
    layerInfo.biasX = ox - (ia * qx + ic * qy);
    layerInfo.biasY = oy - (ib * qx + id * qy);
  }

  function parseClipPath(cp, layerInfo) {
    const width = layerInfo.layoutW;
    const height = layerInfo.layoutH;
    layerInfo.clipType = 0;
    if (!cp || cp === 'none') return;
    const start = cp.indexOf('(');
    const end = cp.lastIndexOf(')');
    if (start < 0 || end <= start) return;
    const name = cp.slice(0, start).trim().toLowerCase();
    const content = cp.slice(start + 1, end).trim();

    if (name === 'circle' || name === 'ellipse') {
      const parts = content.split(/\s+at\s+/i);
      const radiusTokens = parts[0].trim().split(/\s+/).filter(Boolean);
      const centerTokens = (parts[1] || '50% 50%').trim().split(/\s+/).filter(Boolean);
      const cx = parseLength(centerTokens[0] || '50%', width);
      const cy = parseLength(centerTokens[1] || centerTokens[0] || '50%', height);
      const radiusRef = Math.hypot(width, height) / Math.SQRT2;
      let rx;
      let ry;
      if (name === 'circle') {
        rx = ry = parseLength(radiusTokens[0] || '50%', radiusRef);
      } else {
        rx = parseLength(radiusTokens[0] || '50%', width);
        ry = parseLength(radiusTokens[1] || radiusTokens[0] || '50%', height);
      }
      layerInfo.clipType = 1;
      layerInfo.clipCenterX = cx;
      layerInfo.clipCenterY = cy;
      layerInfo.clipRadiusX = Math.max(rx, 0);
      layerInfo.clipRadiusY = Math.max(ry, 0);
      return;
    }

    if (name === 'inset') {
      const roundSplit = content.split(/\s+round\s+/i);
      const rectTokens = roundSplit[0].trim().split(/\s+/).filter(Boolean);
      const [topToken, rightToken, bottomToken, leftToken] = (() => {
        if (rectTokens.length === 1) return [rectTokens[0], rectTokens[0], rectTokens[0], rectTokens[0]];
        if (rectTokens.length === 2) return [rectTokens[0], rectTokens[1], rectTokens[0], rectTokens[1]];
        if (rectTokens.length === 3) return [rectTokens[0], rectTokens[1], rectTokens[2], rectTokens[1]];
        return [rectTokens[0], rectTokens[1], rectTokens[2], rectTokens[3]];
      })();
      const top = parseLength(topToken, height);
      const right = parseLength(rightToken, width);
      const bottom = parseLength(bottomToken, height);
      const left = parseLength(leftToken, width);
      layerInfo.clipType = 2;
      layerInfo.clipInset = [left, top, width - right, height - bottom];
      layerInfo.clipInsetRadius = 0;
      if (roundSplit[1]) {
        const radiusToken = roundSplit[1].trim().split(/\s+/)[0];
        layerInfo.clipInsetRadius = Math.max(parseLength(radiusToken, Math.min(width, height)), 0);
      }
      return;
    }

    if (name === 'polygon') {
      let body = content;
      const prefixMatch = body.match(/^(nonzero|evenodd)\s*,\s*/i);
      if (prefixMatch) body = body.slice(prefixMatch[0].length);
      const points = body.split(',').map((item) => item.trim()).filter(Boolean);
      const count = Math.min(points.length, MAX_POLY_POINTS);
      for (let i = 0; i < count; i++) {
        const tokens = points[i].split(/\s+/).filter(Boolean);
        if (tokens.length < 2) continue;
        layerInfo.clipPoly[i * 2] = parseLength(tokens[0], width);
        layerInfo.clipPoly[i * 2 + 1] = parseLength(tokens[1], height);
      }
      layerInfo.clipType = 3;
      layerInfo.clipPolyCount = count;
    }
  }

  function parseFilter(f, layerInfo) {
    let matrix = identityMatrix();
    let offset = [0, 0, 0];
    let blur = 0;
    if (f && f !== 'none') {
      const re = /([a-zA-Z-]+)\(([^)]*)\)/g;
      let match;
      while ((match = re.exec(f))) {
        const name = match[1].toLowerCase();
        const argText = match[2].trim();
        if (name === 'blur') {
          const value = parseLength(argText || '0', 1);
          if (value > blur) blur = value;
          continue;
        }
        if (name === 'hue-rotate') {
          let rad;
          if (argText.endsWith('rad')) rad = parseFloat(argText);
          else if (argText.endsWith('turn')) rad = parseFloat(argText) * Math.PI * 2;
          else rad = (parseFloat(argText) || 0) * (Math.PI / 180);
          const filter = hueRotateFilter(rad);
          const nextOffset = [
            filter.m[0] * offset[0] + filter.m[1] * offset[1] + filter.m[2] * offset[2] + filter.b[0],
            filter.m[3] * offset[0] + filter.m[4] * offset[1] + filter.m[5] * offset[2] + filter.b[1],
            filter.m[6] * offset[0] + filter.m[7] * offset[1] + filter.m[8] * offset[2] + filter.b[2],
          ];
          matrix = multiplyMatrix(filter.m, matrix);
          offset = nextOffset;
          continue;
        }
        let amount = argText === '' ? 1 : parseFloat(argText);
        if (!Number.isFinite(amount)) amount = 1;
        if (argText.endsWith('%')) amount /= 100;
        let filter = null;
        if (name === 'brightness') filter = brightnessFilter(amount);
        else if (name === 'contrast') filter = contrastFilter(amount);
        else if (name === 'saturate') filter = saturateFilter(amount);
        else if (name === 'grayscale') filter = grayscaleFilter(amount);
        else if (name === 'sepia') filter = sepiaFilter(amount);
        else if (name === 'invert') filter = invertFilter(amount);
        if (!filter) continue;
        const nextOffset = [
          filter.m[0] * offset[0] + filter.m[1] * offset[1] + filter.m[2] * offset[2] + filter.b[0],
          filter.m[3] * offset[0] + filter.m[4] * offset[1] + filter.m[5] * offset[2] + filter.b[1],
          filter.m[6] * offset[0] + filter.m[7] * offset[1] + filter.m[8] * offset[2] + filter.b[2],
        ];
        matrix = multiplyMatrix(filter.m, matrix);
        offset = nextOffset;
      }
    }
    for (let i = 0; i < 9; i++) layerInfo.colorMatrix[i] = matrix[i];
    layerInfo.colorOffset[0] = offset[0];
    layerInfo.colorOffset[1] = offset[1];
    layerInfo.colorOffset[2] = offset[2];
    layerInfo.filterBlur = blur;
  }

  // 解析元素的 CSS 实时状态（布局盒、透明度、变换、裁剪、滤镜），供 WebGL 复现切换动画
  function applyStyleState(layerInfo, cs, el) {
    const opacity = parseFloat(cs.opacity);
    layerInfo.opacity = Number.isFinite(opacity) ? Math.min(Math.max(opacity, 0), 1) : 1;
    layerInfo.layoutW = el.offsetWidth || getWidth();
    layerInfo.layoutH = el.offsetHeight || getHeight();
    layerInfo.layoutLeft = el.offsetLeft || 0;
    layerInfo.layoutTop = el.offsetTop || 0;
    parseTransform(cs, layerInfo);
    parseClipPath(cs.clipPath, layerInfo);
    parseFilter(cs.filter, layerInfo);
  }

  // 读取当前背景可见图层（支持静态图、幻灯片切换中的多层动画、视频）
  function collectBackgroundLayers() {
    const layer = document.querySelector('.background-layer');
    if (!layer || layer.offsetParent === null) return null;
    const staticImg = layer.querySelector('img.static');
    if (isVisible(staticImg) && staticImg.complete && staticImg.naturalWidth > 0) {
      const src = staticImg.currentSrc || staticImg.src;
      const info = createLayerInfo(staticImg, 'image', `img:${src}`);
      applyStyleState(info, getComputedStyle(staticImg), staticImg);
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
        applyStyleState(info, cs, el);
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

  function buildStateKey(layers) {
    let key = '';
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i];
      key += `${l.key}|${l.opacity.toFixed(3)}|${l.layoutW.toFixed(1)},${l.layoutH.toFixed(1)}|${l.invX.toFixed(4)},${l.invY.toFixed(4)},${l.invZ.toFixed(4)},${l.invW.toFixed(4)}|${l.biasX.toFixed(2)},${l.biasY.toFixed(2)}|${l.clipType},${l.clipCenterX.toFixed(1)},${l.clipCenterY.toFixed(1)},${l.clipRadiusX.toFixed(1)},${l.clipRadiusY.toFixed(1)},${l.clipInset[0].toFixed(1)},${l.clipInset[1].toFixed(1)},${l.clipInset[2].toFixed(1)},${l.clipInset[3].toFixed(1)},${l.clipInsetRadius.toFixed(1)},${l.clipPolyCount}`;
      if (l.clipType === 3) {
        for (let p = 0; p < l.clipPolyCount * 2; p++) key += `,${l.clipPoly[p].toFixed(1)}`;
      }
      key += `|`;
      for (let m = 0; m < 9; m++) key += `${l.colorMatrix[m].toFixed(3)},`;
      key += `${l.colorOffset[0].toFixed(3)},${l.colorOffset[1].toFixed(3)},${l.colorOffset[2].toFixed(3)}|${l.filterBlur.toFixed(2)};`;
    }
    return key;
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

    // 实时状态签名：切换动画期间变换/透明度/裁剪/滤镜逐帧变化，需要逐帧重算场景与模糊
    const stateKey = buildStateKey(layers);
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
