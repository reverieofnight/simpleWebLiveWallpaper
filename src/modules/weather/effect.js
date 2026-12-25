import { weatherMergeList } from './weatherToIcon';
import {
  SPEED_BASE_HEIGHT,
  RAIN_COUNT_MAX,
  RAIN_COUNT_BASE,
  RAIN_COUNT_PER_LEVEL,
  DEFAULT_PRECIP_LEVEL,
  SNOW_COUNTS,
  SLEET_RAIN_COUNT,
  SLEET_SNOW_COUNT,
} from './constants';
import { createWeatherWebglRenderer } from './effectWebgl';

// 雨、雪、雨夹雪粒子特效引擎（WebGL）
export function createWeatherEffect({ getCanvas, getFpsLimit, onFps }) {
  let renderer = null;
  let activeEffect = ''; // '' | 'rain' | 'snow' | 'sleet'
  let rainTarget = 0;
  let snowTarget = 0;
  let effectRaf = 0;
  let lastFrameTime = 0;
  let lastDrawTime = 0;
  let throttleAcc = 0;
  let fpsFrameCount = 0;
  let fpsWindowStart = 0;

  function reportFps(fps) {
    if (onFps) {
      onFps(fps);
    }
  }

  function ensureRenderer() {
    if (renderer) {
      return renderer;
    }
    const canvas = getCanvas();
    if (!canvas) {
      return null;
    }
    renderer = createWeatherWebglRenderer({ canvas, onContextRestored: handleContextRestored });
    return renderer;
  }

  // WebGL 上下文恢复后重建渲染器与粒子资源，避免长时间运行中驱动重置导致特效永久消失
  function handleContextRestored() {
    const canvas = getCanvas();
    if (!canvas) {
      return;
    }
    if (renderer) {
      renderer.destroy();
      renderer = null;
    }
    const next = createWeatherWebglRenderer({ canvas, onContextRestored: handleContextRestored });
    if (!next) {
      return;
    }
    next.resize();
    renderer = next;
    if (activeEffect) {
      next.setEffect(activeEffect, rainTarget, snowTarget);
    }
  }

  function resize() {
    const canvas = getCanvas();
    if (!canvas) {
      return;
    }
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    if (renderer) {
      renderer.resize();
    }
  }

  // 根据雨势等级计算雨滴数量
  function getRainCount(weatherText) {
    let level = weatherMergeList['雨'].indexOf(weatherText);
    if (level === -1) {
      level = DEFAULT_PRECIP_LEVEL;
    }
    return Math.min(RAIN_COUNT_MAX, RAIN_COUNT_BASE + level * RAIN_COUNT_PER_LEVEL);
  }

  // 根据雪势等级计算雪花数量
  function getSnowCount(weatherText) {
    let level = weatherMergeList['雪'].indexOf(weatherText);
    if (level === -1) {
      level = DEFAULT_PRECIP_LEVEL;
    }
    return SNOW_COUNTS[level];
  }

  function updateTargets(type, weatherText) {
    rainTarget = 0;
    snowTarget = 0;
    if (type === 'rain') {
      rainTarget = getRainCount(weatherText);
    } else if (type === 'snow') {
      snowTarget = getSnowCount(weatherText);
    } else if (type === 'sleet') {
      rainTarget = SLEET_RAIN_COUNT;
      snowTarget = SLEET_SNOW_COUNT;
    }
  }

  function drawWeatherEffect(now) {
    if (!activeEffect || !renderer) {
      return;
    }
    if (!lastFrameTime) {
      lastFrameTime = now;
    }
    const frameDt = Math.min((now - lastFrameTime) / 1000, 0.1);
    lastFrameTime = now;
    // 与音频可视化一致的帧率限制：按时间累加，避免刷新率高于限制时整帧丢失
    const fpsLimit = Number(getFpsLimit()) || 0;
    if (fpsLimit > 0) {
      const minInterval = 1 / fpsLimit;
      throttleAcc += frameDt;
      if (throttleAcc < minInterval) {
        effectRaf = requestAnimationFrame(drawWeatherEffect);
        return;
      }
      throttleAcc -= minInterval;
    }
    if (!lastDrawTime) {
      lastDrawTime = now;
    }
    const elapsed = now - lastDrawTime;
    lastDrawTime = now;
    // 按实际绘制帧统计每秒帧数
    if (!fpsWindowStart) {
      fpsWindowStart = now;
    }
    fpsFrameCount++;
    if (now - fpsWindowStart >= 1000) {
      const fps = Math.round((fpsFrameCount * 1000) / (now - fpsWindowStart));
      fpsFrameCount = 0;
      fpsWindowStart = now;
      reportFps(fps);
    }
    const dt = Math.min(elapsed / 1000, 0.1);
    const canvas = getCanvas();
    if (!canvas) {
      return;
    }
    const speedScale = canvas.height / SPEED_BASE_HEIGHT;
    renderer.render(dt, speedScale);
    effectRaf = requestAnimationFrame(drawWeatherEffect);
  }

  function start(type, weatherText) {
    const r = ensureRenderer();
    if (!r) {
      return;
    }
    if (activeEffect === type) {
      updateTargets(type, weatherText);
      r.setEffect(type, rainTarget, snowTarget);
      return;
    }
    stop();
    activeEffect = type;
    updateTargets(type, weatherText);
    r.setEffect(type, rainTarget, snowTarget);
    lastFrameTime = 0;
    lastDrawTime = 0;
    throttleAcc = 0;
    fpsFrameCount = 0;
    fpsWindowStart = 0;
    reportFps(0);
    effectRaf = requestAnimationFrame(drawWeatherEffect);
  }

  function stop() {
    activeEffect = '';
    if (effectRaf) {
      cancelAnimationFrame(effectRaf);
      effectRaf = 0;
    }
    rainTarget = 0;
    snowTarget = 0;
    lastFrameTime = 0;
    lastDrawTime = 0;
    throttleAcc = 0;
    fpsFrameCount = 0;
    fpsWindowStart = 0;
    reportFps(0);
    if (renderer) {
      renderer.clear();
    }
  }

  function destroy() {
    stop();
    if (renderer) {
      renderer.destroy();
      renderer = null;
    }
  }

  return {
    resize,
    start,
    stop,
    destroy,
  };
}
