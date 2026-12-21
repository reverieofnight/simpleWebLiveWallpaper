import { BAR_COUNT } from '../constants';
import { createGlassLayer, supportsFrostedGlass } from './glassLayer';

const formatCoord = (value) => Math.round(value * 100) / 100;

// 平滑曲线采样：把离散频谱点连成与中心频谱一致的 Catmull-Rom 样条
function traceCurve(path, pointX, pointY, count) {
  path.moveTo(pointX[0], pointY[0]);
  for (let i = 0; i < count - 1; i++) {
    const i0 = i > 0 ? i - 1 : 0;
    const i3 = i + 2 < count ? i + 2 : count - 1;
    const p0x = pointX[i0];
    const p0y = pointY[i0];
    const p1x = pointX[i];
    const p1y = pointY[i];
    const p2x = pointX[i + 1];
    const p2y = pointY[i + 1];
    const p3x = pointX[i3];
    const p3y = pointY[i3];
    const cp1x = p1x + (p2x - p0x) / 6;
    const cp1y = p1y + (p2y - p0y) / 6;
    const cp2x = p2x - (p3x - p1x) / 6;
    const cp2y = p2y - (p3y - p1y) / 6;
    path.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2x, p2y);
  }
}

function traceArea(path, pointX, pointY, count, width, height) {
  path.moveTo(0, height);
  path.lineTo(pointX[0], pointY[0]);
  for (let i = 0; i < count - 1; i++) {
    const i0 = i > 0 ? i - 1 : 0;
    const i3 = i + 2 < count ? i + 2 : count - 1;
    const p0x = pointX[i0];
    const p0y = pointY[i0];
    const p1x = pointX[i];
    const p1y = pointY[i];
    const p2x = pointX[i + 1];
    const p2y = pointY[i + 1];
    const p3x = pointX[i3];
    const p3y = pointY[i3];
    const cp1x = p1x + (p2x - p0x) / 6;
    const cp1y = p1y + (p2y - p0y) / 6;
    const cp2x = p2x - (p3x - p1x) / 6;
    const cp2y = p2y - (p3y - p1y) / 6;
    path.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2x, p2y);
  }
  path.lineTo(width, height);
  path.closePath();
}

function areaPathString(pointX, pointY, count, width, height) {
  let d = `M 0 ${formatCoord(height)} L ${formatCoord(pointX[0])} ${formatCoord(pointY[0])}`;
  for (let i = 0; i < count - 1; i++) {
    const i0 = i > 0 ? i - 1 : 0;
    const i3 = i + 2 < count ? i + 2 : count - 1;
    const p0x = pointX[i0];
    const p0y = pointY[i0];
    const p1x = pointX[i];
    const p1y = pointY[i];
    const p2x = pointX[i + 1];
    const p2y = pointY[i + 1];
    const p3x = pointX[i3];
    const p3y = pointY[i3];
    const cp1x = p1x + (p2x - p0x) / 6;
    const cp1y = p1y + (p2y - p0y) / 6;
    const cp2x = p2x - (p3x - p1x) / 6;
    const cp2y = p2y - (p3y - p1y) / 6;
    d += ` C ${formatCoord(cp1x)} ${formatCoord(cp1y)} ${formatCoord(cp2x)} ${formatCoord(cp2y)} ${formatCoord(p2x)} ${formatCoord(p2y)}`;
  }
  d += ` L ${formatCoord(width)} ${formatCoord(height)} Z`;
  return d;
}

export function createSoundWaveRenderer({ ctx, glassEl, getFillEffect, getSemiOpacity }) {
  const glass = createGlassLayer(glassEl);
  const supportsFrosted = supportsFrostedGlass();
  const pointX = new Float32Array(BAR_COUNT);
  const pointY = new Float32Array(BAR_COUNT);
  let width = 0;
  let height = 0;
  let canvasTop = 0;
  let lastGlassPath = '';

  function setLayout(vp) {
    const barHeight = vp.height / 2;
    if (vp.width === width && barHeight === height) return;
    width = vp.width;
    height = barHeight;
    canvasTop = vp.height - barHeight;
    glass.setLayout(0, canvasTop, width, height);
  }

  function hideGlass() {
    glass.hide();
    lastGlassPath = '';
  }

  function clear() {
    if (width) ctx.clearRect(0, 0, width, height);
    hideGlass();
  }

  function reset() {
    clear();
  }

  // 曲线展开为横跨屏幕的波浪：最低为 0，最高到达半屏，不做额外平滑
  function computePoints(data) {
    for (let i = 0; i < BAR_COUNT; i++) {
      const heightValue = Math.min(height * data[i], height);
      pointX[i] = (i / (BAR_COUNT - 1)) * width;
      pointY[i] = height - heightValue;
    }
  }

  function render(data, playing) {
    if (!width) return;
    ctx.clearRect(0, 0, width, height);
    if (!playing) {
      hideGlass();
      return;
    }
    const effect = getFillEffect();
    const useFrosted = effect === 'frosted' && supportsFrosted && !!glassEl;
    computePoints(data);
    if (effect === 'none') {
      // 线条样式：只描波浪上沿
      const curve = new Path2D();
      traceCurve(curve, pointX, pointY, BAR_COUNT);
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 2;
      ctx.stroke(curve);
      ctx.restore();
      hideGlass();
    } else if (useFrosted) {
      const glassPath = areaPathString(pointX, pointY, BAR_COUNT, width, height);
      if (glassPath !== lastGlassPath) {
        glass.setClipPath(glassPath);
        lastGlassPath = glassPath;
      }
      glass.show();
    } else {
      const area = new Path2D();
      traceArea(area, pointX, pointY, BAR_COUNT, width, height);
      const semiAlpha = Math.min(Math.max(getSemiOpacity ? getSemiOpacity() : 0.4, 0), 1);
      ctx.save();
      ctx.fillStyle = `rgba(255, 255, 255, ${semiAlpha})`;
      ctx.fill(area);
      ctx.restore();
      hideGlass();
    }
  }

  return { setLayout, render, clear, reset };
}
