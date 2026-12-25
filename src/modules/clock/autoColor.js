// 时钟自动配色：采样当前可见背景，提取与背景有足够对比度的主题色
const SAMPLE_WIDTH = 48;
const SAMPLE_HEIGHT = 27;
const CONTRAST_TARGET = 4.5;
const HUE_MIN_CONFIDENCE = 0.35;
const HUE_MIN_SATURATION = 0.18;

let canvas = null;
let ctx = null;

function getContext() {
  if (ctx) return ctx;
  if (typeof document === 'undefined') return null;
  canvas = document.createElement('canvas');
  canvas.width = SAMPLE_WIDTH;
  canvas.height = SAMPLE_HEIGHT;
  ctx = canvas.getContext('2d', { willReadFrequently: true });
  return ctx;
}

// 找到当前实际显示在屏幕上的背景元素（与背景模块的图层状态保持一致）
function findVisibleBackground() {
  const layer = document.querySelector('.background-layer');
  if (!layer || layer.style.display === 'none') {
    return null;
  }
  const staticImg = layer.querySelector('img.static');
  if (staticImg && staticImg.style.display !== 'none' && staticImg.complete && staticImg.naturalWidth > 0) {
    return {
      el: staticImg,
      width: staticImg.naturalWidth,
      height: staticImg.naturalHeight,
      key: `static:${staticImg.currentSrc || staticImg.src}`,
      isVideo: false,
    };
  }
  const slide = layer.querySelector('.slide');
  if (slide && slide.style.display !== 'none') {
    const current = slide.querySelector('.current-image');
    const src = current ? (current.currentSrc || current.src) : '';
    if (current && current.complete && current.naturalWidth > 0 && src) {
      return {
        el: current,
        width: current.naturalWidth,
        height: current.naturalHeight,
        key: `slide:${src}`,
        isVideo: false,
      };
    }
    return null;
  }
  const videoContainer = layer.querySelector('#videoContainer');
  if (videoContainer && videoContainer.style.display !== 'none') {
    const video = videoContainer.querySelector('video');
    if (video && video.readyState >= 2 && video.videoWidth > 0) {
      return {
        el: video,
        width: video.videoWidth,
        height: video.videoHeight,
        key: `video:${video.currentSrc || video.src}`,
        isVideo: true,
      };
    }
  }
  return null;
}

// 采样区域：取时间与日期区域整体所在的屏幕范围（日期绝对定位在时钟下方，需单独合并），时钟不可见时退回全屏
function getViewportRegion() {
  const vw = window.innerWidth || 1;
  const vh = window.innerHeight || 1;
  const wrapper = document.querySelector('.clock-layer .clock-wrapper');
  if (wrapper) {
    const rects = [];
    const clockRect = wrapper.getBoundingClientRect();
    if (clockRect.width > 0 && clockRect.height > 0) {
      rects.push(clockRect);
    }
    const dateEl = wrapper.querySelector('.date-wrapper');
    if (dateEl) {
      const dateRect = dateEl.getBoundingClientRect();
      if (dateRect.width > 0 && dateRect.height > 0) {
        rects.push(dateRect);
      }
    }
    if (rects.length) {
      let left = Infinity;
      let top = Infinity;
      let right = -Infinity;
      let bottom = -Infinity;
      rects.forEach((rect) => {
        left = Math.min(left, rect.left);
        top = Math.min(top, rect.top);
        right = Math.max(right, rect.right);
        bottom = Math.max(bottom, rect.bottom);
      });
      const padX = (right - left) * 0.12 + 24;
      const padY = (bottom - top) * 0.15 + 24;
      const x = Math.max(0, left - padX);
      const y = Math.max(0, top - padY);
      const maxRight = Math.min(vw, right + padX);
      const maxBottom = Math.min(vh, bottom + padY);
      if (maxRight - x > 1 && maxBottom - y > 1) {
        return { x, y, width: maxRight - x, height: maxBottom - y };
      }
    }
  }
  return { x: 0, y: 0, width: vw, height: vh };
}

// 按背景 object-fit: cover 的铺满规则，把屏幕区域映射回源图像素区域
function mapRegionToSource(region, source) {
  const vw = window.innerWidth || 1;
  const vh = window.innerHeight || 1;
  const scale = Math.max(vw / source.width, vh / source.height);
  const offsetX = (vw - source.width * scale) / 2;
  const offsetY = (vh - source.height * scale) / 2;
  const sx = Math.max(0, (region.x - offsetX) / scale);
  const sy = Math.max(0, (region.y - offsetY) / scale);
  const sx2 = Math.min(source.width, (region.x + region.width - offsetX) / scale);
  const sy2 = Math.min(source.height, (region.y + region.height - offsetY) / scale);
  if (sx2 - sx < 1 || sy2 - sy < 1) {
    return { x: 0, y: 0, width: source.width, height: source.height };
  }
  return { x: sx, y: sy, width: sx2 - sx, height: sy2 - sy };
}

function readSample(source, region) {
  const context = getContext();
  if (!context) return null;
  const rect = mapRegionToSource(region, source);
  try {
    context.clearRect(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
    context.drawImage(source.el, rect.x, rect.y, rect.width, rect.height, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
    return context.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT).data;
  } catch (e) {
    // 跨域资源会污染画布导致无法读取像素，交由调用方回退到手动颜色
    return null;
  }
}

function srgbToLinear(value) {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function relativeLuminance(r, g, b) {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

function contrastRatio(a, b) {
  const high = Math.max(a, b);
  const low = Math.min(a, b);
  return (high + 0.05) / (low + 0.05);
}

function hslToRgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) {
    [r, g, b] = [c, x, 0];
  } else if (h < 120) {
    [r, g, b] = [x, c, 0];
  } else if (h < 180) {
    [r, g, b] = [0, c, x];
  } else if (h < 240) {
    [r, g, b] = [0, x, c];
  } else if (h < 300) {
    [r, g, b] = [x, 0, c];
  } else {
    [r, g, b] = [c, 0, x];
  }
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

// 从采样像素提取背景平均亮度与主色相，再生成明暗方向合适、且满足对比度的主题色
function deriveThemeColor(data) {
  const pixelCount = data.length / 4;
  if (!pixelCount) return null;
  let luminanceSum = 0;
  let hueX = 0;
  let hueY = 0;
  let satWeightSum = 0;
  let satSum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    luminanceSum += relativeLuminance(r, g, b);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    if (delta <= 10) continue;
    let hue;
    if (max === r) {
      hue = ((g - b) / delta) % 6;
    } else if (max === g) {
      hue = (b - r) / delta + 2;
    } else {
      hue = (r - g) / delta + 4;
    }
    hue = (hue * 60 + 360) % 360;
    const sat = max === 0 ? 0 : delta / max;
    const weight = sat * sat;
    const rad = (hue * Math.PI) / 180;
    hueX += Math.cos(rad) * weight;
    hueY += Math.sin(rad) * weight;
    satWeightSum += weight;
    satSum += sat * weight;
  }
  const bgLuminance = luminanceSum / pixelCount;
  const whiteContrast = contrastRatio(1, bgLuminance);
  const blackContrast = contrastRatio(0, bgLuminance);
  // 选择对比度更高的明暗方向：暗背景用浅色字，亮背景用深色字
  const useLightText = whiteContrast >= blackContrast;
  let hue = 0;
  let saturation = 0;
  if (satWeightSum > 0.0001) {
    const confidence = Math.hypot(hueX, hueY) / satWeightSum;
    const averageSat = satSum / satWeightSum;
    // 色相分散说明背景杂乱或偏灰，按中性色处理
    if (confidence >= HUE_MIN_CONFIDENCE && averageSat >= HUE_MIN_SATURATION) {
      hue = ((Math.atan2(hueY, hueX) * 180) / Math.PI + 360) % 360;
      saturation = Math.min(0.72, Math.max(0.42, averageSat * 1.1));
    }
  }
  let lightness = useLightText ? (saturation > 0 ? 0.86 : 0.95) : (saturation > 0 ? 0.24 : 0.12);
  let rgb = hslToRgb(hue, saturation, lightness);
  let contrast = contrastRatio(relativeLuminance(rgb[0], rgb[1], rgb[2]), bgLuminance);
  const step = useLightText ? 0.03 : -0.03;
  let guard = 0;
  while (contrast < CONTRAST_TARGET && guard < 25) {
    const nextLightness = lightness + step;
    if (nextLightness > 0.99 || nextLightness < 0.02) break;
    lightness = nextLightness;
    rgb = hslToRgb(hue, saturation, lightness);
    contrast = contrastRatio(relativeLuminance(rgb[0], rgb[1], rgb[2]), bgLuminance);
    guard++;
  }
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

let cachedKey = '';
let cachedColor = null;
let cacheValid = false;

// 采样当前背景主题色；图片按来源与区域缓存，视频按时间片重新采样；无法采样时返回 null
export function sampleBackgroundThemeColor(options = {}) {
  const { force = false } = options;
  const source = findVisibleBackground();
  if (!source) {
    cachedKey = '';
    cachedColor = null;
    cacheValid = false;
    return null;
  }
  const region = getViewportRegion();
  // 屏幕区域量化到 8px 网格，避免防烧屏微移等小幅变化频繁触发采样
  const regionKey = `${Math.round(region.x / 8)}:${Math.round(region.y / 8)}:${Math.round(region.width / 8)}:${Math.round(region.height / 8)}`;
  const sourceKey = source.isVideo
    ? `${source.key}#${Math.floor((source.el.currentTime || 0) / 1.5)}`
    : source.key;
  const key = `${sourceKey}|${regionKey}`;
  if (!force && cacheValid && key === cachedKey) {
    return cachedColor;
  }
  const data = readSample(source, region);
  cachedColor = data ? deriveThemeColor(data) : null;
  cachedKey = key;
  cacheValid = true;
  return cachedColor;
}
