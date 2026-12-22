import { createTexture } from './glUtils';

const MAX_POLY_POINTS = 12;

function parseLength(value, reference) {
  const text = String(value).trim();
  if (text.endsWith('%')) return (parseFloat(text) / 100) * reference;
  return parseFloat(text) || 0;
}

// 直接解析字符串区间内的长度值（px/%），避免 slice 产生临时字符串
function parseLengthRange(text, start, end, reference) {
  while (start < end && text.charCodeAt(start) <= 32) start++;
  while (end > start && text.charCodeAt(end - 1) <= 32) end--;
  if (start >= end) return 0;
  let i = start;
  let sign = 1;
  if (text.charCodeAt(i) === 45) {
    sign = -1;
    i++;
  } else if (text.charCodeAt(i) === 43) {
    i++;
  }
  let value = 0;
  let hasDigit = false;
  while (i < end) {
    const c = text.charCodeAt(i);
    if (c >= 48 && c <= 57) {
      value = value * 10 + (c - 48);
      hasDigit = true;
      i++;
    } else {
      break;
    }
  }
  if (i < end && text.charCodeAt(i) === 46) {
    i++;
    let frac = 0.1;
    while (i < end) {
      const c = text.charCodeAt(i);
      if (c >= 48 && c <= 57) {
        value += (c - 48) * frac;
        frac *= 0.1;
        hasDigit = true;
        i++;
      } else {
        break;
      }
    }
  }
  if (!hasDigit) return 0;
  const result = sign * value;
  if (i < end && text.charCodeAt(i) === 37) {
    return (result / 100) * reference;
  }
  return result;
}

const numberScratch = new Float64Array(16);

// 解析区间内的数字列表（逗号/空白分隔，支持负号与指数），结果写入复用缓冲区
function parseNumbersRange(text, start, end, out, maxCount) {
  let count = 0;
  let i = start;
  while (i < end && count < maxCount) {
    let c = text.charCodeAt(i);
    while (i < end && (c <= 32 || c === 44)) {
      i++;
      c = i < end ? text.charCodeAt(i) : 0;
    }
    if (i >= end) break;
    let sign = 1;
    c = text.charCodeAt(i);
    if (c === 45) {
      sign = -1;
      i++;
    } else if (c === 43) {
      i++;
    }
    let value = 0;
    let hasDigit = false;
    while (i < end) {
      c = text.charCodeAt(i);
      if (c >= 48 && c <= 57) {
        value = value * 10 + (c - 48);
        hasDigit = true;
        i++;
      } else {
        break;
      }
    }
    if (i < end && text.charCodeAt(i) === 46) {
      i++;
      let frac = 0.1;
      while (i < end) {
        c = text.charCodeAt(i);
        if (c >= 48 && c <= 57) {
          value += (c - 48) * frac;
          frac *= 0.1;
          hasDigit = true;
          i++;
        } else {
          break;
        }
      }
    }
    if (hasDigit && i < end && (text.charCodeAt(i) === 101 || text.charCodeAt(i) === 69)) {
      let j = i + 1;
      let expSign = 1;
      if (j < end && (text.charCodeAt(j) === 45 || text.charCodeAt(j) === 43)) {
        if (text.charCodeAt(j) === 45) expSign = -1;
        j++;
      }
      let exp = 0;
      let expDigit = false;
      while (j < end) {
        c = text.charCodeAt(j);
        if (c >= 48 && c <= 57) {
          exp = exp * 10 + (c - 48);
          expDigit = true;
          j++;
        } else {
          break;
        }
      }
      if (expDigit) {
        value *= Math.pow(10, expSign * exp);
        i = j;
      }
    }
    if (hasDigit) {
      out[count++] = sign * value;
    } else {
      i++;
    }
  }
  return count;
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
      if (t.startsWith('matrix(')) {
        const count = parseNumbersRange(t, 7, t.length - 1, numberScratch, 6);
        if (count === 6) {
          a = numberScratch[0];
          b = numberScratch[1];
          c = numberScratch[2];
          d = numberScratch[3];
          tx = numberScratch[4];
          ty = numberScratch[5];
        }
      } else if (t.startsWith('matrix3d(')) {
        const count = parseNumbersRange(t, 9, t.length - 1, numberScratch, 16);
        if (count === 16) {
          a = numberScratch[0];
          b = numberScratch[1];
          c = numberScratch[4];
          d = numberScratch[5];
          tx = numberScratch[12];
          ty = numberScratch[13];
        }
      }
    }
    // 解析 transform-origin（默认元素中心），让新动画使用任意原点也能自动还原
    let ox = width / 2;
    let oy = height / 2;
    const originText = cs.transformOrigin;
    if (originText && originText !== 'none') {
      const len = originText.length;
      let i = 0;
      while (i < len && originText.charCodeAt(i) <= 32) i++;
      const s1 = i;
      while (i < len && originText.charCodeAt(i) > 32) i++;
      const e1 = i;
      while (i < len && originText.charCodeAt(i) <= 32) i++;
      const s2 = i;
      while (i < len && originText.charCodeAt(i) > 32) i++;
      const e2 = i;
      if (s1 < e1 && s2 < e2) {
        ox = parseLengthRange(originText, s1, e1, width);
        oy = parseLengthRange(originText, s2, e2, height);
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

    if (name === 'circle' || name === 'ellipse') {
      // 直接在原字符串区间解析，避免每帧 slice / 正则匹配产生临时数组和字符串
      let s = start + 1;
      let e = end;
      while (s < e && cp.charCodeAt(s) <= 32) s++;
      while (e > s && cp.charCodeAt(e - 1) <= 32) e--;
      let atPos = -1;
      for (let i = s; i + 1 < e; i++) {
        const c1 = cp.charCodeAt(i);
        const c2 = cp.charCodeAt(i + 1);
        if (
          (c1 === 97 || c1 === 65) && (c2 === 116 || c2 === 84) &&
          i > s && cp.charCodeAt(i - 1) <= 32 &&
          (i + 2 >= e || cp.charCodeAt(i + 2) <= 32)
        ) {
          atPos = i;
          break;
        }
      }
      const rEnd = atPos >= 0 ? atPos : e;
      let p = s;
      while (p < rEnd && cp.charCodeAt(p) <= 32) p++;
      const r1Start = p;
      while (p < rEnd && cp.charCodeAt(p) > 32) p++;
      const r1End = p;
      while (p < rEnd && cp.charCodeAt(p) <= 32) p++;
      const r2Start = p;
      while (p < rEnd && cp.charCodeAt(p) > 32) p++;
      const r2End = p;
      const radiusRef = Math.hypot(width, height) / Math.SQRT2;
      let r1;
      let r2;
      if (name === 'circle') {
        r1 = r1Start < r1End ? parseLengthRange(cp, r1Start, r1End, radiusRef) : radiusRef * 0.5;
        r2 = r1;
      } else {
        r1 = r1Start < r1End ? parseLengthRange(cp, r1Start, r1End, width) : width * 0.5;
        r2 = r2Start < r2End ? parseLengthRange(cp, r2Start, r2End, height) : r1;
      }
      let cx = width * 0.5;
      let cy = height * 0.5;
      if (atPos >= 0) {
        let q = atPos + 2;
        while (q < e && cp.charCodeAt(q) <= 32) q++;
        const c1Start = q;
        while (q < e && cp.charCodeAt(q) > 32) q++;
        const c1End = q;
        while (q < e && cp.charCodeAt(q) <= 32) q++;
        const c2Start = q;
        while (q < e && cp.charCodeAt(q) > 32) q++;
        const c2End = q;
        if (c1Start < c1End) {
          cx = parseLengthRange(cp, c1Start, c1End, width);
          cy = c2Start < c2End
            ? parseLengthRange(cp, c2Start, c2End, height)
            : parseLengthRange(cp, c1Start, c1End, height);
        }
      }
      layerInfo.clipType = 1;
      layerInfo.clipCenterX = cx;
      layerInfo.clipCenterY = cy;
      layerInfo.clipRadiusX = Math.max(r1, 0);
      layerInfo.clipRadiusY = Math.max(r2, 0);
      return;
    }

    const content = cp.slice(start + 1, end).trim();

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
      layerInfo.clipInset[0] = left;
      layerInfo.clipInset[1] = top;
      layerInfo.clipInset[2] = width - right;
      layerInfo.clipInset[3] = height - bottom;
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

  function resetColorFilter(layerInfo) {
    const m = layerInfo.colorMatrix;
    m[0] = 1; m[1] = 0; m[2] = 0;
    m[3] = 0; m[4] = 1; m[5] = 0;
    m[6] = 0; m[7] = 0; m[8] = 1;
    layerInfo.colorOffset[0] = 0;
    layerInfo.colorOffset[1] = 0;
    layerInfo.colorOffset[2] = 0;
    layerInfo.filterBlur = 0;
  }

  function parseFilter(f, layerInfo) {
    if (!f || f === 'none') {
      resetColorFilter(layerInfo);
      return;
    }
    // 常见路径：只有 blur() 时无需颜色矩阵计算与临时分配
    if (f.indexOf('blur(') === 0 && f.charAt(f.length - 1) === ')' && f.indexOf('(', 5) === -1) {
      resetColorFilter(layerInfo);
      layerInfo.filterBlur = Math.max(parseLengthRange(f, 5, f.length - 1, 1), 0);
      return;
    }
    resetColorFilter(layerInfo);
    let matrix = identityMatrix();
    let offset = [0, 0, 0];
    const re = /([a-zA-Z-]+)\(([^)]*)\)/g;
    let match;
    while ((match = re.exec(f))) {
      const name = match[1].toLowerCase();
      const argText = match[2].trim();
      if (name === 'blur') {
        const value = parseLength(argText || '0', 1);
        if (value > layerInfo.filterBlur) layerInfo.filterBlur = value;
        continue;
      }
      let filter = null;
      if (name === 'hue-rotate') {
        let rad;
        if (argText.endsWith('rad')) rad = parseFloat(argText);
        else if (argText.endsWith('turn')) rad = parseFloat(argText) * Math.PI * 2;
        else rad = (parseFloat(argText) || 0) * (Math.PI / 180);
        filter = hueRotateFilter(rad);
      } else {
        let amount = argText === '' ? 1 : parseFloat(argText);
        if (!Number.isFinite(amount)) amount = 1;
        if (argText.endsWith('%')) amount /= 100;
        if (name === 'brightness') filter = brightnessFilter(amount);
        else if (name === 'contrast') filter = contrastFilter(amount);
        else if (name === 'saturate') filter = saturateFilter(amount);
        else if (name === 'grayscale') filter = grayscaleFilter(amount);
        else if (name === 'sepia') filter = sepiaFilter(amount);
        else if (name === 'invert') filter = invertFilter(amount);
      }
      if (!filter) continue;
      const nextOffset = [
        filter.m[0] * offset[0] + filter.m[1] * offset[1] + filter.m[2] * offset[2] + filter.b[0],
        filter.m[3] * offset[0] + filter.m[4] * offset[1] + filter.m[5] * offset[2] + filter.b[1],
        filter.m[6] * offset[0] + filter.m[7] * offset[1] + filter.m[8] * offset[2] + filter.b[2],
      ];
      matrix = multiplyMatrix(filter.m, matrix);
      offset = nextOffset;
    }
    for (let i = 0; i < 9; i++) layerInfo.colorMatrix[i] = matrix[i];
    layerInfo.colorOffset[0] = offset[0];
    layerInfo.colorOffset[1] = offset[1];
    layerInfo.colorOffset[2] = offset[2];
  }

  // 缓存图层布局盒，避免过渡期间每帧读取 offset* 强制布局；仅视口或内联布局变化时重新读取
  const layoutCache = new WeakMap();
  function getLayoutBox(el) {
    const vw = getWidth();
    const vh = getHeight();
    const inline = `${el.style.width}|${el.style.height}|${el.style.left}|${el.style.top}`;
    let box = layoutCache.get(el);
    if (!box || box.vw !== vw || box.vh !== vh || box.inline !== inline) {
      box = {
        w: el.offsetWidth || vw,
        h: el.offsetHeight || vh,
        left: el.offsetLeft || 0,
        top: el.offsetTop || 0,
        vw,
        vh,
        inline,
      };
      layoutCache.set(el, box);
    }
    return box;
  }

  // 解析元素的 CSS 实时状态（布局盒、透明度、变换、裁剪、滤镜），供 WebGL 复现切换动画
  function applyStyleState(layerInfo, cs, el) {
    const opacity = parseFloat(cs.opacity);
    layerInfo.opacity = Number.isFinite(opacity) ? Math.min(Math.max(opacity, 0), 1) : 1;
    const box = getLayoutBox(el);
    layerInfo.layoutW = box.w;
    layerInfo.layoutH = box.h;
    layerInfo.layoutLeft = box.left;
    layerInfo.layoutTop = box.top;
    parseTransform(cs, layerInfo);
    parseClipPath(cs.clipPath, layerInfo);
    parseFilter(cs.filter, layerInfo);
  }

  const layerList = [];
  const activeKeysScratch = new Set();
  const slotsScratch = [];
  const SLIDE_LAYER_CLASSES = ['.current-image', '.next-image', '.prev-image'];
  function compareLayerOrder(a, b) {
    return a.z - b.z || a.order - b.order;
  }

  function isRedundantCurrent(layer, layers) {
    if (!layer.el.classList.contains('current-image')) return false;
    for (let i = 0; i < layers.length; i++) {
      const other = layers[i];
      if (other !== layer && other.key === layer.key && other.opacity >= 0.999 && other.clipType === 0) {
        return true;
      }
    }
    return false;
  }

  // 读取当前背景可见图层（支持静态图、幻灯片切换中的多层动画、视频）
  function collectBackgroundLayers() {
    layerList.length = 0;
    const layer = document.querySelector('.background-layer');
    if (!layer || layer.offsetParent === null) return null;
    const staticImg = layer.querySelector('img.static');
    if (isVisible(staticImg) && staticImg.complete && staticImg.naturalWidth > 0) {
      const src = staticImg.currentSrc || staticImg.src;
      // 静态背景没有过渡动画，直接使用默认整屏布局，跳过每帧样式与布局读取
      layerList.push(createLayerInfo(staticImg, 'image', `img:${src}`));
      return layerList;
    }
    const slide = layer.querySelector('.slide');
    if (slide && isVisible(slide)) {
      for (let i = 0; i < SLIDE_LAYER_CLASSES.length; i++) {
        const el = slide.querySelector(SLIDE_LAYER_CLASSES[i]);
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
        layerList.push(info);
      }
      if (layerList.length) {
        layerList.sort(compareLayerOrder);
        // 过渡期间 current-image 与上层 next-image 是同一张图且被完全覆盖，跳过可减少一层合成开销
        let write = 0;
        for (let i = 0; i < layerList.length; i++) {
          const l = layerList[i];
          if (!isRedundantCurrent(l, layerList)) {
            layerList[write++] = l;
          }
        }
        layerList.length = write;
        return layerList;
      }
    }
    const video = layer.querySelector('#videoContainer video');
    if (isVisible(video) && video.readyState >= 2 && video.videoWidth > 0) {
      const src = video.currentSrc || video.src;
      attachVideoSync(video);
      layerList.push(createLayerInfo(video, 'video', `video:${src}`));
      return layerList;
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
    if (!slide || !isVisible(slide)) return;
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
