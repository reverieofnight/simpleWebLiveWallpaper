<template>
  <div class="audio-visualizer-layer">
    <div id="bar-glass" class="bar-glass-layer"></div>
    <div id="circle-glass" class="circle-glass-layer"></div>
    <canvas id="shadow-canvas" ref="shadowCanvasRef"></canvas>
    <canvas id="circle-canvas" ref="circleCanvasRef"></canvas>
    <canvas id="bar-canvas" ref="barCanvasRef"></canvas>
    <div ref="fpsEl" class="fps-display"></div>
  </div>
</template>

<script setup>
import { onMounted, onBeforeUnmount, computed, ref, watch } from 'vue';
import { useStore } from '@/pinia';
import emitter from '@/utils/mitt';
import { MAX_DPR } from './constants';
import { createAudioSource } from './core/audioSource';
import { createEngine } from './core/engine';
import { createBarRenderer } from './render/barRenderer';
import { createWaveRenderer } from './render/waveRenderer';
import { createCircleRenderer } from './render/circleRenderer';
import { createShadowRenderer } from './render/shadowRenderer';

const store = useStore();
const fpsLimit = computed(() => store.fpsLimit);
const enableBar = computed(() => store.visSet.enableBar);
const bottomStyle = computed(() => store.visSet.bottomStyle);
const enableCircle = computed(() => store.visSet.enableCircle);
const barFillEffect = computed(() => store.visSet.barFillEffect);
const barSemiOpacity = computed(() => store.visSet.barSemiOpacity);
const barShadow = computed(() => store.visSet.barShadow);
const circleFillEffect = computed(() => store.visSet.circleFillEffect);
const circleSemiOpacity = computed(() => store.visSet.circleSemiOpacity);
const circleShadow = computed(() => store.visSet.circleShadow);
const showFPS = computed(() => store.visSet.showFPS);

const circleCanvasRef = ref(null);
const barCanvasRef = ref(null);
const shadowCanvasRef = ref(null);
const fpsEl = ref(null);

let initTimer = null;
let resizeHandler = null;
let bctx = null;
let cctx = null;
let sctx = null;
let engine = null;
let barRenderer = null;
let waveRenderer = null;
let circleRenderer = null;
let shadowRenderer = null;
let shadowRafId = 0;
let shadowDirty = false;
let shadowLastTime = 0;
let audioSource = null;
let lastFpsText = '';

const viewport = {
  width: window.innerWidth,
  height: window.innerHeight,
  centerX: window.innerWidth / 2,
  centerY: window.innerHeight / 2,
};

function updateViewport() {
  viewport.width = window.innerWidth;
  viewport.height = window.innerHeight;
  viewport.centerX = viewport.width / 2;
  viewport.centerY = viewport.height / 2;
}

function setupCanvasSize(canvas, ctx) {
  if (!canvas || !ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  canvas.width = Math.round(viewport.width * dpr);
  canvas.height = Math.round(viewport.height * dpr);
  canvas.style.width = `${viewport.width}px`;
  canvas.style.height = `${viewport.height}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// 条形画布只覆盖屏幕下半屏，最高条形顶点到达屏幕高度一半处
function setupBarCanvasSize(canvas, ctx) {
  if (!canvas || !ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  const barHeight = viewport.height / 2;
  canvas.width = Math.max(1, Math.round(viewport.width * dpr));
  canvas.height = Math.max(1, Math.round(barHeight * dpr));
  canvas.style.width = `${viewport.width}px`;
  canvas.style.height = `${barHeight}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// 圆形画布为居中的方形，边长等于屏幕宽高短边，绘制坐标仍使用视口坐标
function setupCircleCanvasSize(canvas, ctx) {
  if (!canvas || !ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  const side = Math.min(viewport.width, viewport.height);
  const left = (viewport.width - side) / 2;
  const top = (viewport.height - side) / 2;
  canvas.width = Math.max(1, Math.round(side * dpr));
  canvas.height = Math.max(1, Math.round(side * dpr));
  canvas.style.left = `${left}px`;
  canvas.style.top = `${top}px`;
  canvas.style.width = `${side}px`;
  canvas.style.height = `${side}px`;
  ctx.setTransform(dpr, 0, 0, dpr, -left * dpr, -top * dpr);
}

function handleWindowResize() {
  updateViewport();
  setupCanvasSize(shadowCanvasRef.value, sctx);
  setupBarCanvasSize(barCanvasRef.value, bctx);
  setupCircleCanvasSize(circleCanvasRef.value, cctx);
  shadowRenderer?.setLayout(viewport);
  barRenderer?.setLayout(viewport);
  waveRenderer?.setLayout(viewport);
  circleRenderer?.setLayout(viewport);
}

// 独立 rAF 循环绘制阴影层
function shadowLoop(nowMs) {
  shadowRafId = requestAnimationFrame(shadowLoop);
  if (!shadowRenderer || !engine) return;
  const now = nowMs / 1000;
  const dt = shadowLastTime ? Math.min(now - shadowLastTime, 1) : 0;
  shadowLastTime = now;
  const barOn = enableBar.value && bottomStyle.value === 'bar' && barShadow.value;
  const waveOn = enableBar.value && bottomStyle.value === 'wave' && barShadow.value;
  const circleOn = enableCircle.value && circleShadow.value;
  if (!barOn && !waveOn && !circleOn) {
    if (shadowDirty || shadowRenderer.isAnimating()) {
      shadowRenderer.clear();
      shadowDirty = false;
    }
    return;
  }
  const playing = engine.isPlaying();
  // 停止播放后继续出帧，直到阴影透明度淡出到 0
  if (!playing && !shadowRenderer.isAnimating()) {
    if (shadowDirty) {
      shadowRenderer.clear();
      shadowDirty = false;
    }
    return;
  }
  shadowRenderer.render(engine.getData(), {
    barShadow: barOn,
    waveShadow: waveOn,
    circleShadow: circleOn,
    waveData: engine.getWaveData(),
    playing,
    dt,
  });
  shadowDirty = true;
}

function startShadowLoop() {
  if (shadowRafId) return;
  shadowRafId = requestAnimationFrame(shadowLoop);
}

function stopShadowLoop() {
  if (shadowRafId) {
    cancelAnimationFrame(shadowRafId);
    shadowRafId = 0;
  }
}

function updateFpsDisplay(fps) {
  if (!fpsEl.value) return;
  const text = `FPS:${fps}`;
  if (text !== lastFpsText) {
    fpsEl.value.textContent = text;
    lastFpsText = text;
  }
}

// 初始化
function init() {
  if (initTimer) {
    clearTimeout(initTimer);
  }
  initTimer = setTimeout(() => {
    initTimer = null;
    console.log('初始化音频可视化层');
    engine?.reset();
    barRenderer?.reset();
    waveRenderer?.reset();
    circleRenderer?.reset();
    audioSource?.start();
    startShadowLoop();
    if (resizeHandler) {
      emitter.off('windowResize', resizeHandler);
      resizeHandler = null;
    }
    resizeHandler = handleWindowResize;
    emitter.on('windowResize', resizeHandler);
  }, 0);
}

function destroy() {
  console.log('销毁音频可视化层');
  if (initTimer) {
    clearTimeout(initTimer);
    initTimer = null;
  }
  audioSource?.stop();
  engine?.stop();
  engine?.reset();
  stopShadowLoop();
  shadowRenderer?.clear();
  shadowDirty = false;
  barRenderer?.reset();
  waveRenderer?.reset();
  circleRenderer?.reset();
  if (resizeHandler) {
    emitter.off('windowResize', resizeHandler);
    resizeHandler = null;
  }
}

onMounted(() => {
  const barCanvas = barCanvasRef.value;
  const circleCanvas = circleCanvasRef.value;
  const shadowCanvas = shadowCanvasRef.value;
  bctx = barCanvas.getContext('2d');
  cctx = circleCanvas.getContext('2d');
  sctx = shadowCanvas.getContext('2d');
  updateViewport();
  setupCanvasSize(shadowCanvas, sctx);
  setupBarCanvasSize(barCanvas, bctx);
  setupCircleCanvasSize(circleCanvas, cctx);
  shadowRenderer = createShadowRenderer({ ctx: sctx });
  barRenderer = createBarRenderer({
    ctx: bctx,
    glassEl: document.getElementById('bar-glass'),
    getFillEffect: () => barFillEffect.value,
    getSemiOpacity: () => barSemiOpacity.value / 100,
    getShadowEnabled: () => false,
  });
  waveRenderer = createWaveRenderer({
    ctx: bctx,
    glassEl: document.getElementById('bar-glass'),
    getFillEffect: () => barFillEffect.value,
    getSemiOpacity: () => barSemiOpacity.value / 100,
  });
  circleRenderer = createCircleRenderer({
    ctx: cctx,
    glassEl: document.getElementById('circle-glass'),
    getFillEffect: () => circleFillEffect.value,
    getSemiOpacity: () => circleSemiOpacity.value / 100,
    getShadowEnabled: () => false,
  });
  shadowRenderer.setLayout(viewport);
  barRenderer.setLayout(viewport);
  waveRenderer.setLayout(viewport);
  circleRenderer.setLayout(viewport);
  startShadowLoop();
  engine = createEngine({
    getFpsLimit: () => fpsLimit.value,
    isActive: () => enableBar.value || enableCircle.value,
    keepAlive: () => !!(enableCircle.value && circleRenderer && circleRenderer.isAnimating()),
    onFrame: ({ dt, data, waveData, playing, fps }) => {
      if (enableBar.value && bottomStyle.value === 'wave') waveRenderer.render(waveData, playing, dt);
      else if (enableBar.value) barRenderer.render(data, playing);
      if (enableCircle.value) circleRenderer.render(data, playing, dt);
      if (showFPS.value) updateFpsDisplay(fps);
    },
  });
  audioSource = createAudioSource({
    onAudio: (audioArray) => engine.feedAudio(audioArray),
  });
  if (fpsEl.value) {
    fpsEl.value.style.display = showFPS.value ? 'block' : 'none';
  }
  // 开发模式热更新后组件会重新挂载，但父组件不会再次调用 init，这里自动恢复可视化
  if (process.env.NODE_ENV === 'development' && store.visSet.audioVisualizer) {
    init();
  }
});

onBeforeUnmount(() => {
  destroy();
});

// 开发模式热更新替换模块前，先清理旧的动画循环和定时器
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    destroy();
  });
}

watch(enableBar, (val) => {
  if (!val) {
    barRenderer?.clear();
    waveRenderer?.clear();
    return;
  }
  if (engine?.isPlaying()) {
    engine.start();
  }
});

watch(bottomStyle, () => {
  barRenderer?.clear();
  waveRenderer?.clear();
  if (engine?.isPlaying()) {
    engine.start();
  }
});

watch(enableCircle, (val) => {
  if (!val) {
    circleRenderer?.reset();
    return;
  }
  if (engine?.isPlaying()) {
    engine.start();
  }
});

watch(showFPS, (val) => {
  if (!fpsEl.value) return;
  fpsEl.value.style.display = val ? 'block' : 'none';
  if (!val) {
    lastFpsText = '';
  }
}, { immediate: true });

defineExpose({
  init,
  destroy,
});
</script>

<style lang="less" scoped>
.circle-glass-layer,
.bar-glass-layer{
  position: absolute;
  z-index: 0;
  display: none;
  pointer-events: none;
  overflow: hidden;
  background-image:
    radial-gradient(circle at 30% 25%, rgba(255,255,255,0.18), transparent 55%),
    linear-gradient(180deg, rgba(255,255,255,0.2) 0%, rgba(255,255,255,0.08) 45%, rgba(255,255,255,0.11) 100%);
  backdrop-filter: blur(6px) saturate(150%) brightness(1.05);
  -webkit-backdrop-filter: blur(6px) saturate(150%) brightness(1.05);
}
.bar-glass-layer{
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
}
#shadow-canvas{
  position: absolute;
  left: 0;
  top: 0;
  z-index: 1;
}
#bar-canvas{
  position: absolute;
  left: 0;
  bottom: 0;
  z-index: 2;
}
#circle-canvas{
  position: absolute;
  left: 0;
  top: 0;
  z-index: 3;
}
.fps-display{
  position: absolute;
  left: 100px;
  top: 82px;
  z-index: 4;
  font: 20px Arial;
  color: rgba(255,255,255,0.75);
  text-shadow: 0 0 3px rgba(0,0,0,0.5);
  pointer-events: none;
  white-space: nowrap;
  display: none;
}
</style>
