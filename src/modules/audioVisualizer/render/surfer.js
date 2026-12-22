import { BAR_COUNT } from '../constants';

// 音浪冲浪小人物理参数
const SURF_CROSS_SECONDS = 14; // 横穿屏幕所需时间（秒）
const GRAVITY = 1500; // 重力加速度（像素/秒²）
const LAUNCH_THRESHOLD = 40; // 音浪上涨速度超过该值才起跳（像素/秒）
const JUMP_FACTOR = 1.6; // 上涨速度转起跳速度的系数
const MAX_JUMP_SPEED = 1100; // 最大起跳速度（像素/秒）
const SURFER_MARGIN = 95; // 滑出屏幕两侧的隐藏边距（像素）
const SURFER_SLOPE_SPAN = 70; // 采样波面斜率时的左右跨度（像素）

// 图标来自 1024x1024 的 SVG，内容包围盒约为 x[90,960]、y[145,878]
const ICON_VIEW_SIZE = 1024;
const ICON_LEFT = 90;
const ICON_RIGHT = 960;
const ICON_TOP = 145;
const ICON_BOTTOM = 878;
const SURFER_SPRITE_HEIGHT = 140; // 图标在屏幕上的显示高度（像素）
const SURFER_SCALE = SURFER_SPRITE_HEIGHT / (ICON_BOTTOM - ICON_TOP);
const SURFER_HALF_WIDTH = ((ICON_RIGHT - ICON_LEFT) * SURFER_SCALE) / 2;
const SURFER_ANCHOR_OFFSET = 6; // 图标底部相对波面的下沉偏移（像素）
// 图标内冲浪板本身向右上方倾斜（路径从 (97.53,829.56) 到 (953.6,560.76)），
// 基准角度补偿该倾角，使波面水平时滑板与水平齐平
const SURFER_BASE_ANGLE = Math.atan2(268.8, 856.07);

// 图标纹理的 UV 范围（纹理按 1024 视图等比栅格化）
export const SURFER_SPRITE_UV = {
  left: ICON_LEFT / ICON_VIEW_SIZE,
  right: ICON_RIGHT / ICON_VIEW_SIZE,
  top: ICON_TOP / ICON_VIEW_SIZE,
  bottom: ICON_BOTTOM / ICON_VIEW_SIZE,
};

// 冲浪小人：物理状态更新与图标四边形生成
export function createSurfer({ getWidth, getHeight }) {
  const quadCorners = new Float32Array(8);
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
    const margin = SURFER_MARGIN;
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
    const slopeSpan = SURFER_SLOPE_SPAN;
    const leftY = sampleWaveY(data, surferX - slopeSpan);
    const rightY = sampleWaveY(data, surferX + slopeSpan);
    const targetAngle = surferAirborne ? 0 : Math.atan2(rightY - leftY, slopeSpan * 2);
    surferAngle += (targetAngle - surferAngle) * Math.min(dt * 10, 1);
  }

  // 生成图标四边形（屏幕坐标）：顺序为左下、右下、左上、右上，锚点在图标底部中心
  function buildQuad() {
    const angle = surferAngle + SURFER_BASE_ANGLE;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const ax = surferX;
    const ay = surferY + SURFER_ANCHOR_OFFSET;
    const hw = SURFER_HALF_WIDTH;
    const h = SURFER_SPRITE_HEIGHT;
    quadCorners[0] = ax - hw * cos;
    quadCorners[1] = ay - hw * sin;
    quadCorners[2] = ax + hw * cos;
    quadCorners[3] = ay + hw * sin;
    quadCorners[4] = ax - hw * cos + h * sin;
    quadCorners[5] = ay - hw * sin - h * cos;
    quadCorners[6] = ax + hw * cos + h * sin;
    quadCorners[7] = ay + hw * sin - h * cos;
    return quadCorners;
  }

  return { reset, update, buildQuad };
}
