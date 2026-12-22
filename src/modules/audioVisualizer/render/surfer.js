import { BAR_COUNT } from '../constants';

// 音浪冲浪小人物理参数
const SURF_CROSS_SECONDS = 14; // 横穿屏幕所需时间（秒）
const GRAVITY = 1500; // 重力加速度（像素/秒²）
const LAUNCH_THRESHOLD = 40; // 音浪上涨速度超过该值才起跳（像素/秒）
const JUMP_FACTOR = 1.6; // 上涨速度转起跳速度的系数
const MAX_JUMP_SPEED = 1100; // 最大起跳速度（像素/秒）
const SURFER_SCALE = 5; // 小人整体缩放倍率

// 冲浪小人：物理状态更新与 WebGL 几何生成
export function createSurfer({ getWidth, getHeight }) {
  const surferPositions = new Float32Array(4096);
  let surferX = -30;
  let surferY = 0;
  let surferVy = 0;
  let surferAirborne = false;
  let surferAngle = 0;
  let prevWaveY = null;

  function reset() {
    surferX = -30;
    surferY = getHeight();
    surferVy = 0;
    surferAirborne = false;
    surferAngle = 0;
    prevWaveY = null;
  }

  // 采样屏幕坐标下某 x 位置的波面高度
  function sampleWaveY(data, x) {
    const width = getWidth();
    const height = getHeight();
    const ratio = Math.min(Math.max(x / width, 0), 1);
    const f = ratio * (BAR_COUNT - 1);
    const i0 = Math.floor(f);
    const i1 = Math.min(i0 + 1, BAR_COUNT - 1);
    const t = f - i0;
    const halfH = height / 2;
    const h0 = Math.min(halfH * data[i0], halfH);
    const h1 = Math.min(halfH * data[i1], halfH);
    const heightValue = h0 + (h1 - h0) * t;
    return height - heightValue;
  }

  function update(data, dt) {
    const width = getWidth();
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
  }

  // 生成冲浪小人几何：滑板椭圆、身体四肢圆角线段、头部圆
  function buildPositions() {
    const cos = Math.cos(surferAngle);
    const sin = Math.sin(surferAngle);
    const scale = SURFER_SCALE;
    let out = 0;
    const pushPoint = (lx, ly) => {
      surferPositions[out++] = surferX + (lx * cos - ly * sin) * scale;
      surferPositions[out++] = surferY + (lx * sin + ly * cos) * scale;
    };
    const pushEllipse = (cx, cy, rx, ry, seg) => {
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2;
        const a1 = ((i + 1) / seg) * Math.PI * 2;
        pushPoint(cx, cy);
        pushPoint(cx + Math.cos(a0) * rx, cy + Math.sin(a0) * ry);
        pushPoint(cx + Math.cos(a1) * rx, cy + Math.sin(a1) * ry);
      }
    };
    // 滑板
    pushEllipse(0, 1, 17, 3.5, 28);
    // 头
    pushEllipse(3, -22, 4.5, 4.5, 20);
    // 身体与四肢
    const segs = [
      [0, -2, 2, -15],
      [1, -11, -9, -15],
      [1, -11, 11, -8],
      [0, -2, -5, 1],
      [0, -2, 5, 1],
    ];
    const halfWidth = 1.1;
    for (let s = 0; s < segs.length; s++) {
      const x0 = segs[s][0];
      const y0 = segs[s][1];
      const x1 = segs[s][2];
      const y1 = segs[s][3];
      let dx = x1 - x0;
      let dy = y1 - y0;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
      const nx = -dy * halfWidth;
      const ny = dx * halfWidth;
      pushPoint(x0 + nx, y0 + ny);
      pushPoint(x0 - nx, y0 - ny);
      pushPoint(x1 + nx, y1 + ny);
      pushPoint(x1 + nx, y1 + ny);
      pushPoint(x0 - nx, y0 - ny);
      pushPoint(x1 - nx, y1 - ny);
      pushEllipse(x0, y0, halfWidth, halfWidth, 10);
      pushEllipse(x1, y1, halfWidth, halfWidth, 10);
    }
    return { positions: surferPositions, count: out };
  }

  return { reset, update, buildPositions };
}
