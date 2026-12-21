import { BAR_COUNT, SOURCE_BINS, SMOOTH_RATE, WAVE_SMOOTH_RATE } from '../constants';

// 软压缩系数：小值近似线性，大值平滑趋近 1，避免条形顶到画布上沿形成大面积平顶
const SATURATION_GAIN = 1.5;
function softScale(value) {
  if (!(value > 0)) return 0;
  return 1 - Math.exp(-SATURATION_GAIN * value);
}

// 可视化引擎：唯一 rAF 循环，负责数据平滑、播放状态、帧率限制与 FPS 统计
export function createEngine({ getFpsLimit, isActive, keepAlive, onFrame }) {
  const currentData = new Float32Array(BAR_COUNT);
  const waveData = new Float32Array(BAR_COUNT);
  const expectData = new Float32Array(BAR_COUNT);
  let playing = false;
  let running = false;
  let rafId = 0;
  let lastTime = 0;
  let throttleAcc = 0;
  let silentPackets = 0;
  let renderNum = 0;
  let fps = 0;
  let fpsLastTime = 0;
  let firstFrame = true;

  function start() {
    if (running) return;
    running = true;
    rafId = requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function reset() {
    currentData.fill(0);
    waveData.fill(0);
    expectData.fill(0);
    playing = false;
    silentPackets = 0;
    throttleAcc = 0;
    lastTime = 0;
    renderNum = 0;
    fps = 0;
    fpsLastTime = 0;
    firstFrame = true;
  }

  function feedAudio(audioArray) {
    let hasSound = false;
    for (let i = 0; i < SOURCE_BINS; i++) {
      // 频谱数据可能大于 1，软压缩映射到 [0, 1)，既保证绘制范围又避免顶部大面积撞墙
      const left = softScale(audioArray[i] || 0);
      const right = softScale(audioArray[i + SOURCE_BINS] || 0);
      expectData[i * 2] = left;
      expectData[i * 2 + 1] = right;
      if (left > 0 || right > 0) hasSound = true;
    }
    if (hasSound) {
      silentPackets = 0;
      playing = true;
      if (!running && isActive()) start();
    } else {
      silentPackets++;
    }
  }

  function loop(nowMs) {
    if (!running) return;
    const now = nowMs / 1000;
    let dt = 0;
    if (firstFrame) {
      firstFrame = false;
      lastTime = now;
      fpsLastTime = now;
    } else {
      dt = Math.min(now - lastTime, 1);
      lastTime = now;
      const fpsLimit = Number(getFpsLimit());
      // 未配置有效帧率限制时不节流，保持与旧版本一致的满帧渲染
      if (fpsLimit > 0) {
        const minInterval = 1 / fpsLimit;
        throttleAcc += dt;
        if (throttleAcc < minInterval) {
          rafId = requestAnimationFrame(loop);
          return;
        }
        throttleAcc -= minInterval;
      }
    }
    // 按时间平滑逼近目标频谱，保证不同帧率下动画速度一致
    const k = Math.min(SMOOTH_RATE * dt, 1);
    let allZero = true;
    for (let i = 0; i < BAR_COUNT; i++) {
      const current = currentData[i];
      const diff = expectData[i] - current;
      let next = current + diff * k;
      if (next < 0.001) next = 0;
      currentData[i] = next;
      if (next !== 0) allZero = false;
    }
    // 音浪使用更慢的平滑，让波浪起伏更舒缓、不紧跟频谱瞬变
    const waveK = Math.min(WAVE_SMOOTH_RATE * dt, 1);
    for (let i = 0; i < BAR_COUNT; i++) {
      const current = waveData[i];
      let next = current + (currentData[i] - current) * waveK;
      if (next < 0.001) next = 0;
      waveData[i] = next;
    }
    // 连续静音且数据已衰减完毕，判定为停止播放
    if (playing && silentPackets >= 2 && allZero) {
      playing = false;
      expectData.fill(0);
    }
    renderNum++;
    if (now - fpsLastTime > 1) {
      fps = renderNum;
      renderNum = 0;
      fpsLastTime = now;
    }
    onFrame({ dt, data: currentData, waveData, playing, fps });
    const needMoreFrames = keepAlive ? !!keepAlive() : false;
    if ((playing || !allZero || needMoreFrames) && isActive()) {
      rafId = requestAnimationFrame(loop);
    } else {
      running = false;
      rafId = 0;
    }
  }

  return {
    start,
    stop,
    reset,
    feedAudio,
    getData: () => currentData,
    getWaveData: () => waveData,
    isPlaying: () => playing,
    isRunning: () => running,
  };
}
