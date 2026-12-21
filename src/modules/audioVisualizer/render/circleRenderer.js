import { BAR_COUNT, BASE_RADIUS_RATIO, RADIUS_AMPLITUDE_RATIO, ALPHA_FADE_SPEED } from '../constants';
import { createGlassLayer, supportsFrostedGlass } from './glassLayer';

const formatCoord = (value) => Math.round(value * 100) / 100;
// 圆形清理区域在最大半径外额外留出的边距（覆盖阴影模糊范围）
const CLEAR_PADDING = 64;

export function createCircleRenderer({ ctx, glassEl, getFillEffect, getSemiOpacity, getShadowEnabled }) {
  const glass = createGlassLayer(glassEl);
  const supportsFrosted = supportsFrostedGlass();
  const cosCache = new Float32Array(BAR_COUNT);
  const sinCache = new Float32Array(BAR_COUNT);
  const pointX = new Float32Array(BAR_COUNT);
  const pointY = new Float32Array(BAR_COUNT);
  const angleStep = (2 * Math.PI) / BAR_COUNT;
  for (let i = 0; i < BAR_COUNT; i++) {
    cosCache[i] = Math.cos(angleStep * i);
    sinCache[i] = Math.sin(angleStep * i);
  }
  let alpha = 0;
  let width = 0;
  let height = 0;
  let centerX = 0;
  let centerY = 0;
  let baseRadius = 0;
  let maxRadius = 0;
  let amplitude = 0;
  let glassLeft = 0;
  let glassTop = 0;
  let clearRadius = 0;

  function setLayout(vp) {
    if (vp.width === width && vp.height === height) return;
    width = vp.width;
    height = vp.height;
    centerX = vp.centerX;
    centerY = vp.centerY;
    // 圆形画布为短边方形，峰值不能超过其内切圆（半径 = 短边 / 2）
    maxRadius = Math.min(width, height) / 2;
    baseRadius = Math.min(width, height) * BASE_RADIUS_RATIO;
    // 振幅随短边等比缩放，保持各分辨率下视觉比例一致
    amplitude = Math.min(Math.min(width, height) * RADIUS_AMPLITUDE_RATIO, maxRadius - baseRadius);
    const glassMaxRadius = maxRadius;
    glassLeft = centerX - glassMaxRadius;
    glassTop = centerY - glassMaxRadius;
    clearRadius = glassMaxRadius + CLEAR_PADDING;
    glass.setLayout(glassLeft, glassTop, glassMaxRadius * 2, glassMaxRadius * 2);
  }

  function clear() {
    if (width) {
      ctx.clearRect(centerX - clearRadius, centerY - clearRadius, clearRadius * 2, clearRadius * 2);
    }
    glass.hide();
  }

  function reset() {
    alpha = 0;
    clear();
  }

  function render(data, playing, dt) {
    if (!width) return;
    if (playing) {
      if (alpha < 1) alpha = Math.min(alpha + ALPHA_FADE_SPEED * dt, 1);
    } else if (alpha > 0) {
      alpha = Math.max(alpha - ALPHA_FADE_SPEED * dt, 0);
    }
    const effect = getFillEffect();
    const useFrosted = effect === 'frosted' && supportsFrosted && !!glassEl;
    const isSemi = effect === 'semiTransparent' || (effect === 'frosted' && !useFrosted);
    const useShadow = (useFrosted || isSemi) && !!(getShadowEnabled && getShadowEnabled());
    ctx.clearRect(centerX - clearRadius, centerY - clearRadius, clearRadius * 2, clearRadius * 2);
    // 先计算所有点坐标
    for (let i = 0; i < BAR_COUNT; i++) {
      const radius = Math.min(baseRadius + data[i] * amplitude, maxRadius);
      pointX[i] = centerX + radius * cosCache[i];
      pointY[i] = centerY + radius * sinCache[i];
    }
    // 使用 Catmull-Rom 样条 + 贝塞尔曲线绘制闭合平滑曲线
    ctx.beginPath();
    ctx.moveTo(pointX[0], pointY[0]);
    let shadowPath = null;
    let glassPath = '';
    if (useShadow) {
      shadowPath = new Path2D();
      shadowPath.moveTo(pointX[0], pointY[0]);
    }
    if (useFrosted) {
      glassPath = `M ${formatCoord(pointX[0] - glassLeft)} ${formatCoord(pointY[0] - glassTop)}`;
    }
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
      // Catmull-Rom to Bezier 控制点
      const cp1x = p1x + (p2x - p0x) / 6;
      const cp1y = p1y + (p2y - p0y) / 6;
      const cp2x = p2x - (p3x - p1x) / 6;
      const cp2y = p2y - (p3y - p1y) / 6;
      ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2x, p2y);
      if (useShadow) {
        shadowPath.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2x, p2y);
      }
      if (useFrosted) {
        glassPath += ` C ${formatCoord(cp1x - glassLeft)} ${formatCoord(cp1y - glassTop)} ${formatCoord(cp2x - glassLeft)} ${formatCoord(cp2y - glassTop)} ${formatCoord(p2x - glassLeft)} ${formatCoord(p2y - glassTop)}`;
      }
    }
    ctx.closePath();
    if (useShadow) shadowPath.closePath();
    if (useFrosted) glassPath += ' Z';
    ctx.save();
    ctx.globalAlpha = alpha;
    if (useShadow) {
      // 直接在主画布绘制外侧阴影：先画阴影再擦除内部，避免离屏与合成开销
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
      ctx.shadowBlur = 25;
      ctx.shadowOffsetX = 5;
      ctx.shadowOffsetY = 5;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
      ctx.fill(shadowPath);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0, 0, 0, 1)';
      ctx.fill(shadowPath);
      ctx.restore();
    } else if (effect === 'none') {
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    if (isSemi) {
      // 半透明样式：按设置透明度填充白色
      const semiAlpha = Math.min(Math.max(getSemiOpacity ? getSemiOpacity() : 0.2, 0), 1);
      ctx.fillStyle = `rgba(255, 255, 255, ${semiAlpha})`;
      ctx.fill();
    }
    ctx.restore();

    if (useFrosted && alpha > 0) {
      // 沿左上到右下方向绘制细高光描边，亮边集中在左上区域
      const edgeGrad = ctx.createLinearGradient(
        centerX - maxRadius, centerY - maxRadius,
        centerX + maxRadius, centerY + maxRadius
      );
      edgeGrad.addColorStop(0, 'rgba(255,255,255,0.6)');
      edgeGrad.addColorStop(0.35, 'rgba(255,255,255,0.25)');
      edgeGrad.addColorStop(0.5, 'rgba(255,255,255,0.08)');
      edgeGrad.addColorStop(0.6, 'rgba(255,255,255,0)');
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = edgeGrad;
      ctx.stroke();
      // 右下角补一条更淡更细的背光折射边，让整圈边缘反光更完整
      const rimGrad = ctx.createLinearGradient(
        centerX + maxRadius, centerY + maxRadius,
        centerX - maxRadius, centerY - maxRadius
      );
      rimGrad.addColorStop(0, 'rgba(255,255,255,0.18)');
      rimGrad.addColorStop(0.35, 'rgba(255,255,255,0.07)');
      rimGrad.addColorStop(0.5, 'rgba(255,255,255,0.02)');
      rimGrad.addColorStop(0.6, 'rgba(255,255,255,0)');
      ctx.strokeStyle = rimGrad;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

    if (glassEl) {
      if (useFrosted && alpha > 0) {
        glass.setClipPath(glassPath);
        if (glass.hasPath()) {
          glass.show();
          glass.setOpacity(alpha);
        }
      } else {
        glass.hide();
      }
    }
  }

  return { setLayout, render, clear, reset, isAnimating: () => alpha > 0 };
}
