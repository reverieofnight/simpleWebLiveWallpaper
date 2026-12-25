import { weatherMergeList } from './weatherToIcon';
import {
  SPEED_BASE_HEIGHT,
  SNOW_FALL_SPEED,
  RAIN_COUNT_MAX,
  RAIN_COUNT_BASE,
  RAIN_COUNT_PER_LEVEL,
  DEFAULT_PRECIP_LEVEL,
  SNOW_COUNTS,
  SLEET_RAIN_COUNT,
  SLEET_SNOW_COUNT,
} from './constants';

// 雨、雪、雨夹雪粒子特效引擎
export function createWeatherEffect({ getCanvas, getFpsLimit, onFps }) {
  const rainArr = [];
  const snowArr = [];
  let ctx = null;
  let activeEffect = ''; // '' | 'rain' | 'snow' | 'sleet'
  let rainTarget = 0;
  let snowTarget = 0;
  let effectRaf = 0;
  let lastDrawTime = 0;
  let effectTime = 0;
  let fpsFrameCount = 0;
  let fpsWindowStart = 0;

  function reportFps(fps) {
    if (onFps) {
      onFps(fps);
    }
  }

  function getContext() {
    if (ctx) {
      return ctx;
    }
    const canvas = getCanvas();
    if (!canvas) {
      return null;
    }
    ctx = canvas.getContext('2d');
    return ctx;
  }

  function resize() {
    const canvas = getCanvas();
    if (!canvas) {
      return;
    }
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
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

  function createRain(y) {
    const depth = Math.random();
    const width = window.innerWidth;
    return {
      x: Math.random() * (width + 120) - 120,
      y,
      length: 8 + depth * 14,
      slant: 0.18 + Math.random() * 0.1,
      speed: 850 + depth * 650,
      lineWidth: 1 + depth * 0.9,
      opacity: 0.2 + depth * 0.35,
    };
  }

  function createSnow(y) {
    const radius = Math.random() * 2.5 + 1;
    const depth = (radius - 1) / 2.5;
    return {
      x: Math.random() * window.innerWidth,
      y,
      radius,
      speed: SNOW_FALL_SPEED,
      drift: (Math.random() - 0.5) * 24,
      swayAmp: 8 + Math.random() * 16,
      swayFreq: 0.6 + Math.random() * 1.4,
      phase: Math.random() * Math.PI * 2,
      opacity: 0.45 + depth * 0.5,
    };
  }

  function syncParticles() {
    const needRain = activeEffect === 'rain' || activeEffect === 'sleet';
    const needSnow = activeEffect === 'snow' || activeEffect === 'sleet';
    if (needRain) {
      while (rainArr.length < rainTarget) {
        rainArr.push(createRain(Math.random() * window.innerHeight));
      }
      if (rainArr.length > rainTarget) {
        rainArr.length = rainTarget;
      }
    } else {
      rainArr.length = 0;
    }
    if (needSnow) {
      while (snowArr.length < snowTarget) {
        snowArr.push(createSnow(Math.random() * window.innerHeight));
      }
      if (snowArr.length > snowTarget) {
        snowArr.length = snowTarget;
      }
    } else {
      snowArr.length = 0;
    }
  }

  function drawWeatherEffect(now) {
    if (!activeEffect || !ctx) {
      return;
    }
    if (!lastDrawTime) {
      lastDrawTime = now;
    }
    const fpsLimit = Number(getFpsLimit()) || 0;
    const minFrameTime = fpsLimit > 0 ? 1000 / fpsLimit : 0;
    const elapsed = now - lastDrawTime;
    if (minFrameTime && elapsed < minFrameTime) {
      effectRaf = requestAnimationFrame(drawWeatherEffect);
      return;
    }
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
    const width = canvas.width;
    const height = canvas.height;
    const speedScale = height / SPEED_BASE_HEIGHT;
    effectTime += dt;
    ctx.clearRect(0, 0, width, height);
    // 绘制雨滴下落
    ctx.lineCap = 'round';
    for (const e of rainArr) {
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(255,255,255,' + e.opacity + ')';
      ctx.lineWidth = e.lineWidth;
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(e.x + e.length * e.slant, e.y + e.length);
      ctx.stroke();
      e.x += e.speed * e.slant * speedScale * dt;
      e.y += e.speed * speedScale * dt;
      if (e.y > height + e.length) {
        e.y = -e.length - Math.random() * 30;
        e.x = Math.random() * (width + 120) - 120;
      }
    }
    // 绘制雪花飘落
    for (const e of snowArr) {
      const drawX = e.x + Math.sin(e.phase + effectTime * e.swayFreq) * e.swayAmp;
      ctx.beginPath();
      ctx.arc(drawX, e.y, e.radius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,' + e.opacity + ')';
      ctx.fill();
      e.y += e.speed * speedScale * dt;
      e.x += e.drift * speedScale * dt;
      if (e.x < -e.swayAmp - e.radius) {
        e.x = width + e.swayAmp + e.radius;
      } else if (e.x > width + e.swayAmp + e.radius) {
        e.x = -e.swayAmp - e.radius;
      }
      if (e.y - e.radius > height) {
        e.y = -e.radius - Math.random() * 40;
        e.x = Math.random() * width;
      }
    }
    effectRaf = requestAnimationFrame(drawWeatherEffect);
  }

  function start(type, weatherText) {
    if (!getContext()) {
      return;
    }
    if (activeEffect === type) {
      updateTargets(type, weatherText);
      syncParticles();
      return;
    }
    stop();
    activeEffect = type;
    updateTargets(type, weatherText);
    syncParticles();
    lastDrawTime = 0;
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
    rainArr.length = 0;
    snowArr.length = 0;
    rainTarget = 0;
    snowTarget = 0;
    lastDrawTime = 0;
    effectTime = 0;
    fpsFrameCount = 0;
    fpsWindowStart = 0;
    reportFps(0);
    const canvas = getCanvas();
    if (ctx && canvas) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  function destroy() {
    stop();
    ctx = null;
  }

  return {
    resize,
    start,
    stop,
    destroy,
  };
}
