import { BAR_COUNT } from '../constants';
import { createGlassLayer, supportsFrostedGlass } from './glassLayer';

const formatCoord = (value) => Math.round(value * 100) / 100;

// 冲浪小人物理参数
const SURF_CROSS_SECONDS = 14; // 横穿屏幕所需时间（秒）
const GRAVITY = 1500; // 重力加速度（像素/秒²）
const LAUNCH_THRESHOLD = 40; // 音浪上涨速度超过该值才起跳（像素/秒）
const JUMP_FACTOR = 1.6; // 上涨速度转起跳速度的系数
const MAX_JUMP_SPEED = 1100; // 最大起跳速度（像素/秒）
const SURFER_SCALE = 5; // 小人整体缩放倍率
const WAVE_SMOOTH_RADIUS = 3; // 波形平滑半径（采样点数量）

// 对频谱数据做加权平滑，让音浪曲线更平缓
export function smoothWaveData(data) {
  const smoothed = new Float32Array(BAR_COUNT);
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

// 平滑曲线采样：把离散频谱点连成与圆形频谱一致的 Catmull-Rom 样条
function traceWaveCurve(path, pointX, pointY, count) {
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

function traceWaveArea(path, pointX, pointY, count, width, height) {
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

function waveAreaPathString(pointX, pointY, count, width, height) {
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

export function createWaveRenderer({ ctx, glassEl, getFillEffect, getSemiOpacity }) {
  const glass = createGlassLayer(glassEl);
  const supportsFrosted = supportsFrostedGlass();
  const pointX = new Float32Array(BAR_COUNT);
  const pointY = new Float32Array(BAR_COUNT);
  let width = 0;
  let height = 0;
  let canvasTop = 0;
  let lastGlassPath = '';
  // 冲浪小人状态
  let surferX = 0;
  let surferY = 0;
  let surferVy = 0;
  let surferAirborne = false;
  let surferAngle = 0;
  let prevWaveY = null;

  function setLayout(vp) {
    const barHeight = vp.height / 2;
    if (vp.width === width && barHeight === height) return;
    width = vp.width;
    height = barHeight;
    canvasTop = vp.height - barHeight;
    glass.setLayout(0, canvasTop, width, height);
    resetSurfer();
  }

  function resetSurfer() {
    surferX = -30;
    surferY = height;
    surferVy = 0;
    surferAirborne = false;
    surferAngle = 0;
    prevWaveY = null;
  }

  function hideGlass() {
    glass.hide();
    lastGlassPath = '';
  }

  function clear() {
    if (width) ctx.clearRect(0, 0, width, height);
    hideGlass();
    resetSurfer();
  }

  function reset() {
    clear();
  }

  function computePoints(data) {
    for (let i = 0; i < BAR_COUNT; i++) {
      const heightValue = Math.min(height * data[i], height);
      pointX[i] = (i / (BAR_COUNT - 1)) * width;
      pointY[i] = height - heightValue;
    }
  }

  // 采样某 x 位置的波面高度（画布局部坐标的 y）
  function sampleWaveY(data, x) {
    const ratio = Math.min(Math.max(x / width, 0), 1);
    const f = ratio * (BAR_COUNT - 1);
    const i0 = Math.floor(f);
    const i1 = Math.min(i0 + 1, BAR_COUNT - 1);
    const t = f - i0;
    const h0 = Math.min(height * data[i0], height);
    const h1 = Math.min(height * data[i1], height);
    const heightValue = h0 + (h1 - h0) * t;
    return height - heightValue;
  }

  function drawSurfer(data, dt) {
    const speed = width / SURF_CROSS_SECONDS;
    const margin = 18 * SURFER_SCALE;
    surferX += speed * dt;
    if (surferX > width + margin) {
      surferX = -margin;
      surferVy = 0;
      surferAirborne = false;
      prevWaveY = null;
    }
    const waveY = sampleWaveY(data, surferX);
    if (prevWaveY === null) {
      prevWaveY = waveY;
      surferY = waveY;
    }
    const riseSpeed = dt > 0 ? (prevWaveY - waveY) / dt : 0;
    if (!surferAirborne) {
      if (riseSpeed > LAUNCH_THRESHOLD) {
        surferAirborne = true;
        surferVy = -Math.min(riseSpeed * JUMP_FACTOR, MAX_JUMP_SPEED);
        surferY = waveY;
      } else {
        surferY = waveY;
        surferVy = 0;
      }
    }
    if (surferAirborne) {
      surferVy += GRAVITY * dt;
      surferY += surferVy * dt;
      if (surferY >= waveY && surferVy > 0) {
        surferY = waveY;
        surferVy = 0;
        surferAirborne = false;
      }
    }
    prevWaveY = waveY;

    // 根据波面斜率倾斜滑板
    const slopeSpan = 14 * SURFER_SCALE;
    const leftY = sampleWaveY(data, surferX - slopeSpan);
    const rightY = sampleWaveY(data, surferX + slopeSpan);
    const targetAngle = surferAirborne ? 0 : Math.atan2(rightY - leftY, slopeSpan * 2);
    surferAngle += (targetAngle - surferAngle) * Math.min(dt * 10, 1);

    ctx.save();
    ctx.translate(surferX, surferY);
    ctx.rotate(surferAngle);
    ctx.scale(SURFER_SCALE, SURFER_SCALE);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetX = 4;
    ctx.shadowOffsetY = 4;
    // 滑板
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.beginPath();
    ctx.ellipse(0, 1, 17, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // 身体和四肢
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -2);
    ctx.lineTo(2, -15);
    ctx.moveTo(1, -11);
    ctx.lineTo(-9, -15);
    ctx.moveTo(1, -11);
    ctx.lineTo(11, -8);
    ctx.moveTo(0, -2);
    ctx.lineTo(-5, 1);
    ctx.moveTo(0, -2);
    ctx.lineTo(5, 1);
    ctx.stroke();
    // 头
    ctx.beginPath();
    ctx.arc(3, -22, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function render(data, playing, dt) {
    if (!width) return;
    ctx.clearRect(0, 0, width, height);
    if (!playing) {
      hideGlass();
      resetSurfer();
      return;
    }
    const effect = getFillEffect();
    const useFrosted = effect === 'frosted' && supportsFrosted && !!glassEl;
    const waveData = smoothWaveData(data);
    computePoints(waveData);
    if (effect === 'none') {
      // 线条样式：只描波浪上沿
      const curve = new Path2D();
      traceWaveCurve(curve, pointX, pointY, BAR_COUNT);
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 2;
      ctx.stroke(curve);
      ctx.restore();
      hideGlass();
    } else if (useFrosted) {
      const glassPath = waveAreaPathString(pointX, pointY, BAR_COUNT, width, height);
      if (glassPath !== lastGlassPath) {
        glass.setClipPath(glassPath);
        lastGlassPath = glassPath;
      }
      glass.show();
    } else {
      const area = new Path2D();
      traceWaveArea(area, pointX, pointY, BAR_COUNT, width, height);
      const semiAlpha = Math.min(Math.max(getSemiOpacity ? getSemiOpacity() : 0.4, 0), 1);
      ctx.save();
      ctx.fillStyle = `rgba(255, 255, 255, ${semiAlpha})`;
      ctx.fill(area);
      ctx.restore();
      hideGlass();
    }
    drawSurfer(waveData, dt);
  }

  return { setLayout, render, clear, reset };
}
