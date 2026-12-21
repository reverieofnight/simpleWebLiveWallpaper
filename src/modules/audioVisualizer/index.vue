<template>
  <div class="audio-visualizer-layer">
    <canvas id="circle-canvas"></canvas>
    <canvas id="bar-canvas"></canvas>
  </div>
</template>

<script setup>
import { onMounted, onBeforeUnmount, computed,ref, watch, nextTick } from 'vue';
import { useStore } from '@/pinia';
import emitter from '@/utils/mitt';
let audioArraySample = new Array(128).fill(0);
// import audioArraySample from '../../../samples/audioArraySample';
const store = useStore();
const fpsLimit = computed(() => store.fpsLimit);
const enableBar = computed(() => store.visSet.enableBar);
const enableCircle = computed(() => store.visSet.enableCircle);
const barFillEffect = computed(() => store.visSet.barFillEffect);
const circleFillEffect = computed(() => store.visSet.circleFillEffect);
const showFPS = computed(() => store.visSet.showFPS);
let initTimer = null;
let audioSimulatorTimer = '';
let resizeHandler = null;
let currentData = new Array(128).fill(0);
let expectData = new Array(128).fill(0);
const playing = ref(false);//是否正在播放
let stopReceive = false;
let fpsThresholdMin = 1 / fpsLimit.value;
let drawAniId = '';
let barAniId = '';
let circleAniId = '';
let isInit = false;
// 初始化
function init(){
  if(initTimer){
    clearTimeout(initTimer);
  }
  initTimer = setTimeout(() => {
    initTimer = null;//清除定时器标识
    console.log('初始化音频可视化层');
    //清空正在播放的数据
    currentData.fill(0);
    //清空预期数据
    expectData.fill(0);
    playing.value = false;
    stopReceive = false;
    isInit = true;
    if(process.env.NODE_ENV === 'production'){
      window.wallpaperRegisterAudioListener(wallpaperAudioListener);
    } else if(process.env.NODE_ENV === 'development') {
      //模拟数据
      let i = 0;
      if(audioSimulatorTimer){
        clearInterval(audioSimulatorTimer);
      }
      audioSimulatorTimer = setInterval(() => {
        let arr = audioArraySample[i];
        wallpaperAudioListener(arr);
        i++;
        if(i >= audioArraySample.length){
          i = 0;
        }
      }, 33.3);
    }
    if(resizeHandler){
      emitter.off('windowResize', resizeHandler);
      resizeHandler = null;
    }
    resizeHandler = handleWindowResize;
    emitter.on('windowResize', resizeHandler);

  })
}
let barCanvas = '';
let circleCanvas = '';
let bctx = '';
let cctx = '';
let windowWidth = window.innerWidth;
let windowHeight = window.innerHeight;
let interval = 2;
let barWidth = (windowWidth - (127 * interval)) / 128;
// 定义中心坐标
let centerX = windowWidth / 2;
let centerY = windowHeight / 2;
function setupCanvasSize(canvas, ctx){
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(windowWidth * dpr);
  canvas.height = Math.round(windowHeight * dpr);
  canvas.style.width = `${windowWidth}px`;
  canvas.style.height = `${windowHeight}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
onMounted(() => {
  barCanvas = document.getElementById('bar-canvas');
  bctx = barCanvas.getContext('2d');
  circleCanvas = document.getElementById('circle-canvas');
  cctx = circleCanvas.getContext('2d');
  setupCanvasSize(barCanvas, bctx);
  setupCanvasSize(circleCanvas, cctx);
  // 开发模式热更新后组件会重新挂载，但父组件不会再次调用 init，这里自动恢复可视化
  if(process.env.NODE_ENV === 'development' && store.visSet.audioVisualizer){
    init();
  }
})
onBeforeUnmount(() => {
  destroy();
});
// 开发模式热更新替换模块前，先清理旧的动画循环和定时器
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    destroy();
  });
}

function handleWindowResize(){
  windowWidth = window.innerWidth;
  windowHeight = window.innerHeight;
  setupCanvasSize(barCanvas, bctx);
  setupCanvasSize(circleCanvas, cctx);
  barWidth = (windowWidth - (127 * interval)) / 128;
  centerX = windowWidth / 2;
  centerY = windowHeight / 2;
}
watch(enableBar,(val) => {
  if(!barAniId && val && playing.value){
    if(!drawAniId){
      drawInit();
    }
    drawBarInit();
  }
  if(barAniId && !val){
    destroyBar();
  }
})
watch(enableCircle,(val) => {
  if(!circleAniId && val && playing.value){
    if(!drawAniId){
      drawInit();
    }
    drawCircleInit();
  }
  if(circleAniId && !val){
    destroyCircle();
  }
})
watch(fpsLimit,(val) => {
  fpsThresholdMin = 1 / val;
})
function wallpaperAudioListener(audioArray){
  if(stopReceive || !audioArray || audioArray.length === 0){
    return;
  }
  //如果音乐停止了，来音乐了，立即播放
  if(playing.value === false && audioArray.some(value => value !== 0)){
    playing.value = true;
    nextTick(() => {
      if(!drawAniId && (enableBar.value || enableCircle.value)){
        drawInit();
      }
      if(!barAniId && enableBar.value){
        drawBarInit();
      }
      if(!circleAniId && enableCircle.value){
        drawCircleInit();
      }
    })
    console.log('音乐开始播放');
  }
  if(playing.value === true){
    if(isInit){
      isInit = false;
      expectData = handlerAudioArray(audioArray);
    } else {
      //如果音乐停止了，则停止绘制
      if(currentData[0] === 0 && audioArray[0] === 0){
        // 判断是否真的停止了
        let reallyStop = currentData.every(value => value === 0) && audioArray.every(value => value === 0);
        if(reallyStop){
          playing.value = false;
          expectData.fill(0);
          console.log('音乐停止');
        } else {
          expectData = handlerAudioArray(audioArray);
        }
      } else {
        expectData = handlerAudioArray(audioArray);
      }
    }
  }
}
//处理音频数据
function handlerAudioArray(data){
  //合并左右声道
  let arr = [];
  for(let i = 0; i < 64;i++ ){
    arr.push(data[i]);
    arr.push(data[i+64]);
  }
  return arr;
}
function drawInit(){
  let last = '';
  let now = '';
  let fpsThreshold = 0;
  let fps = 0;
  let lastRenderTime = 0;
  let renderNum = 0;
  let refreshRate = 30;// 音频刷新率，即每秒产生多少次变化，wallpaper Engine 每秒发送30次频谱数据，所以这里设置为30最为合适。
  let dt = 0;// 帧时间差：记录相邻两帧之间的时间间隔，单位为秒，用于确保动画在不同帧率下表现一致
  drawAniId = requestAnimationFrame(draw);
  function draw(){
    if(!last){
      last = performance.now() / 1000;
      lastRenderTime = last;
    } else {
      now = performance.now() / 1000;
      dt = Math.min(now - last,1);
      last = now;
      if(fpsLimit.value > 0){
        fpsThreshold += dt;
        if(fpsThreshold < fpsThresholdMin){
          drawAniId = requestAnimationFrame(draw);
          return;
        }
        fpsThreshold -= fpsThresholdMin;
        if(showFPS.value){
          renderNum++;
          if(now - lastRenderTime > 1){
            fps = renderNum;
            renderNum = 0;
            lastRenderTime = now;
          }
        } 
      }
    }
    for(let i = 0; i < currentData.length;i++){
      let expect = expectData[i];
      let current = currentData[i];
      let dh = expect - current;
      let step = dh * refreshRate / fpsLimit.value;
      if(Math.abs(step) >= Math.abs(dh)){
        step = dh;
      }
      let nextData = current + step;
      if(nextData < 0.001){
        nextData = 0;
      }
      currentData[i] = nextData;
    }
    if(enableBar.value || enableCircle.value){
      if(playing.value || !currentData.every(value => value === 0)){
        drawAniId = requestAnimationFrame(draw);
      } else {
        drawAniId = '';
      }
    } else {
      drawAniId = '';
    }
  }
}
// 绘制条形可视化层
function drawBarInit(){
  console.log('开始绘制条形可视化');
  let last = '';
  let now = '';
  let fpsThreshold = 0;
  let fps = 0;
  let lastRenderTime = 0;
  let renderNum = 0;
  let dt = 0;// 帧时间差：记录相邻两帧之间的时间间隔,与屏幕刷新率有关，与fps限制无关
  const glassEl = document.getElementById('bar-glass');
  const supportsBackdropFilter = typeof CSS !== 'undefined' && CSS.supports &&
    (CSS.supports('backdrop-filter', 'blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'blur(1px)'));
  const supportsPathClip = typeof CSS !== 'undefined' && CSS.supports &&
    CSS.supports('clip-path', 'path("M 0 0 L 1 1 Z")');
  const supportsFrostedGlass = supportsBackdropFilter && supportsPathClip;
  const formatCoord = (value) => Math.round(value * 100) / 100;
  let lastGlassPath = '';
  // 顶部圆角条形路径（底部贴合屏幕底边）
  function addRoundedBar(path, bar) {
    const { x, top, w, h, r } = bar;
    const bottom = top + h;
    path.moveTo(x, bottom);
    path.lineTo(x, top + r);
    path.quadraticCurveTo(x, top, x + r, top);
    path.lineTo(x + w - r, top);
    path.quadraticCurveTo(x + w, top, x + w, top + r);
    path.lineTo(x + w, bottom);
    path.closePath();
  }
  function roundedBarPathString(bar) {
    const { x, top, w, h, r } = bar;
    const bottom = top + h;
    return `M ${formatCoord(x)} ${formatCoord(bottom)} L ${formatCoord(x)} ${formatCoord(top + r)} Q ${formatCoord(x)} ${formatCoord(top)} ${formatCoord(x + r)} ${formatCoord(top)} L ${formatCoord(x + w - r)} ${formatCoord(top)} Q ${formatCoord(x + w)} ${formatCoord(top)} ${formatCoord(x + w)} ${formatCoord(top + r)} L ${formatCoord(x + w)} ${formatCoord(bottom)} Z`;
  }
  function hideBarGlass(){
    if(glassEl && glassEl.style.display !== 'none'){
      glassEl.style.display = 'none';
    }
    lastGlassPath = '';
  }
  barAniId = requestAnimationFrame(drawBars);
  function drawBars(){
    if(!last){
      last = performance.now() / 1000;
      lastRenderTime = last;
    } else {
      now = performance.now() / 1000;
      dt = Math.min(now - last,1);
      last = now;
      if(fpsLimit.value > 0){
        fpsThreshold += dt;
        if(fpsThreshold < fpsThresholdMin){
          barAniId = requestAnimationFrame(drawBars);
          return;
        }
        fpsThreshold -= fpsThresholdMin;
        if(showFPS.value){
          renderNum++;
          if(now - lastRenderTime > 1){
            fps = renderNum;
            renderNum = 0;
            lastRenderTime = now;
          }
        } 
      }
    }
    bctx.clearRect(0,0,windowWidth,windowHeight);
    if(showFPS.value){
      bctx.font = '20px Arial';
      bctx.fillText(`FPS:${fps}`,100,100);
    }
    // 绘制条形音频bars
    const fillEffect = barFillEffect.value;
    const useFrostedGlass = fillEffect === 'frosted' && supportsFrostedGlass && !!glassEl;
    // 预先计算所有条形几何信息，顶部为圆角
    const bars = [];
    for(let i = 0; i < currentData.length;i++){
      const height = Math.min((windowHeight / 2) * currentData[i],windowHeight);
      const x = (barWidth + interval) * i;
      const y = windowHeight - height;
      const top = y + barWidth / 2;
      const h = height - barWidth / 2;
      if (h <= 0) continue;
      const r = Math.min(barWidth / 2, h / 2);
      bars.push({ x, top, w: barWidth, h, r });
    }
    if (fillEffect === 'none') {
      // 无填充：仅描边轮廓
      const barPath = new Path2D();
      for (const bar of bars) {
        addRoundedBar(barPath, bar);
      }
      bctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
      bctx.shadowBlur = 8;
      bctx.shadowOffsetX = 0;
      bctx.shadowOffsetY = 3;
      bctx.strokeStyle = 'rgba(255,255,255,0.7)';
      bctx.lineWidth = 2;
      bctx.stroke(barPath);
      hideBarGlass();
    } else if (useFrostedGlass) {
      // 毛玻璃填充：Canvas 绘制阴影和玻璃边缘，DOM 层负责真实背景模糊
      const barPath = new Path2D();
      let glassPath = '';
      for (const bar of bars) {
        addRoundedBar(barPath, bar);
        glassPath += ` ${roundedBarPathString(bar)}`;
      }
      if (glassPath) {
        // 柔和阴影：只保留玻璃外侧投影，避免内部被阴影压暗
        bctx.save();
        const outsideClip = new Path2D();
        outsideClip.rect(0, 0, windowWidth, windowHeight);
        outsideClip.addPath(barPath);
        bctx.clip(outsideClip, 'evenodd');
        bctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
        bctx.shadowBlur = 16;
        bctx.shadowOffsetX = 0;
        bctx.shadowOffsetY = 4;
        bctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
        bctx.fill(barPath);
        bctx.restore();

        // 玻璃边缘轮廓
        bctx.save();
        bctx.shadowColor = 'transparent';
        bctx.shadowBlur = 0;
        bctx.shadowOffsetX = 0;
        bctx.shadowOffsetY = 0;
        bctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        bctx.lineWidth = 1;
        bctx.stroke(barPath);
        bctx.restore();

        if (glassPath !== lastGlassPath) {
          const clipValue = `path("${glassPath}")`;
          glassEl.style.clipPath = clipValue;
          glassEl.style.webkitClipPath = clipValue;
          lastGlassPath = glassPath;
        }
        if (glassEl.style.display !== 'block') {
          glassEl.style.display = 'block';
        }
      } else {
        hideBarGlass();
      }
    } else {
      // 半透明填充（毛玻璃不支持时同样降级为此效果）
      const barPath = new Path2D();
      for (const bar of bars) {
        addRoundedBar(barPath, bar);
      }
      // 底部保持原透明度，向上逐渐变淡，增强层次感
      const barGradient = bctx.createLinearGradient(0, 0, 0, windowHeight);
      barGradient.addColorStop(0, 'rgba(255,255,255,0.15)');
      barGradient.addColorStop(0.6, 'rgba(255,255,255,0.42)');
      barGradient.addColorStop(1, 'rgba(255,255,255,0.7)');
      bctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
      bctx.shadowBlur = 8;
      bctx.shadowOffsetX = 0;
      bctx.shadowOffsetY = 3;
      bctx.fillStyle = barGradient;
      bctx.fill(barPath);
      hideBarGlass();
    }
    if(playing.value && enableBar.value){
      barAniId = requestAnimationFrame(drawBars);
    } else {
      barAniId = '';
      bctx.clearRect(0,0,windowWidth,windowHeight);
      hideBarGlass();
    }
  }
}
// 绘制圆形音频bars
function drawCircleInit(){
  console.log('开始绘制圆形可视化');
  let last = '';
  let now = '';
  let fpsThreshold = 0;
  let fps = 0;
  let lastRenderTime = 0;
  let renderNum = 0;
  let dt = 0;// 帧时间差：记录相邻两帧之间的时间间隔，单位为秒，用于确保动画在不同帧率下表现一致
  //定义透明度变量，初始值为 0
  let alpha = 0;
  let isAllZero = false;
  //定义透明度变化速度
  const alphaDecreaseSpeed = 0.5;
  // 基础半径比例（相对于窗口短边）
  const baseRadiusRatio = 0.25;
  //条形数量
  const barCount = currentData.length;
  // 定义角度步长
  const angleStep = (2 * Math.PI) / barCount;
  const cosCache = new Array(barCount); // 预计算 cos 值
  const sinCache = new Array(barCount); // 预计算 sin
  // 预计算 cos 和 sin 值
  for (let i = 0; i < barCount; i++) {
    cosCache[i] = Math.cos(angleStep * i); // 预计算 cos 值
    sinCache[i] = Math.sin(angleStep * i); // 预计算 sin 值
  }
  const glassEl = document.getElementById('circle-glass');
  const supportsBackdropFilter = typeof CSS !== 'undefined' && CSS.supports &&
    (CSS.supports('backdrop-filter', 'blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'blur(1px)'));
  const supportsPathClip = typeof CSS !== 'undefined' && CSS.supports &&
    CSS.supports('clip-path', 'path("M 0 0 L 1 1 Z")');
  const supportsFrostedGlass = supportsBackdropFilter && supportsPathClip;
  let lastGlassLayout = '';
  let lastGlassPath = '';
  let lastGlassOpacity = -1;
  const formatCoord = (value) => Math.round(value * 100) / 100;
  circleAniId = requestAnimationFrame(drawCircle);
  function drawCircle(){
    if(!last){
      last = performance.now() / 1000;
      lastRenderTime = last;
    } else {
      now = performance.now() / 1000;
      dt = Math.min(now - last,1);
      last = now;
      if(fpsLimit.value > 0){
        fpsThreshold += dt;
        if(fpsThreshold < fpsThresholdMin){
          circleAniId = requestAnimationFrame(drawCircle);
          return;
        }
        fpsThreshold -= fpsThresholdMin;
        if(showFPS.value){
          renderNum++;
          if(now - lastRenderTime > 1){
            fps = renderNum;
            renderNum = 0;
            lastRenderTime = now;
          }
        } 
      }
    }
    // 绘制圆形音频bars（平滑曲线）
    // 根据当前窗口尺寸动态计算基础半径
    const baseRadius = Math.min(windowWidth, windowHeight) * baseRadiusRatio;
    const useFrostedGlass = circleFillEffect.value === 'frosted' && supportsFrostedGlass && !!glassEl;
    const useGlassPath = useFrostedGlass;
    const glassMaxRadius = baseRadius + 150;
    const glassLeft = centerX - glassMaxRadius;
    const glassTop = centerY - glassMaxRadius;
    const glassSize = glassMaxRadius * 2;
    if (glassEl && useFrostedGlass) {
      const layoutKey = `${glassLeft}|${glassTop}|${glassSize}`;
      if (layoutKey !== lastGlassLayout) {
        glassEl.style.left = `${glassLeft}px`;
        glassEl.style.top = `${glassTop}px`;
        glassEl.style.width = `${glassSize}px`;
        glassEl.style.height = `${glassSize}px`;
        lastGlassLayout = layoutKey;
      }
    }
    // 设置线条样式，应用透明度
    cctx.clearRect(0,0,windowWidth,windowHeight);
    if (!useFrostedGlass) {
      cctx.strokeStyle = `rgba(255,255,255,${alpha * 0.7})`;
      cctx.lineWidth = 3;
      cctx.shadowColor = `rgba(0, 0, 0, ${alpha * 0.5})`;
      cctx.shadowBlur = 5;
      cctx.shadowOffsetX = 2;
      cctx.shadowOffsetY = 2;
    }

    // 先计算所有点坐标
    const points = new Array(barCount);
    let maxRadius = baseRadius;
    for (let i = 0; i < barCount; i++) {
      // 增大音频数据对半径偏移量的影响，增强反应强度
      const offset = currentData[i] * 150;
      const radius = baseRadius + offset;
      maxRadius = Math.max(maxRadius, radius);
      const x = centerX + radius * cosCache[i];
      const y = centerY + radius * sinCache[i];
      points[i] = { x, y };
    }

    let glassPath = '';
    let shadowPath = null;
    if (points.length > 1) {
      // 使用 Catmull-Rom 样条 + 贝塞尔曲线绘制闭合平滑曲线
      const len = points.length;
      const getPoint = (index) => {
        const i = (index + len) % len;
        return points[i];
      };

      cctx.beginPath();
      // 起点
      const startPoint = getPoint(0);
      cctx.moveTo(startPoint.x, startPoint.y);
      if (useFrostedGlass) {
        shadowPath = new Path2D();
        shadowPath.moveTo(startPoint.x, startPoint.y);
      }
      if (useGlassPath) {
        glassPath = `M ${formatCoord(startPoint.x - glassLeft)} ${formatCoord(startPoint.y - glassTop)}`;
      }

      for (let i = 0; i < len; i++) {
        const p0 = getPoint(i - 1);
        const p1 = getPoint(i);
        const p2 = getPoint(i + 1);
        const p3 = getPoint(i + 2);

        // Catmull-Rom to Bezier 控制点
        const cp1x = p1.x + (p2.x - p0.x) / 6;
        const cp1y = p1.y + (p2.y - p0.y) / 6;
        const cp2x = p2.x - (p3.x - p1.x) / 6;
        const cp2y = p2.y - (p3.y - p1.y) / 6;

        cctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
        if (useFrostedGlass) {
          shadowPath.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
        }
        if (useGlassPath) {
          glassPath += ` C ${formatCoord(cp1x - glassLeft)} ${formatCoord(cp1y - glassTop)} ${formatCoord(cp2x - glassLeft)} ${formatCoord(cp2y - glassTop)} ${formatCoord(p2.x - glassLeft)} ${formatCoord(p2.y - glassTop)}`;
        }
      }

      cctx.closePath();
      if (useFrostedGlass) {
        shadowPath.closePath();
      }
      if (useGlassPath) {
        glassPath += ' Z';
      }
      const shouldDrawCanvasFill = circleFillEffect.value === 'semiTransparent' || (circleFillEffect.value === 'frosted' && !useFrostedGlass);
      if (shouldDrawCanvasFill) {
        // 保底半透明填充：半透明渐变
        cctx.save();
        cctx.shadowColor = 'transparent';
        cctx.shadowBlur = 0;
        cctx.shadowOffsetX = 0;
        cctx.shadowOffsetY = 0;
        cctx.clip();
        const glassRadius = maxRadius + 2;
        const glassGradient = cctx.createRadialGradient(
          centerX - baseRadius * 0.35,
          centerY - baseRadius * 0.4,
          baseRadius * 0.05,
          centerX,
          centerY,
          glassRadius
        );
        glassGradient.addColorStop(0, `rgba(255, 255, 255, ${0.16 * alpha})`);
        glassGradient.addColorStop(0.65, `rgba(255, 255, 255, ${0.08 * alpha})`);
        glassGradient.addColorStop(1, `rgba(255, 255, 255, ${0.025 * alpha})`);
        cctx.fillStyle = glassGradient;
        cctx.fillRect(centerX - glassRadius, centerY - glassRadius, glassRadius * 2, glassRadius * 2);
        cctx.restore();
      }
      if (useFrostedGlass) {
        // 柔和悬浮阴影：只保留玻璃外侧投影，避免内部被阴影压暗
        if (shadowPath) {
          cctx.save();
          const outsideClip = new Path2D();
          outsideClip.rect(0, 0, windowWidth, windowHeight);
          outsideClip.addPath(shadowPath);
          cctx.clip(outsideClip, 'evenodd');
          cctx.shadowColor = `rgba(0, 0, 0, ${alpha * 0.8})`;
          cctx.shadowBlur = 32;
          cctx.shadowOffsetX = 0;
          cctx.shadowOffsetY = 10;
          cctx.fillStyle = `rgba(0, 0, 0, ${alpha * 0.45})`;
          cctx.fill(shadowPath);
          cctx.restore();
        }

        // 玻璃内缘高光：左上亮、右下暗，向内柔和过渡
        cctx.save();
        cctx.clip();
        cctx.shadowColor = 'transparent';
        cctx.shadowBlur = 0;
        cctx.shadowOffsetX = 0;
        cctx.shadowOffsetY = 0;
        const innerRimGradient = cctx.createLinearGradient(
          centerX - baseRadius,
          centerY - baseRadius,
          centerX + baseRadius,
          centerY + baseRadius
        );
        innerRimGradient.addColorStop(0, `rgba(255, 255, 255, ${alpha * 0.35})`);
        innerRimGradient.addColorStop(0.4, `rgba(255, 255, 255, ${alpha * 0.1})`);
        innerRimGradient.addColorStop(0.75, `rgba(255, 255, 255, ${alpha * 0.03})`);
        innerRimGradient.addColorStop(1, `rgba(255, 255, 255, ${alpha * 0.12})`);
        cctx.strokeStyle = innerRimGradient;
        cctx.lineWidth = 5;
        cctx.stroke();
        cctx.restore();

        // 极细玻璃边缘，只保留轻微轮廓
        cctx.save();
        const edgeGradient = cctx.createLinearGradient(
          centerX - baseRadius,
          centerY - baseRadius,
          centerX + baseRadius,
          centerY + baseRadius
        );
        edgeGradient.addColorStop(0, `rgba(255, 255, 255, ${alpha * 0.25})`);
        edgeGradient.addColorStop(0.4, `rgba(255, 255, 255, ${alpha * 0.06})`);
        edgeGradient.addColorStop(0.75, `rgba(255, 255, 255, ${alpha * 0.1})`);
        edgeGradient.addColorStop(1, `rgba(255, 255, 255, ${alpha * 0.16})`);
        cctx.strokeStyle = edgeGradient;
        cctx.lineWidth = 0.9;
        cctx.stroke();
        cctx.restore();
      } else {
        cctx.stroke();// 绘制路径
      }
    }
    if(!playing.value){
      // 检查 currentData 是否全部为 0
      isAllZero = currentData.every(value => value === 0);
    } else if(isAllZero){
      isAllZero = false;
    }
    if (isAllZero && alpha > 0 && !playing.value) {
      // playing.value = false; // 设置播放状态为 false
      // 逐渐降低透明度
      alpha = Math.max(alpha - alphaDecreaseSpeed / fpsLimit.value, 0);
    } else if(alpha < 1 && playing.value) {
      // 有声音时恢复透明度
      alpha = Math.min(alpha + alphaDecreaseSpeed / fpsLimit.value, 1);
    }
    if (glassEl) {
      if (useFrostedGlass && alpha > 0) {
        if (useGlassPath && glassPath && glassPath !== lastGlassPath) {
          const clipValue = `path("${glassPath}")`;
          glassEl.style.clipPath = clipValue;
          glassEl.style.webkitClipPath = clipValue;
          lastGlassPath = glassPath;
        }
        if (lastGlassPath) {
          glassEl.style.display = 'block';
          if (lastGlassOpacity < 0 || Math.abs(alpha - lastGlassOpacity) >= 0.01 || (alpha === 1 && lastGlassOpacity !== 1)) {
            glassEl.style.opacity = alpha.toFixed(3);
            lastGlassOpacity = alpha;
          }
        }
      } else if (glassEl.style.display !== 'none') {
        glassEl.style.display = 'none';
        lastGlassPath = '';
        lastGlassOpacity = -1;
      }
    }
    if(playing.value || (enableCircle.value && alpha > 0)){
      circleAniId = requestAnimationFrame(drawCircle);
    } else {
      circleAniId = '';
      cctx.clearRect(0,0,windowWidth,windowHeight);
    }
  }
}

function destroy(){
  console.log('销毁音频可视化层');
  stopReceive = true;
  // 清除未执行的定时器
  if(initTimer){
    clearTimeout(initTimer);
  }
  if(audioSimulatorTimer){
    clearInterval(audioSimulatorTimer);
  }
  if(drawAniId){
    cancelAnimationFrame(drawAniId);
    drawAniId = '';
  }
  // 取消绘制音频bars动画
  destroyBar();
  // 取消绘制圆形音频bars动画
  destroyCircle();
  //取消订阅事件
  if(resizeHandler){
    emitter.off('windowResize', resizeHandler);
    resizeHandler = null;
  }
}
// 取消绘制音频bars动画
function destroyBar(){
  console.log('销毁条形音频可视化层');
  // 取消绘制音频bars动画
  if(barAniId){
    cancelAnimationFrame(barAniId);
    barAniId = '';
    bctx.clearRect(0,0,windowWidth,windowHeight);
  }
  const glassEl = document.getElementById('bar-glass');
  if(glassEl){
    glassEl.style.display = 'none';
  }
}
// 取消绘制圆形音频bars动画
function destroyCircle(){
  console.log('销毁圆形音频可视化层');
  
  // 取消绘制圆形音频bars动画
  if(circleAniId){
    cancelAnimationFrame(circleAniId);
    circleAniId = '';
    cctx.clearRect(0,0,windowWidth,windowHeight);
  }
  const glassEl = document.getElementById('circle-glass');
  if(glassEl){
    glassEl.style.display = 'none';
  }
}
defineExpose({
  init,
  destroy
})
</script>

<style lang="less" scoped>
#bar-canvas{
  position: absolute;
  z-index: 1;
}
#circle-canvas{
  position: absolute;
  z-index: 2;
}
</style>