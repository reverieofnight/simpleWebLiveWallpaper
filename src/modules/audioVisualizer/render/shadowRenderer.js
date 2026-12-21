import { BAR_COUNT, BAR_GAP, BASE_RADIUS_RATIO, RADIUS_AMPLITUDE_RATIO, ALPHA_FADE_SPEED } from '../constants';
import { smoothWaveData } from './waveRenderer';

// 独立阴影层渲染器：在独立画布上绘制条形/圆形的外侧阴影
export function createShadowRenderer({ ctx }) {
  const cosCache = new Float32Array(BAR_COUNT);
  const sinCache = new Float32Array(BAR_COUNT);
  const angleStep = (2 * Math.PI) / BAR_COUNT;
  for (let i = 0; i < BAR_COUNT; i++) {
    cosCache[i] = Math.cos(angleStep * i);
    sinCache[i] = Math.sin(angleStep * i);
  }
  let width = 0;
  let height = 0;
  let centerX = 0;
  let centerY = 0;
  let barWidth = 0;
  let baseRadius = 0;
  let maxRadius = 0;
  let amplitude = 0;
  let alpha = 0;

  function setLayout(vp) {
    if (vp.width === width && vp.height === height) return;
    width = vp.width;
    height = vp.height;
    centerX = vp.centerX;
    centerY = vp.centerY;
    barWidth = (width - (BAR_COUNT - 1) * BAR_GAP) / BAR_COUNT;
    maxRadius = Math.min(width, height) / 2;
    baseRadius = Math.min(width, height) * BASE_RADIUS_RATIO;
    // 振幅随短边等比缩放，保持各分辨率下视觉比例一致
    amplitude = Math.min(Math.min(width, height) * RADIUS_AMPLITUDE_RATIO, maxRadius - baseRadius);
  }

  function clearCanvas() {
    if (width) ctx.clearRect(0, 0, width, height);
  }

  function clear() {
    clearCanvas();
    alpha = 0;
  }

  function drawBarShadow(data) {
    const maxHeight = height / 2;
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    ctx.shadowBlur = 25;
    ctx.shadowOffsetX = 5;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = `rgba(0, 0, 0, ${0.5 * alpha})`;
    for (let i = 0; i < BAR_COUNT; i++) {
      const heightValue = Math.min(maxHeight * data[i], maxHeight);
      const x = (barWidth + BAR_GAP) * i;
      const y = height - heightValue;
      const top = y + barWidth / 2;
      const h = heightValue - barWidth / 2;
      if (h <= 0) continue;
      ctx.fillRect(x, top, barWidth, h);
    }
    ctx.restore();
    // 擦除内部填充，只保留外侧投影
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0, 0, 0, 1)';
    for (let i = 0; i < BAR_COUNT; i++) {
      const heightValue = Math.min(maxHeight * data[i], maxHeight);
      const x = (barWidth + BAR_GAP) * i;
      const y = height - heightValue;
      const top = y + barWidth / 2;
      const h = heightValue - barWidth / 2;
      if (h <= 0) continue;
      ctx.fillRect(x, top, barWidth, h);
    }
    ctx.restore();
  }

  function drawCircleShadow(data, lineOnly) {
    const path = new Path2D();
    const pointX = new Float32Array(BAR_COUNT);
    const pointY = new Float32Array(BAR_COUNT);
    for (let i = 0; i < BAR_COUNT; i++) {
      const radius = Math.min(baseRadius + data[i] * amplitude, maxRadius);
      pointX[i] = centerX + radius * cosCache[i];
      pointY[i] = centerY + radius * sinCache[i];
    }
    path.moveTo(pointX[0], pointY[0]);
    for (let i = 0; i < BAR_COUNT; i++) {
      const i0 = (i - 1 + BAR_COUNT) % BAR_COUNT;
      const i2 = (i + 1) % BAR_COUNT;
      const i3 = (i + 2) % BAR_COUNT;
      const p0x = pointX[i0];
      const p0y = pointY[i0];
      const p1x = pointX[i];
      const p1y = pointY[i];
      const p2x = pointX[i2];
      const p2y = pointY[i2];
      const p3x = pointX[i3];
      const p3y = pointY[i3];
      const cp1x = p1x + (p2x - p0x) / 6;
      const cp1y = p1y + (p2y - p0y) / 6;
      const cp2x = p2x - (p3x - p1x) / 6;
      const cp2y = p2y - (p3y - p1y) / 6;
      path.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2x, p2y);
    }
    path.closePath();
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    ctx.shadowBlur = 25;
    ctx.shadowOffsetX = 5;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = `rgba(0, 0, 0, ${0.5 * alpha})`;
    ctx.fill(path);
    ctx.restore();
    // 擦除内部填充，只保留外侧投影
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0, 0, 0, 1)';
    ctx.fill(path);
    ctx.restore();
  }

  function drawWaveShadow(rawData) {
    const data = smoothWaveData(rawData);
    const localHeight = height / 2;
    const path = new Path2D();
    const pointX = new Float32Array(BAR_COUNT);
    const pointY = new Float32Array(BAR_COUNT);
    for (let i = 0; i < BAR_COUNT; i++) {
      const heightValue = Math.min(localHeight * data[i], localHeight);
      pointX[i] = (i / (BAR_COUNT - 1)) * width;
      pointY[i] = height - heightValue;
    }
    path.moveTo(0, height);
    path.lineTo(pointX[0], pointY[0]);
    for (let i = 0; i < BAR_COUNT - 1; i++) {
      const i0 = i > 0 ? i - 1 : 0;
      const i3 = i + 2 < BAR_COUNT ? i + 2 : BAR_COUNT - 1;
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
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    ctx.shadowBlur = 25;
    ctx.shadowOffsetX = 5;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = `rgba(0, 0, 0, ${0.5 * alpha})`;
    ctx.fill(path);
    ctx.restore();
    // 擦除内部填充，只保留外侧投影
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0, 0, 0, 1)';
    ctx.fill(path);
    ctx.restore();
  }

  // 音浪阴影：最低为 0，最高到达半屏，不做额外平滑
  function drawSoundWaveShadow(rawData) {
    const localHeight = height / 2;
    const path = new Path2D();
    const pointX = new Float32Array(BAR_COUNT);
    const pointY = new Float32Array(BAR_COUNT);
    for (let i = 0; i < BAR_COUNT; i++) {
      const heightValue = Math.min(localHeight * rawData[i], localHeight);
      pointX[i] = (i / (BAR_COUNT - 1)) * width;
      pointY[i] = height - heightValue;
    }
    path.moveTo(0, height);
    path.lineTo(pointX[0], pointY[0]);
    for (let i = 0; i < BAR_COUNT - 1; i++) {
      const i0 = i > 0 ? i - 1 : 0;
      const i3 = i + 2 < BAR_COUNT ? i + 2 : BAR_COUNT - 1;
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
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    ctx.shadowBlur = 25;
    ctx.shadowOffsetX = 5;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = `rgba(0, 0, 0, ${0.5 * alpha})`;
    ctx.fill(path);
    ctx.restore();
    // 擦除内部填充，只保留外侧投影
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0, 0, 0, 1)';
    ctx.fill(path);
    ctx.restore();
  }

  function render(data, { barShadow, circleShadow, soundWaveShadow, waveShadow, waveData, circleData, playing, dt }) {
    if (!width) return;
    if (playing) {
      alpha = Math.min(alpha + ALPHA_FADE_SPEED * dt, 1);
    } else {
      alpha = Math.max(alpha - ALPHA_FADE_SPEED * dt, 0);
    }
    clearCanvas();
    if (!playing && alpha <= 0) return;
    if (barShadow) drawBarShadow(data);
    if (soundWaveShadow) drawSoundWaveShadow(data);
    if (waveShadow) drawWaveShadow(waveData || data);
    if (circleShadow) drawCircleShadow(circleData || data);
  }

  return { setLayout, render, clear, isAnimating: () => alpha > 0 };
}
