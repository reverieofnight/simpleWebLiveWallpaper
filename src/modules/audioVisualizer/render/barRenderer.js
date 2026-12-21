import { BAR_COUNT, BAR_GAP } from '../constants';
import { createGlassLayer, supportsFrostedGlass } from './glassLayer';

const formatCoord = (value) => Math.round(value * 100) / 100;

// 将所有条形合并为一条连续路径：沿底边连接各条形，减少 clip-path 的子路径数量
function traceMergedBars(path, bars, offsetY, inset) {
  let started = false;
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    let x = bar.x;
    let top = bar.top;
    let w = bar.w;
    let h = bar.h;
    let r = bar.r;
    if (inset) {
      x += inset;
      top += inset;
      w -= inset * 2;
      h -= inset;
      r = Math.max(r - inset, 0);
      if (w <= 0 || h <= 0) continue;
    }
    const bottom = bar.top + bar.h - offsetY;
    const t = top - offsetY;
    if (!started) {
      path.moveTo(x, bottom);
      started = true;
    } else {
      path.lineTo(x, bottom);
    }
    path.lineTo(x, t + r);
    path.quadraticCurveTo(x, t, x + r, t);
    path.lineTo(x + w - r, t);
    path.quadraticCurveTo(x + w, t, x + w, t + r);
    path.lineTo(x + w, bottom);
  }
  if (started) path.closePath();
}

function mergedBarsPathString(bars, offsetY) {
  let d = '';
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    const x = bar.x;
    const top = bar.top - offsetY;
    const w = bar.w;
    const r = bar.r;
    const bottom = bar.top + bar.h - offsetY;
    if (i === 0) {
      d += `M ${formatCoord(x)} ${formatCoord(bottom)}`;
    } else {
      d += ` L ${formatCoord(x)} ${formatCoord(bottom)}`;
    }
    d += ` L ${formatCoord(x)} ${formatCoord(top + r)} Q ${formatCoord(x)} ${formatCoord(top)} ${formatCoord(x + r)} ${formatCoord(top)} L ${formatCoord(x + w - r)} ${formatCoord(top)} Q ${formatCoord(x + w)} ${formatCoord(top)} ${formatCoord(x + w)} ${formatCoord(top + r)} L ${formatCoord(x + w)} ${formatCoord(bottom)}`;
  }
  if (d) d += ' Z';
  return d;
}

export function createBarRenderer({ ctx, glassEl, getFillEffect, getSemiOpacity, getShadowEnabled }) {
  const glass = createGlassLayer(glassEl);
  const supportsFrosted = supportsFrostedGlass();
  let width = 0;
  let height = 0;
  let glassTop = 0;
  let barWidth = 0;
  let lastGlassPath = '';
  let clearTop = 0;
  // 清理区域需覆盖阴影扩散范围，避免残影逐帧叠加
  const CLEAR_MARGIN = 64;
  const bars = [];

  function setLayout(vp) {
    // 条形峰值不超过半屏，画布只覆盖屏幕下半屏以节省绘制面积
    const barHeight = vp.height / 2;
    if (vp.width === width && barHeight === height) return;
    width = vp.width;
    height = barHeight;
    barWidth = (width - (BAR_COUNT - 1) * BAR_GAP) / BAR_COUNT;
    clearTop = height;
    glassTop = 0;
    glass.setLayout(0, vp.height - barHeight, width, barHeight);
  }

  function drawShadow(bars, mergedPath) {
    // 逐条在主画布直接绘制阴影：每条模糊范围小，避免大面积离屏与合成开销
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
    ctx.shadowBlur = 20;
    ctx.shadowOffsetX = 5;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    for (let i = 0; i < bars.length; i++) {
      const bar = bars[i];
      const { x, top, w, h, r } = bar;
      const bottom = top + h;
      ctx.beginPath();
      ctx.moveTo(x, bottom);
      ctx.lineTo(x, top + r);
      ctx.quadraticCurveTo(x, top, x + r, top);
      ctx.lineTo(x + w - r, top);
      ctx.quadraticCurveTo(x + w, top, x + w, top + r);
      ctx.lineTo(x + w, bottom);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // 擦除形状内部，只保留外侧阴影
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0, 0, 0, 1)';
    ctx.fill(mergedPath);
    ctx.restore();
  }

  function hideGlass() {
    glass.hide();
    lastGlassPath = '';
  }

  function clear() {
    if (width) ctx.clearRect(0, 0, width, height);
    clearTop = height;
    hideGlass();
  }

  function reset() {
    clear();
  }

  function render(data, playing) {
    if (!width) return;
    const clearFrom = Math.max(0, clearTop - CLEAR_MARGIN);
    if (clearFrom < height) {
      ctx.clearRect(0, clearFrom, width, height - clearFrom);
    }
    if (!playing) {
      clearTop = height;
      hideGlass();
      return;
    }
    const effect = getFillEffect();
    const useFrosted = effect === 'frosted' && supportsFrosted && !!glassEl;
    bars.length = 0;
    let minTop = height;
    for (let i = 0; i < BAR_COUNT; i++) {
      // 条形画布即屏幕下半屏，最高条形顶点到达屏幕高度一半处
      const heightValue = Math.min(height * data[i], height);
      const x = (barWidth + BAR_GAP) * i;
      const y = height - heightValue;
      const top = y + barWidth / 2;
      const h = heightValue - barWidth / 2;
      if (h <= 0) continue;
      const r = Math.min(barWidth / 2, h / 2);
      bars.push({ x, top, w: barWidth, h, r });
      if (top < minTop) minTop = top;
    }
    clearTop = Math.max(0, minTop);

    if (effect === 'none') {
      // 无填充：内外轮廓奇偶差集填充实现内描边，避免裁剪
      const innerPath = new Path2D();
      traceMergedBars(innerPath, bars, 0, 0);
      traceMergedBars(innerPath, bars, 0, 2);
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.fill(innerPath, 'evenodd');
      hideGlass();
    } else if (useFrosted) {
      const glassPath = mergedBarsPathString(bars, glassTop);
      if (glassPath) {
        if (getShadowEnabled && getShadowEnabled()) {
          const barPath = new Path2D();
          traceMergedBars(barPath, bars, 0, 0);
          drawShadow(bars, barPath);
        }

        if (glassPath !== lastGlassPath) {
          glass.setClipPath(glassPath);
          lastGlassPath = glassPath;
        }
        glass.show();
      } else {
        hideGlass();
      }
    } else {
      // 半透明样式：逐条一次填充完成阴影 + 白色填充，避免额外的擦除与合并路径填充
      const semiAlpha = Math.min(Math.max(getSemiOpacity ? getSemiOpacity() : 0.4, 0), 1);
      ctx.save();
      if (getShadowEnabled && getShadowEnabled()) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
        ctx.shadowBlur = 20;
        ctx.shadowOffsetX = 5;
        ctx.shadowOffsetY = 5;
      }
      ctx.fillStyle = `rgba(255, 255, 255, ${semiAlpha})`;
      for (let i = 0; i < bars.length; i++) {
        const bar = bars[i];
        const { x, top, w, h, r } = bar;
        const bottom = top + h;
        ctx.beginPath();
        ctx.moveTo(x, bottom);
        ctx.lineTo(x, top + r);
        ctx.quadraticCurveTo(x, top, x + r, top);
        ctx.lineTo(x + w - r, top);
        ctx.quadraticCurveTo(x + w, top, x + w, top + r);
        ctx.lineTo(x + w, bottom);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      hideGlass();
    }
  }

  return { setLayout, render, clear, reset };
}
