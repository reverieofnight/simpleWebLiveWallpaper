<template>
  <div class="audio-visualizer-layer">
    <canvas id="visualizer-canvas" ref="visualizerCanvasRef"></canvas>
    <div ref="fpsEl" class="fps-display"></div>
  </div>
</template>

<script setup>
import { onMounted, onBeforeUnmount, computed, ref, watch } from 'vue';
import { useStore } from '@/pinia';
import emitter from '@/utils/mitt';
import { BAR_COUNT } from './constants';
import { createAudioSource } from './core/audioSource';
import { createEngine } from './core/engine';
import { createWebGLRenderer } from './render/webglRenderer';

// 强制预览：底部条形全部置顶、中心圆静止在最低处，通过控制面板按钮切换
const forcedMaxData = new Float32Array(BAR_COUNT).fill(1);
const forcedZeroData = new Float32Array(BAR_COUNT).fill(0);

const store = useStore();
const forcePreview = computed(() => store.visSet.forcePreview);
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

const visualizerCanvasRef = ref(null);
const fpsEl = ref(null);

let initTimer = null;
let resizeHandler = null;
let engine = null;
let webglRenderer = null;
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

function handleWindowResize() {
  updateViewport();
  webglRenderer?.setLayout(viewport);
}

// WebGL 上下文恢复后重建渲染器与 GPU 资源，避免长时间运行中驱动重置导致可视化永久消失
function handleRendererContextRestored() {
  const canvas = visualizerCanvasRef.value;
  if (!canvas) {
    return;
  }
  if (webglRenderer) {
    webglRenderer.dispose();
    webglRenderer = null;
  }
  const next = createWebGLRenderer({ canvas, onContextRestored: handleRendererContextRestored });
  if (!next) {
    return;
  }
  next.setLayout(viewport);
  webglRenderer = next;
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
    // 关闭可视化时渲染器已被销毁，重新开启需要重建 WebGL 资源
    updateViewport();
    if (!webglRenderer) {
      webglRenderer = createWebGLRenderer({
        canvas: visualizerCanvasRef.value,
        onContextRestored: handleRendererContextRestored,
      });
      webglRenderer?.setLayout(viewport);
    }
    engine?.reset();
    webglRenderer?.reset();
    audioSource?.start();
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
  webglRenderer?.reset();
  webglRenderer?.dispose();
  webglRenderer = null;
  if (resizeHandler) {
    emitter.off('windowResize', resizeHandler);
    resizeHandler = null;
  }
}

onMounted(() => {
  updateViewport();
  webglRenderer = createWebGLRenderer({
    canvas: visualizerCanvasRef.value,
    onContextRestored: handleRendererContextRestored,
  });
  webglRenderer?.setLayout(viewport);
  engine = createEngine({
    getFpsLimit: () => fpsLimit.value,
    isActive: () => enableBar.value || enableCircle.value,
    keepAlive: () => !!(
      forcePreview.value ||
      (webglRenderer && webglRenderer.isAnimating())
    ),
    onFrame: ({ dt, data, waveData, playing, fps }) => {
      const renderPlaying = playing || forcePreview.value;
      const barData = forcePreview.value ? forcedMaxData : data;
      const circleData = forcePreview.value ? forcedZeroData : data;
      if (enableBar.value || enableCircle.value) {
        if (webglRenderer && webglRenderer.prepare()) {
          webglRenderer.render(barData, circleData, waveData, renderPlaying, dt, {
            barShadow: enableBar.value && barShadow.value,
            circleShadow: enableCircle.value && circleShadow.value,
            bottomStyle: bottomStyle.value,
            barOn: enableBar.value,
            circleOn: enableCircle.value,
            barEffect: barFillEffect.value,
            circleEffect: circleFillEffect.value,
            barSemiOpacity: barSemiOpacity.value / 100,
            circleSemiOpacity: circleSemiOpacity.value / 100,
          });
        } else if (webglRenderer) {
          webglRenderer.reset();
        }
      }
      if (showFPS.value) updateFpsDisplay(fps);
    },
  });
  if (forcePreview.value) engine.start();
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
  if (!val && !enableCircle.value) {
    webglRenderer?.reset();
  }
  if (engine?.isPlaying()) {
    engine.start();
  }
});

watch(bottomStyle, () => {
  if (engine?.isPlaying()) {
    engine.start();
  }
});

watch(enableCircle, (val) => {
  if (!val && !enableBar.value) {
    webglRenderer?.reset();
  }
  if (engine?.isPlaying()) {
    engine.start();
  }
});

watch([barFillEffect, circleFillEffect], () => {
  if (engine?.isPlaying()) engine.start();
});

watch(showFPS, (val) => {
  if (!fpsEl.value) return;
  fpsEl.value.style.display = val ? 'block' : 'none';
  if (!val) {
    lastFpsText = '';
  }
}, { immediate: true });

watch(forcePreview, (val) => {
  // 开启时启动渲染循环；关闭后由 keepAlive 的淡出动画自然停止
  if (val) engine?.start();
});

defineExpose({
  init,
  destroy,
});
</script>

<style lang="less" scoped>
#visualizer-canvas{
  position: absolute;
  left: 0;
  top: 0;
  z-index: 2;
  pointer-events: none;
}
.fps-display{
  position: absolute;
  left: 100px;
  top: 82px;
  z-index: 6;
  font: 20px Arial;
  color: rgba(255,255,255,0.75);
  text-shadow: 0 0 3px rgba(0,0,0,0.5);
  pointer-events: none;
  white-space: nowrap;
  display: none;
}
</style>
