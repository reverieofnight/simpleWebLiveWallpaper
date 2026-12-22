import { BAR_COUNT, BAR_GAP, BASE_RADIUS_RATIO, RADIUS_AMPLITUDE_RATIO } from '../constants';

const SUBDIV = 4;
const WAVE_SMOOTH_RADIUS = 3;

// 对频谱数据做加权平滑，让音浪曲线更平缓
export function smoothWaveData(data, out) {
  const smoothed = out || new Float32Array(BAR_COUNT);
  const weights = [1, 2, 3, 4, 3, 2, 1];
  for (let i = 0; i < BAR_COUNT; i++) {
    let sum = 0;
    let weightSum = 0;
    for (let k = -WAVE_SMOOTH_RADIUS; k <= WAVE_SMOOTH_RADIUS; k++) {
      const idx = Math.min(Math.max(i + k, 0), BAR_COUNT - 1);
      const w = weights[k + WAVE_SMOOTH_RADIUS];
      sum += data[idx] * w;
      weightSum += w;
    }
    smoothed[i] = sum / weightSum;
  }
  return smoothed;
}

// 频谱几何生成：条形、音浪/音浪冲浪区域与线条、中心圆与描边带
export function createGeometry({ getWidth, getHeight, getCenterX, getCenterY }) {
  const cosCache = new Float32Array(BAR_COUNT);
  const sinCache = new Float32Array(BAR_COUNT);
  const angleStep = (2 * Math.PI) / BAR_COUNT;
  for (let i = 0; i < BAR_COUNT; i++) {
    cosCache[i] = Math.cos(angleStep * i);
    sinCache[i] = Math.sin(angleStep * i);
  }
  // 顶点数组预分配，避免每帧创建大数组触发 GC
  const circlePositions = new Float32Array(BAR_COUNT * SUBDIV * 6 + 64);
  const barPositions = new Float32Array(BAR_COUNT * 80 + 128);
  const wavePositions = new Float32Array((BAR_COUNT - 1) * SUBDIV * 12 + 64);
  const waveStrokePositions = new Float32Array(((BAR_COUNT - 1) * SUBDIV + 1) * 12 + 64);
  const barStrokePositions = new Float32Array(BAR_COUNT * (2 * SUBDIV + 3) * 12 + 128);
  const strokePositions = new Float32Array(BAR_COUNT * SUBDIV * 4 + 64);
  const perimX = new Float32Array(BAR_COUNT * SUBDIV);
  const perimY = new Float32Array(BAR_COUNT * SUBDIV);
  const circlePx = new Float32Array(BAR_COUNT);
  const circlePy = new Float32Array(BAR_COUNT);
  const wavePx = new Float32Array(BAR_COUNT);
  const wavePy = new Float32Array(BAR_COUNT);
  const ribbonPx = new Float32Array((BAR_COUNT - 1) * SUBDIV + 8);
  const ribbonPy = new Float32Array((BAR_COUNT - 1) * SUBDIV + 8);
  const ribbonNx = new Float32Array((BAR_COUNT - 1) * SUBDIV + 8);
  const ribbonNy = new Float32Array((BAR_COUNT - 1) * SUBDIV + 8);
  let perimCount = 0;

  function pushBarArc(pts, x0, y0, cx, cy, x1, y1) {
    for (let k = 1; k <= SUBDIV; k++) {
      const t = k / SUBDIV;
      const mt = 1 - t;
      const x = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
      const y = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
      pts.push(x, y);
    }
  }

  function buildBarPositions(data) {
    const width = getWidth();
    const height = getHeight();
    const barHeight = height / 2;
    const barWidth = (width - (BAR_COUNT - 1) * BAR_GAP) / BAR_COUNT;
    let out = 0;
    const pts = [];
    for (let i = 0; i < BAR_COUNT; i++) {
      const value = data ? data[i] : 0;
      const heightValue = Math.min(barHeight * value, barHeight);
      const x = (barWidth + BAR_GAP) * i;
      const top = height - heightValue + barWidth / 2;
      const h = height - top;
      if (h <= 0) continue;
      const w = barWidth;
      const r = Math.min(w / 2, h / 2);
      pts.length = 0;
      pts.push(x, height);
      pts.push(x, top + r);
      pushBarArc(pts, x, top + r, x, top, x + r, top);
      if (w - 2 * r > 0) pts.push(x + w - r, top);
      pushBarArc(pts, x + w - r, top, x + w, top, x + w, top + r);
      pts.push(x + w, height);
      const cx = x + w / 2;
      const cy = height;
      const pointCount = pts.length / 2;
      for (let j = 0; j < pointCount; j++) {
        const next = (j + 1) % pointCount;
        barPositions[out++] = cx;
        barPositions[out++] = cy;
        barPositions[out++] = pts[j * 2];
        barPositions[out++] = pts[j * 2 + 1];
        barPositions[out++] = pts[next * 2];
        barPositions[out++] = pts[next * 2 + 1];
      }
    }
    return { positions: barPositions, count: out };
  }

  // 音浪/音浪冲浪区域：Catmull-Rom 样条曲线下方到屏幕底部的三角化区域
  function buildWavePositions(data) {
    const width = getWidth();
    const height = getHeight();
    const halfH = height / 2;
    for (let i = 0; i < BAR_COUNT; i++) {
      const value = data ? data[i] : 0;
      const heightValue = Math.min(halfH * value, halfH);
      wavePx[i] = (i / (BAR_COUNT - 1)) * width;
      wavePy[i] = height - heightValue;
    }
    let out = 0;
    let prevX = wavePx[0];
    let prevY = wavePy[0];
    for (let i = 0; i < BAR_COUNT - 1; i++) {
      const i0 = i > 0 ? i - 1 : 0;
      const i3 = i + 2 < BAR_COUNT ? i + 2 : BAR_COUNT - 1;
      const p0x = wavePx[i0];
      const p0y = wavePy[i0];
      const p1x = wavePx[i];
      const p1y = wavePy[i];
      const p2x = wavePx[i + 1];
      const p2y = wavePy[i + 1];
      const p3x = wavePx[i3];
      const p3y = wavePy[i3];
      const cp1x = p1x + (p2x - p0x) / 6;
      const cp1y = p1y + (p2y - p0y) / 6;
      const cp2x = p2x - (p3x - p1x) / 6;
      const cp2y = p2y - (p3y - p1y) / 6;
      for (let k = 1; k <= SUBDIV; k++) {
        const t = k / SUBDIV;
        const mt = 1 - t;
        const x = mt * mt * mt * p1x + 3 * mt * mt * t * cp1x + 3 * mt * t * t * cp2x + t * t * t * p2x;
        const y = mt * mt * mt * p1y + 3 * mt * mt * t * cp1y + 3 * mt * t * t * cp2y + t * t * t * p2y;
        wavePositions[out++] = prevX;
        wavePositions[out++] = prevY;
        wavePositions[out++] = prevX;
        wavePositions[out++] = height;
        wavePositions[out++] = x;
        wavePositions[out++] = y;
        wavePositions[out++] = x;
        wavePositions[out++] = y;
        wavePositions[out++] = prevX;
        wavePositions[out++] = height;
        wavePositions[out++] = x;
        wavePositions[out++] = height;
        prevX = x;
        prevY = y;
      }
    }
    return { positions: wavePositions, count: out };
  }

  // 将 ribbonPx/ribbonPy 中的折线生成等宽三角带（TRIANGLES），写入 target
  function writeRibbon(target, startOut, count, halfWidth) {
    if (count < 2) return startOut;
    for (let i = 0; i < count; i++) {
      const prev = i > 0 ? i - 1 : i;
      const next = i < count - 1 ? i + 1 : i;
      let tx = ribbonPx[next] - ribbonPx[prev];
      let ty = ribbonPy[next] - ribbonPy[prev];
      const len = Math.hypot(tx, ty) || 1;
      tx /= len;
      ty /= len;
      ribbonNx[i] = -ty * halfWidth;
      ribbonNy[i] = tx * halfWidth;
    }
    let out = startOut;
    for (let i = 0; i < count - 1; i++) {
      const ax = ribbonPx[i] + ribbonNx[i];
      const ay = ribbonPy[i] + ribbonNy[i];
      const bx = ribbonPx[i] - ribbonNx[i];
      const by = ribbonPy[i] - ribbonNy[i];
      const cx = ribbonPx[i + 1] + ribbonNx[i + 1];
      const cy = ribbonPy[i + 1] + ribbonNy[i + 1];
      const dx = ribbonPx[i + 1] - ribbonNx[i + 1];
      const dy = ribbonPy[i + 1] - ribbonNy[i + 1];
      target[out++] = ax;
      target[out++] = ay;
      target[out++] = bx;
      target[out++] = by;
      target[out++] = cx;
      target[out++] = cy;
      target[out++] = cx;
      target[out++] = cy;
      target[out++] = bx;
      target[out++] = by;
      target[out++] = dx;
      target[out++] = dy;
    }
    return out;
  }

  // 音浪/音浪冲浪线条样式（none）：沿波浪上沿生成 2px 描边带
  function buildWaveStrokePositions(data) {
    const width = getWidth();
    const height = getHeight();
    const halfH = height / 2;
    for (let i = 0; i < BAR_COUNT; i++) {
      const value = data ? data[i] : 0;
      const heightValue = Math.min(halfH * value, halfH);
      wavePx[i] = (i / (BAR_COUNT - 1)) * width;
      wavePy[i] = height - heightValue;
    }
    let count = 0;
    ribbonPx[count] = wavePx[0];
    ribbonPy[count] = wavePy[0];
    count++;
    for (let i = 0; i < BAR_COUNT - 1; i++) {
      const i0 = i > 0 ? i - 1 : 0;
      const i3 = i + 2 < BAR_COUNT ? i + 2 : BAR_COUNT - 1;
      const p0x = wavePx[i0];
      const p0y = wavePy[i0];
      const p1x = wavePx[i];
      const p1y = wavePy[i];
      const p2x = wavePx[i + 1];
      const p2y = wavePy[i + 1];
      const p3x = wavePx[i3];
      const p3y = wavePy[i3];
      const cp1x = p1x + (p2x - p0x) / 6;
      const cp1y = p1y + (p2y - p0y) / 6;
      const cp2x = p2x - (p3x - p1x) / 6;
      const cp2y = p2y - (p3y - p1y) / 6;
      for (let k = 1; k <= SUBDIV; k++) {
        const t = k / SUBDIV;
        const mt = 1 - t;
        ribbonPx[count] = mt * mt * mt * p1x + 3 * mt * mt * t * cp1x + 3 * mt * t * t * cp2x + t * t * t * p2x;
        ribbonPy[count] = mt * mt * mt * p1y + 3 * mt * mt * t * cp1y + 3 * mt * t * t * cp2y + t * t * t * p2y;
        count++;
      }
    }
    return { positions: waveStrokePositions, count: writeRibbon(waveStrokePositions, 0, count, 1) };
  }

  // 底部条形线条样式（none）：沿每个条形左/上/右轮廓生成 2px 描边带
  function buildBarStrokePositions(data) {
    const width = getWidth();
    const height = getHeight();
    const barHeight = height / 2;
    const barWidth = (width - (BAR_COUNT - 1) * BAR_GAP) / BAR_COUNT;
    let out = 0;
    for (let i = 0; i < BAR_COUNT; i++) {
      const value = data ? data[i] : 0;
      const heightValue = Math.min(barHeight * value, barHeight);
      const x = (barWidth + BAR_GAP) * i;
      const top = height - heightValue + barWidth / 2;
      const h = height - top;
      if (h <= 0) continue;
      const w = barWidth;
      const r = Math.min(w / 2, h / 2);
      let count = 0;
      ribbonPx[count] = x;
      ribbonPy[count] = height;
      count++;
      // 左上圆角（与 Canvas quadraticCurveTo 一致）
      for (let k = 0; k <= SUBDIV; k++) {
        const t = k / SUBDIV;
        const mt = 1 - t;
        ribbonPx[count] = mt * mt * x + 2 * mt * t * x + t * t * (x + r);
        ribbonPy[count] = mt * mt * (top + r) + 2 * mt * t * top + t * t * top;
        count++;
      }
      // 右上圆角
      for (let k = 0; k <= SUBDIV; k++) {
        const t = k / SUBDIV;
        const mt = 1 - t;
        ribbonPx[count] = mt * mt * (x + w - r) + 2 * mt * t * (x + w) + t * t * (x + w);
        ribbonPy[count] = mt * mt * top + 2 * mt * t * top + t * t * (top + r);
        count++;
      }
      ribbonPx[count] = x + w;
      ribbonPy[count] = height;
      count++;
      out = writeRibbon(barStrokePositions, out, count, 1);
    }
    return { positions: barStrokePositions, count: out };
  }

  function computeCirclePerimeter(data) {
    const width = getWidth();
    const height = getHeight();
    const centerX = getCenterX();
    const centerY = getCenterY();
    const side = Math.min(width, height);
    const maxRadius = side / 2;
    const baseRadius = side * BASE_RADIUS_RATIO;
    const amplitude = Math.min(side * RADIUS_AMPLITUDE_RATIO, maxRadius - baseRadius);
    for (let i = 0; i < BAR_COUNT; i++) {
      const value = data ? data[i] : 0;
      const radius = Math.min(baseRadius + value * amplitude, maxRadius);
      circlePx[i] = centerX + radius * cosCache[i];
      circlePy[i] = centerY + radius * sinCache[i];
    }
    perimCount = 0;
    for (let i = 0; i < BAR_COUNT; i++) {
      const i0 = (i - 1 + BAR_COUNT) % BAR_COUNT;
      const i2 = (i + 1) % BAR_COUNT;
      const i3 = (i + 2) % BAR_COUNT;
      const p0x = circlePx[i0];
      const p0y = circlePy[i0];
      const p1x = circlePx[i];
      const p1y = circlePy[i];
      const p2x = circlePx[i2];
      const p2y = circlePy[i2];
      const p3x = circlePx[i3];
      const p3y = circlePy[i3];
      const cp1x = p1x + (p2x - p0x) / 6;
      const cp1y = p1y + (p2y - p0y) / 6;
      const cp2x = p2x - (p3x - p1x) / 6;
      const cp2y = p2y - (p3y - p1y) / 6;
      for (let k = 0; k < SUBDIV; k++) {
        const t = k / SUBDIV;
        const mt = 1 - t;
        const x = mt * mt * mt * p1x + 3 * mt * mt * t * cp1x + 3 * mt * t * t * cp2x + t * t * t * p2x;
        const y = mt * mt * mt * p1y + 3 * mt * mt * t * cp1y + 3 * mt * t * t * cp2y + t * t * t * p2y;
        perimX[perimCount] = x;
        perimY[perimCount] = y;
        perimCount++;
      }
    }
  }

  function buildCirclePositions(data) {
    const centerX = getCenterX();
    const centerY = getCenterY();
    computeCirclePerimeter(data);
    let out = 0;
    for (let j = 0; j < perimCount; j++) {
      const next = (j + 1) % perimCount;
      circlePositions[out++] = centerX;
      circlePositions[out++] = centerY;
      circlePositions[out++] = perimX[j];
      circlePositions[out++] = perimY[j];
      circlePositions[out++] = perimX[next];
      circlePositions[out++] = perimY[next];
    }
    return { positions: circlePositions, count: out };
  }

  function buildStrokePositions(halfWidth) {
    if (perimCount < 2) return { positions: strokePositions, count: 0 };
    const centerX = getCenterX();
    const centerY = getCenterY();
    let out = 0;
    const pushPoint = (idx) => {
      const prev = (idx - 1 + perimCount) % perimCount;
      const next = (idx + 1) % perimCount;
      const tx = perimX[next] - perimX[prev];
      const ty = perimY[next] - perimY[prev];
      const len = Math.hypot(tx, ty) || 1;
      let nx = -ty / len;
      let ny = tx / len;
      const ox = perimX[idx] - centerX;
      const oy = perimY[idx] - centerY;
      if (nx * ox + ny * oy < 0) {
        nx = -nx;
        ny = -ny;
      }
      strokePositions[out++] = perimX[idx] + nx * halfWidth;
      strokePositions[out++] = perimY[idx] + ny * halfWidth;
      strokePositions[out++] = perimX[idx] - nx * halfWidth;
      strokePositions[out++] = perimY[idx] - ny * halfWidth;
    };
    for (let j = 0; j < perimCount; j++) pushPoint(j);
    pushPoint(0);
    return { positions: strokePositions, count: out };
  }

  return {
    buildBarPositions,
    buildWavePositions,
    buildWaveStrokePositions,
    buildBarStrokePositions,
    buildCirclePositions,
    buildCircleStroke: buildStrokePositions,
  };
}
