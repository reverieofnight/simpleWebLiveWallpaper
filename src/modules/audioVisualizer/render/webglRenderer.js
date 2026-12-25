import { BAR_COUNT, ALPHA_FADE_SPEED, MAX_DPR } from '../constants';
import {
  VERTEX_SRC,
  LAYER_FRAG_SRC,
  BLUR_FRAG_SRC,
  BOTTOM_FRAG_SRC,
  CENTER_FRAG_SRC,
  SCENE_COMPOSITE_FRAG_SRC,
  SOLID_FRAG_SRC,
  COPY_FRAG_SRC,
  SHADOW_COMPOSITE_FRAG_SRC,
  STROKE_FRAG_SRC,
  SURFER_VERTEX_SRC,
  SURFER_FRAG_SRC,
  SURFER_STYLE_FRAG_SRC,
} from './shaders';
import { createProgram, createTarget, createTexture, destroyTarget } from './glUtils';
import { createGeometry, smoothWaveData } from './geometry';
import { createSurfer, SURFER_SPRITE_UV } from './surfer';
import { createBackgroundSource } from './backgroundSource';
import surferIconUrl from '../assets/surfer.svg';

// 背景模糊缓存分辨率、底部低分辨率采样尺寸
const BLUR_SCALE = 0.25;
const BOTTOM_LOW_SCALE = 0.25;
const SHADOW_SCALE = 0.5;
const BLUR_SIGMA = 8;
const SHADOW_SIGMA = 12.5;
const SHADOW_OFFSET = 5;
const SHADOW_STRENGTH = 0.45;
// 阴影模糊的采样支撑半径（全分辨率像素）：8 对采样点 × 步长 sigma/3
const SHADOW_BLUR_SUPPORT = Math.ceil((SHADOW_SIGMA * 8) / 3);
// 阴影最终合成/升采样的裁剪外扩：偏移 + 支撑半径
const SHADOW_COMPOSITE_PAD = SHADOW_OFFSET + SHADOW_BLUR_SUPPORT;
// 模糊中间过程的裁剪外扩：额外留一层支撑半径，避免边缘采样读到旧数据
const SHADOW_WORK_PAD = SHADOW_OFFSET + SHADOW_BLUR_SUPPORT * 2;

// 可视化主渲染器：单画布 WebGL，统一绘制背景毛玻璃、阴影、频谱与冲浪小人
export function createWebGLRenderer({ canvas, onContextRestored }) {
  if (!canvas) return null;
  const gl = canvas.getContext('webgl', {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    depth: false,
    stencil: false,
  }) || canvas.getContext('experimental-webgl', {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    depth: false,
    stencil: false,
  });
  if (!gl) return null;

  const layerProgram = createProgram(gl, VERTEX_SRC, LAYER_FRAG_SRC);
  const blurProgram = createProgram(gl, VERTEX_SRC, BLUR_FRAG_SRC);
  const bottomProgram = createProgram(gl, VERTEX_SRC, BOTTOM_FRAG_SRC);
  const centerProgram = createProgram(gl, VERTEX_SRC, CENTER_FRAG_SRC);
  const solidProgram = createProgram(gl, VERTEX_SRC, SOLID_FRAG_SRC);
  const copyProgram = createProgram(gl, VERTEX_SRC, COPY_FRAG_SRC);
  const shadowCompositeProgram = createProgram(gl, VERTEX_SRC, SHADOW_COMPOSITE_FRAG_SRC);
  const strokeProgram = createProgram(gl, VERTEX_SRC, STROKE_FRAG_SRC);
  const sceneCompositeProgram = createProgram(gl, VERTEX_SRC, SCENE_COMPOSITE_FRAG_SRC);
  const surferProgram = createProgram(gl, SURFER_VERTEX_SRC, SURFER_FRAG_SRC);
  const surferStyleProgram = createProgram(gl, SURFER_VERTEX_SRC, SURFER_STYLE_FRAG_SRC);
  if (!layerProgram || !blurProgram || !bottomProgram || !centerProgram || !solidProgram || !copyProgram || !shadowCompositeProgram || !strokeProgram || !sceneCompositeProgram || !surferProgram || !surferStyleProgram) {
    return null;
  }

  // 预计算 17 抽头高斯权重（中心 + 8 对对称采样点，σ_t=3，采样步长取 sigma/3）
  const blurWeights = new Float32Array(9);
  blurWeights[0] = 1;
  let blurWeightSum = 1;
  for (let i = 1; i <= 8; i++) {
    const w = Math.exp(-(i * i) / 18);
    blurWeights[i] = w;
    blurWeightSum += 2 * w;
  }
  gl.useProgram(blurProgram.program);
  gl.uniform1fv(blurProgram.loc('u_weights[0]'), blurWeights);
  gl.uniform1f(blurProgram.loc('u_weightSum'), blurWeightSum);

  const quadBuffer = gl.createBuffer();
  const shapeBuffer = gl.createBuffer();
  const spriteBuffer = gl.createBuffer();
  if (!quadBuffer || !shapeBuffer || !spriteBuffer) return null;

  // 冲浪小人图标纹理：把 SVG 图标栅格化到离屏画布后上传，绘制时只使用其透明度作为白色轮廓
  const surferIconTexture = createTexture(gl, 1, 1);
  if (!surferIconTexture) return null;
  let surferIconReady = false;
  let disposed = false;
  // 长时间运行遇到驱动重置/TDR 导致 WebGL 上下文丢失时，允许恢复并由组件层重建渲染器
  let contextLost = false;
  let skipGlCleanup = false;
  const handleContextLost = (event) => {
    event.preventDefault();
    contextLost = true;
  };
  const handleContextRestored = () => {
    contextLost = false;
    skipGlCleanup = true;
    if (onContextRestored) {
      onContextRestored();
    }
  };
  canvas.addEventListener('webglcontextlost', handleContextLost, false);
  canvas.addEventListener('webglcontextrestored', handleContextRestored, false);
  function loadSurferIcon() {
    const img = new Image();
    img.onload = () => {
      if (disposed) return;
      const size = 256;
      const iconCanvas = document.createElement('canvas');
      iconCanvas.width = size;
      iconCanvas.height = size;
      const iconCtx = iconCanvas.getContext('2d');
      if (!iconCtx) return;
      iconCtx.drawImage(img, 0, 0, size, size);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, surferIconTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, iconCanvas);
      surferIconReady = true;
    };
    img.src = surferIconUrl;
  }
  loadSurferIcon();
  const surferCorners = new Float32Array(8);
  const spriteData = new Float32Array(16);

  let width = 0;
  let height = 0;
  let centerX = 0;
  let centerY = 0;
  let bgW = 0;
  let bgH = 0;
  let lowW = 0;
  let lowH = 0;
  let shW = 0;
  let shH = 0;
  let targetA = null;
  let targetB = null;
  let rawLowTarget = null;
  let bottomLayerTarget = null;
  let sceneTargetA = null;
  let sceneTargetB = null;
  let shadowMaskTarget = null;
  let shadowCircleTarget = null;
  let shadowBlurTarget = null;
  let shadowQuarterTarget = null;
  let shadowQuarterTargetB = null;
  let targetsReady = false;
  let alpha = 0;
  const waveSmoothBuffer = new Float32Array(BAR_COUNT);

  const geometry = createGeometry({
    getWidth: () => width,
    getHeight: () => height,
    getCenterX: () => centerX,
    getCenterY: () => centerY,
  });
  const surfer = createSurfer({
    getWidth: () => width,
    getHeight: () => height,
  });

  function setupTargets() {
    destroyTarget(gl, targetA);
    destroyTarget(gl, targetB);
    destroyTarget(gl, rawLowTarget);
    destroyTarget(gl, bottomLayerTarget);
    destroyTarget(gl, sceneTargetA);
    destroyTarget(gl, sceneTargetB);
    destroyTarget(gl, shadowMaskTarget);
    destroyTarget(gl, shadowCircleTarget);
    destroyTarget(gl, shadowBlurTarget);
    destroyTarget(gl, shadowQuarterTarget);
    destroyTarget(gl, shadowQuarterTargetB);
    targetA = createTarget(gl, bgW, bgH);
    targetB = createTarget(gl, bgW, bgH);
    rawLowTarget = createTarget(gl, bgW, bgH);
    bottomLayerTarget = createTarget(gl, lowW, lowH);
    sceneTargetA = createTarget(gl, lowW, lowH);
    sceneTargetB = createTarget(gl, lowW, lowH);
    // 阴影遮罩与内部擦除保持全分辨率保证边缘平滑，模糊在 1/4 分辨率计算降低采样开销
    shadowMaskTarget = createTarget(gl, width, height);
    shadowCircleTarget = createTarget(gl, width, height);
    shadowBlurTarget = createTarget(gl, shW, shH);
    shadowQuarterTarget = createTarget(gl, lowW, lowH);
    shadowQuarterTargetB = createTarget(gl, lowW, lowH);
    targetsReady = !!(
      targetA && targetB && rawLowTarget && bottomLayerTarget && sceneTargetA && sceneTargetB &&
      shadowMaskTarget && shadowCircleTarget && shadowBlurTarget && shadowQuarterTarget && shadowQuarterTargetB
    );
  }

  function blurBackground(sigma) {
    gl.disable(gl.BLEND);
    gl.useProgram(blurProgram.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.enableVertexAttribArray(blurProgram.aPos);
    gl.vertexAttribPointer(blurProgram.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(blurProgram.loc('u_res'), width, height);
    gl.uniform2f(blurProgram.loc('u_offset'), 0, 0);
    gl.uniform1i(blurProgram.loc('u_tex'), 0);
    gl.uniform2f(blurProgram.loc('u_uvScale'), 1, 1);
    gl.uniform2f(blurProgram.loc('u_uvOffset'), 0, 0);

    // 第一遍：水平方向模糊，采样降采样后的背景纹理
    gl.bindFramebuffer(gl.FRAMEBUFFER, targetA.fbo);
    gl.viewport(0, 0, bgW, bgH);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, rawLowTarget.tex);
    gl.uniform2f(blurProgram.loc('u_step'), (sigma / 3) / width, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 第二遍：垂直方向模糊，采样第一遍结果
    gl.bindFramebuffer(gl.FRAMEBUFFER, targetB.fbo);
    gl.viewport(0, 0, bgW, bgH);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, targetA.tex);
    gl.uniform2f(blurProgram.loc('u_step'), 0, (sigma / 3) / height);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return true;
  }

  const background = createBackgroundSource({
    gl,
    getWidth: () => width,
    getHeight: () => height,
    getLayerProgram: () => layerProgram,
    getQuadBuffer: () => quadBuffer,
    getRawLowTarget: () => rawLowTarget,
    getBgSize: () => ({ bgW, bgH }),
    blurBackground,
    baseBlurSigma: BLUR_SIGMA,
  });

  function setLayout(vp) {
    if (!gl || contextLost) return;
    width = Math.max(1, vp.width);
    height = Math.max(1, vp.height);
    centerX = vp.centerX;
    centerY = vp.centerY;
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    bgW = Math.max(1, Math.round(width * BLUR_SCALE));
    bgH = Math.max(1, Math.round(height * BLUR_SCALE));
    lowW = Math.max(1, Math.round(width * BOTTOM_LOW_SCALE));
    lowH = Math.max(1, Math.round(height * BOTTOM_LOW_SCALE));
    shW = Math.max(1, Math.round(width * SHADOW_SCALE));
    shH = Math.max(1, Math.round(height * SHADOW_SCALE));
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      0, 0,
      width, 0,
      0, height,
      width, height,
    ]), gl.STATIC_DRAW);
    setupTargets();
    background.resetForLayout();
    surfer.reset();
  }

  function bindShapeBuffer(program, array, floatCount) {
    gl.useProgram(program.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, shapeBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, array.subarray(0, floatCount), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(program.aPos);
    gl.vertexAttribPointer(program.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(program.loc('u_res'), width, height);
    gl.uniform2f(program.loc('u_offset'), 0, 0);
  }

  // 以预乘白色绘制实心/线条形状，用于半透明与无样式频谱
  function drawSolidShape(positions, floatCount, colorAlpha, mode) {
    if (floatCount <= 0) return;
    bindShapeBuffer(solidProgram, positions, floatCount);
    gl.uniform4f(solidProgram.loc('u_color'), colorAlpha, colorAlpha, colorAlpha, colorAlpha);
    gl.drawArrays(mode, 0, floatCount / 2);
  }

  function clearMain() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  // 阴影包围盒裁剪：只对形状外扩模糊半径后的区域执行清屏/模糊/升采样/擦除/合成
  const bboxScratchA = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  const bboxScratchB = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  const bboxScratchC = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

  function computeBBox(positions, floatCount, out) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i + 1 < floatCount; i += 2) {
      const x = positions[i];
      const y = positions[i + 1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    out.minX = minX;
    out.minY = minY;
    out.maxX = maxX;
    out.maxY = maxY;
    return out;
  }

  // 按屏幕坐标包围盒（外扩 pad 个全分辨率像素）设置目标纹理的裁剪区域
  function setScissor(bbox, targetW, targetH, pad) {
    const sx = targetW / width;
    const sy = targetH / height;
    let x0 = Math.floor((bbox.minX - pad) * sx);
    let y0 = Math.floor((bbox.minY - pad) * sy);
    let x1 = Math.ceil((bbox.maxX + pad) * sx);
    let y1 = Math.ceil((bbox.maxY + pad) * sy);
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > targetW) x1 = targetW;
    if (y1 > targetH) y1 = targetH;
    const w = x1 - x0;
    const h = y1 - y0;
    if (w <= 0 || h <= 0) {
      gl.scissor(0, 0, 0, 0);
      return;
    }
    // 屏幕坐标 y 向下，裁剪坐标 y 向上
    gl.scissor(x0, targetH - y1, w, h);
  }

  // 阴影模糊：全分辨率遮罩先经两次 2x 盒式降采样到 1/4 分辨率，
  // 在 1/4 分辨率下做两遍 17 抽头高斯（σ 仍为 SHADOW_SIGMA，模糊半径不变），
  // 再双线性升采样回全分辨率纹理，采样量约为原先半分辨率 33 抽头的 1/8
  function blurShadowTexture(target, bbox) {
    gl.enable(gl.SCISSOR_TEST);
    // 1-2. 降采样：全分辨率 → 半分辨率 → 四分之一分辨率
    gl.disable(gl.BLEND);
    gl.useProgram(copyProgram.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.enableVertexAttribArray(copyProgram.aPos);
    gl.vertexAttribPointer(copyProgram.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(copyProgram.loc('u_res'), width, height);
    gl.uniform2f(copyProgram.loc('u_offset'), 0, 0);
    gl.uniform1i(copyProgram.loc('u_tex'), 0);

    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowBlurTarget.fbo);
    gl.viewport(0, 0, shW, shH);
    setScissor(bbox, shW, shH, SHADOW_WORK_PAD);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, target.tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowQuarterTarget.fbo);
    gl.viewport(0, 0, lowW, lowH);
    setScissor(bbox, lowW, lowH, SHADOW_WORK_PAD);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, shadowBlurTarget.tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 3-4. 四分之一分辨率两遍高斯模糊
    gl.useProgram(blurProgram.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.enableVertexAttribArray(blurProgram.aPos);
    gl.vertexAttribPointer(blurProgram.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(blurProgram.loc('u_res'), width, height);
    gl.uniform2f(blurProgram.loc('u_offset'), 0, 0);
    gl.uniform1i(blurProgram.loc('u_tex'), 0);
    gl.uniform2f(blurProgram.loc('u_uvScale'), 1, 1);
    gl.uniform2f(blurProgram.loc('u_uvOffset'), 0, 0);

    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowQuarterTargetB.fbo);
    gl.viewport(0, 0, lowW, lowH);
    setScissor(bbox, lowW, lowH, SHADOW_WORK_PAD);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, shadowQuarterTarget.tex);
    gl.uniform2f(blurProgram.loc('u_step'), (SHADOW_SIGMA / 3) / width, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowQuarterTarget.fbo);
    gl.viewport(0, 0, lowW, lowH);
    setScissor(bbox, lowW, lowH, SHADOW_WORK_PAD);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, shadowQuarterTargetB.tex);
    gl.uniform2f(blurProgram.loc('u_step'), 0, (SHADOW_SIGMA / 3) / height);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 5. 升采样回全分辨率纹理，供全分辨率内部擦除与合成使用
    gl.useProgram(copyProgram.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.enableVertexAttribArray(copyProgram.aPos);
    gl.vertexAttribPointer(copyProgram.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(copyProgram.loc('u_res'), width, height);
    gl.uniform2f(copyProgram.loc('u_offset'), 0, 0);
    gl.uniform1i(copyProgram.loc('u_tex'), 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, width, height);
    setScissor(bbox, width, height, SHADOW_COMPOSITE_PAD);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, shadowQuarterTarget.tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.SCISSOR_TEST);
  }

  // 把阴影纹理合成到主画布（形状外直接可见），只处理包围盒外扩后的区域
  function compositeShadowTexture(bbox) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.enable(gl.SCISSOR_TEST);
    setScissor(bbox, canvas.width, canvas.height, SHADOW_COMPOSITE_PAD);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(shadowCompositeProgram.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.enableVertexAttribArray(shadowCompositeProgram.aPos);
    gl.vertexAttribPointer(shadowCompositeProgram.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(shadowCompositeProgram.loc('u_res'), width, height);
    gl.uniform2f(shadowCompositeProgram.loc('u_offset'), 0, 0);
    gl.uniform1i(shadowCompositeProgram.loc('u_mask'), 0);
    gl.uniform1f(shadowCompositeProgram.loc('u_alpha'), alpha);
    gl.uniform1f(shadowCompositeProgram.loc('u_strength'), SHADOW_STRENGTH);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, shadowMaskTarget.tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.SCISSOR_TEST);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  function clearShadowTarget(target, bbox) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    if (bbox) {
      gl.enable(gl.SCISSOR_TEST);
      // 清屏范围略大于模糊中间区域，覆盖降采样双线性采样边缘
      setScissor(bbox, width, height, SHADOW_WORK_PAD + 2);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.disable(gl.SCISSOR_TEST);
    } else {
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
  }

  // 渲染偏移后的形状遮罩；fullClear 用于需要被毛玻璃全屏采样的合并遮罩纹理
  function renderShadowMask(target, positions, floatCount, bbox, fullClear) {
    clearShadowTarget(target, fullClear ? null : bbox);
    gl.useProgram(solidProgram.program);
    gl.uniform4f(solidProgram.loc('u_color'), 1, 1, 1, 1);
    bindShapeBuffer(solidProgram, positions, floatCount);
    gl.uniform2f(solidProgram.loc('u_offset'), SHADOW_OFFSET, SHADOW_OFFSET);
    gl.drawArrays(gl.TRIANGLES, 0, floatCount / 2);
  }

  // 在阴影纹理里擦除形状内部，只保留外侧投影
  function eraseShadowInterior(target, positions, floatCount, bbox) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, width, height);
    gl.enable(gl.SCISSOR_TEST);
    setScissor(bbox, width, height, 2);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(solidProgram.program);
    gl.uniform4f(solidProgram.loc('u_color'), 0, 0, 0, 1);
    bindShapeBuffer(solidProgram, positions, floatCount);
    gl.drawArrays(gl.TRIANGLES, 0, floatCount / 2);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
  }

  // 阴影层：底部与中心分别生成阴影、只擦除各自内部，再叠加合成
  function drawShadowLayer(bottomPositions, bottomFloatCount, circlePositions, circleFloatCount, shadowOpts) {
    const needBottom = !!(shadowOpts && shadowOpts.barShadow && bottomFloatCount > 0);
    const needCircle = !!(shadowOpts && shadowOpts.circleShadow && circleFloatCount > 0);
    if (!needBottom && !needCircle) {
      // 无阴影时把阴影纹理清空，避免毛玻璃采样到旧阴影
      clearShadowTarget(shadowMaskTarget);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return;
    }

    let bottomBBox = null;
    let circleBBox = null;

    // 1. 底部阴影：遮罩 → 模糊 → 只擦除底部形状内部
    if (needBottom) {
      bottomBBox = computeBBox(bottomPositions, bottomFloatCount, bboxScratchA);
      // 合并遮罩会被毛玻璃全屏采样，必须整体清空后再裁剪绘制
      renderShadowMask(shadowMaskTarget, bottomPositions, bottomFloatCount, bottomBBox, true);
      blurShadowTexture(shadowMaskTarget, bottomBBox);
      eraseShadowInterior(shadowMaskTarget, bottomPositions, bottomFloatCount, bottomBBox);
    } else {
      clearShadowTarget(shadowMaskTarget);
    }

    // 2. 中心阴影：遮罩 → 模糊 → 只擦除中心圆内部，再叠加到底部阴影纹理
    if (needCircle) {
      circleBBox = computeBBox(circlePositions, circleFloatCount, bboxScratchB);
      renderShadowMask(shadowCircleTarget, circlePositions, circleFloatCount, circleBBox, false);
      blurShadowTexture(shadowCircleTarget, circleBBox);
      eraseShadowInterior(shadowCircleTarget, circlePositions, circleFloatCount, circleBBox);
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadowMaskTarget.fbo);
      gl.viewport(0, 0, width, height);
      gl.enable(gl.SCISSOR_TEST);
      setScissor(circleBBox, width, height, SHADOW_COMPOSITE_PAD);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(copyProgram.program);
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
      gl.enableVertexAttribArray(copyProgram.aPos);
      gl.vertexAttribPointer(copyProgram.aPos, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(copyProgram.loc('u_res'), width, height);
      gl.uniform2f(copyProgram.loc('u_offset'), 0, 0);
      gl.uniform1i(copyProgram.loc('u_tex'), 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, shadowCircleTarget.tex);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
    }

    // 3. 把合并后的阴影合成到主画布（形状外直接可见，玻璃内通过采样压暗）
    let compositeBBox = bottomBBox;
    if (circleBBox) {
      if (bottomBBox) {
        bboxScratchC.minX = Math.min(bottomBBox.minX, circleBBox.minX);
        bboxScratchC.minY = Math.min(bottomBBox.minY, circleBBox.minY);
        bboxScratchC.maxX = Math.max(bottomBBox.maxX, circleBBox.maxX);
        bboxScratchC.maxY = Math.max(bottomBBox.maxY, circleBBox.maxY);
        compositeBBox = bboxScratchC;
      } else {
        compositeBBox = circleBBox;
      }
    }
    compositeShadowTexture(compositeBBox);
  }

  // 绑定冲浪小人图标四边形几何、纹理与通用 uniform
  function bindSurferGeometry(program) {
    const c = surferCorners;
    const uL = SURFER_SPRITE_UV.left;
    const uR = SURFER_SPRITE_UV.right;
    const vT = SURFER_SPRITE_UV.top;
    const vB = SURFER_SPRITE_UV.bottom;
    // 顶点顺序：左下、右下、左上、右上（TRIANGLE_STRIP）
    spriteData[0] = c[0]; spriteData[1] = c[1]; spriteData[2] = uL; spriteData[3] = vB;
    spriteData[4] = c[2]; spriteData[5] = c[3]; spriteData[6] = uR; spriteData[7] = vB;
    spriteData[8] = c[4]; spriteData[9] = c[5]; spriteData[10] = uL; spriteData[11] = vT;
    spriteData[12] = c[6]; spriteData[13] = c[7]; spriteData[14] = uR; spriteData[15] = vT;
    gl.useProgram(program.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, spriteBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, spriteData, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(program.aPos);
    gl.vertexAttribPointer(program.aPos, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(program.aUv);
    gl.vertexAttribPointer(program.aUv, 2, gl.FLOAT, false, 16, 8);
    gl.uniform2f(program.loc('u_res'), width, height);
    gl.uniform1i(program.loc('u_icon'), 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, surferIconTexture);
  }

  // 绘制冲浪小人图标（阴影遮罩/擦除用）：u_alpha 控制透明度，u_offset 用于阴影偏移
  function drawSurferSprite(alphaValue, offsetX, offsetY) {
    if (!surferIconReady) return;
    bindSurferGeometry(surferProgram);
    gl.uniform2f(surferProgram.loc('u_offset'), offsetX, offsetY);
    gl.uniform1f(surferProgram.loc('u_alpha'), alphaValue);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // 主画布绘制冲浪小人：样式跟随底部频谱（毛玻璃 / 半透明 / 线条）
  function drawSurferStyled(effect, alphaValue, semiOpacity, shadowStrength) {
    if (!surferIconReady) return;
    bindSurferGeometry(surferStyleProgram);
    gl.uniform2f(surferStyleProgram.loc('u_offset'), 0, 0);
    gl.uniform1f(surferStyleProgram.loc('u_bottomTop'), height / 2);
    gl.uniform1f(surferStyleProgram.loc('u_bottomHeight'), height / 2);
    gl.uniform1f(surferStyleProgram.loc('u_shadowStrength'), shadowStrength);
    gl.uniform1i(surferStyleProgram.loc('u_bg'), 1);
    gl.uniform1i(surferStyleProgram.loc('u_shadow'), 2);
    let style = 1;
    let finalAlpha = alphaValue * semiOpacity;
    if (effect === 'frosted') {
      style = 2;
      finalAlpha = alphaValue;
    } else if (effect !== 'semiTransparent') {
      style = 0;
      finalAlpha = alphaValue * 0.7;
    }
    gl.uniform1i(surferStyleProgram.loc('u_style'), style);
    gl.uniform1f(surferStyleProgram.loc('u_alpha'), finalAlpha);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, targetB.tex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, shadowMaskTarget.tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // 冲浪小人：用图标透明度生成遮罩，走同一套阴影管线
  function drawSurferShadow(bbox) {
    clearShadowTarget(shadowMaskTarget, bbox);
    drawSurferSprite(1, SHADOW_OFFSET, SHADOW_OFFSET);
    blurShadowTexture(shadowMaskTarget, bbox);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowMaskTarget.fbo);
    gl.viewport(0, 0, width, height);
    gl.enable(gl.SCISSOR_TEST);
    setScissor(bbox, width, height, 2);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
    drawSurferSprite(1, 0, 0);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    compositeShadowTexture(bbox);
  }

  function prepare() {
    if (!gl || contextLost || !targetsReady || !width || !height) return false;
    return background.prepare();
  }

  function render(barData, circleData, waveData, playing, dt, opts) {
    if (!gl || contextLost || !background.isReady()) return false;
    const barOn = !!(opts && opts.barOn);
    const circleOn = !!(opts && opts.circleOn);
    const bottomStyle = opts && opts.bottomStyle ? opts.bottomStyle : 'bar';
    const barEffect = opts && opts.barEffect ? opts.barEffect : 'frosted';
    const circleEffect = opts && opts.circleEffect ? opts.circleEffect : 'frosted';
    const barSemi = Math.min(Math.max(opts && opts.barSemiOpacity != null ? opts.barSemiOpacity : 0.4, 0), 1);
    const circleSemi = Math.min(Math.max(opts && opts.circleSemiOpacity != null ? opts.circleSemiOpacity : 0.2, 0), 1);
    if (playing) {
      if (alpha < 1) alpha = Math.min(alpha + ALPHA_FADE_SPEED * dt, 1);
    } else if (alpha > 0) {
      alpha = Math.max(alpha - ALPHA_FADE_SPEED * dt, 0);
    }
    const surferActive = playing && barOn && bottomStyle === 'wave';
    if (!surferActive) surfer.reset();
    clearMain();
    if (alpha <= 0) return true;

    // 底部形状：条形 / 音浪冲浪（平滑波形）/ 音浪（原始波形）
    const bottomData = barOn && bottomStyle === 'wave' ? smoothWaveData(waveData || barData, waveSmoothBuffer) : barData;
    let bottomShape = null;
    let bottomStrokeShape = null;
    if (barOn) {
      const isWave = bottomStyle === 'wave' || bottomStyle === 'soundWave';
      if (isWave) {
        bottomShape = geometry.buildWavePositions(bottomData);
        if (barEffect === 'none') bottomStrokeShape = geometry.buildWaveStrokePositions(bottomData);
      } else {
        bottomShape = geometry.buildBarPositions(bottomData);
        if (barEffect === 'none') bottomStrokeShape = geometry.buildBarStrokePositions(bottomData);
      }
    }
    const bottomPositions = bottomShape ? bottomShape.positions : null;
    const bottomFloatCount = bottomShape ? bottomShape.count : 0;
    const bottomStrokePositions = bottomStrokeShape ? bottomStrokeShape.positions : null;
    const bottomStrokeFloatCount = bottomStrokeShape ? bottomStrokeShape.count : 0;

    let surferActiveNow = false;
    if (surferActive) {
      surfer.update(bottomData, dt);
      if (surferIconReady) {
        const quad = surfer.buildQuad();
        for (let i = 0; i < 8; i++) surferCorners[i] = quad[i];
        surferActiveNow = true;
      }
    }

    let circleShape = null;
    let strokeShape = null;
    if (circleOn) {
      circleShape = geometry.buildCirclePositions(circleData);
      if (circleEffect === 'frosted') strokeShape = geometry.buildCircleStroke(0.75);
      else if (circleEffect === 'none') strokeShape = geometry.buildCircleStroke(1.5);
    }
    const circlePositions = circleShape ? circleShape.positions : null;
    const circleFloatCount = circleShape ? circleShape.count : 0;
    const strokePositions = strokeShape ? strokeShape.positions : null;
    const strokeFloatCount = strokeShape ? strokeShape.count : 0;

    const barFrosted = barOn && barEffect === 'frosted' && bottomFloatCount > 0;
    const circleFrosted = circleOn && circleEffect === 'frosted' && circleFloatCount > 0;

    // 0. 阴影层
    drawShadowLayer(bottomPositions, bottomFloatCount, circlePositions, circleFloatCount, opts);

    // 1. 底部图层写入低分辨率 FBO，供中心毛玻璃合成背景场景
    gl.bindFramebuffer(gl.FRAMEBUFFER, bottomLayerTarget.fbo);
    gl.viewport(0, 0, lowW, lowH);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (barFrosted) {
      bindShapeBuffer(bottomProgram, bottomPositions, bottomFloatCount);
      gl.uniform1i(bottomProgram.loc('u_bg'), 0);
      gl.uniform1i(bottomProgram.loc('u_shadow'), 1);
      gl.uniform1f(bottomProgram.loc('u_shadowStrength'), SHADOW_STRENGTH);
      gl.uniform1f(bottomProgram.loc('u_alpha'), alpha);
      gl.uniform1f(bottomProgram.loc('u_bottomTop'), height / 2);
      gl.uniform1f(bottomProgram.loc('u_bottomHeight'), height / 2);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, targetB.tex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, shadowMaskTarget.tex);
      gl.drawArrays(gl.TRIANGLES, 0, bottomFloatCount / 2);
    } else if (circleFrosted && barOn) {
      // 中心为毛玻璃时，非毛玻璃的底部形状也要进入中心背景场景
      if (barEffect === 'semiTransparent') {
        drawSolidShape(bottomPositions, bottomFloatCount, barSemi, gl.TRIANGLES);
      } else if (barEffect === 'none' && bottomStrokeFloatCount > 0) {
        drawSolidShape(bottomStrokePositions, bottomStrokeFloatCount, 0.7, gl.TRIANGLES);
      }
    }

    // 2. 合成中心玻璃的背景：原始背景 + 底部层
    if (circleFrosted) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, sceneTargetA.fbo);
      gl.viewport(0, 0, lowW, lowH);
      gl.disable(gl.BLEND);
      gl.useProgram(sceneCompositeProgram.program);
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
      gl.enableVertexAttribArray(sceneCompositeProgram.aPos);
      gl.vertexAttribPointer(sceneCompositeProgram.aPos, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(sceneCompositeProgram.loc('u_res'), width, height);
      gl.uniform2f(sceneCompositeProgram.loc('u_offset'), 0, 0);
      gl.uniform1i(sceneCompositeProgram.loc('u_bg'), 0);
      gl.uniform1i(sceneCompositeProgram.loc('u_bottom'), 1);
      gl.uniform1i(sceneCompositeProgram.loc('u_shadow'), 2);
      gl.uniform1f(sceneCompositeProgram.loc('u_alpha'), alpha);
      gl.uniform1f(sceneCompositeProgram.loc('u_shadowStrength'), SHADOW_STRENGTH);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, rawLowTarget.tex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, bottomLayerTarget.tex);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, shadowMaskTarget.tex);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // 3. 对中心背景场景做高斯模糊
      const blurSigma = background.getBlurSigma();
      gl.useProgram(blurProgram.program);
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
      gl.enableVertexAttribArray(blurProgram.aPos);
      gl.vertexAttribPointer(blurProgram.aPos, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(blurProgram.loc('u_res'), width, height);
      gl.uniform2f(blurProgram.loc('u_offset'), 0, 0);
      gl.uniform1i(blurProgram.loc('u_tex'), 0);
      gl.uniform2f(blurProgram.loc('u_uvScale'), 1, 1);
      gl.uniform2f(blurProgram.loc('u_uvOffset'), 0, 0);

      gl.bindFramebuffer(gl.FRAMEBUFFER, sceneTargetB.fbo);
      gl.viewport(0, 0, lowW, lowH);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, sceneTargetA.tex);
      gl.uniform2f(blurProgram.loc('u_step'), (blurSigma / 3) / width, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, sceneTargetA.fbo);
      gl.viewport(0, 0, lowW, lowH);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, sceneTargetB.tex);
      gl.uniform2f(blurProgram.loc('u_step'), 0, (blurSigma / 3) / height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    // 4. 主画布绘制底部（毛玻璃 / 半透明 / 线条）
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (barFrosted) {
      bindShapeBuffer(bottomProgram, bottomPositions, bottomFloatCount);
      gl.uniform1i(bottomProgram.loc('u_bg'), 0);
      gl.uniform1i(bottomProgram.loc('u_shadow'), 1);
      gl.uniform1f(bottomProgram.loc('u_shadowStrength'), SHADOW_STRENGTH);
      gl.uniform1f(bottomProgram.loc('u_alpha'), alpha);
      gl.uniform1f(bottomProgram.loc('u_bottomTop'), height / 2);
      gl.uniform1f(bottomProgram.loc('u_bottomHeight'), height / 2);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, targetB.tex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, shadowMaskTarget.tex);
      gl.drawArrays(gl.TRIANGLES, 0, bottomFloatCount / 2);
    } else if (barOn && barEffect === 'semiTransparent') {
      drawSolidShape(bottomPositions, bottomFloatCount, alpha * barSemi, gl.TRIANGLES);
    } else if (barOn && barEffect === 'none' && bottomStrokeFloatCount > 0) {
      drawSolidShape(bottomStrokePositions, bottomStrokeFloatCount, alpha * 0.7, gl.TRIANGLES);
    }

    // 5. 主画布绘制中心（毛玻璃 / 半透明 / 线条）
    if (circleFrosted) {
      bindShapeBuffer(centerProgram, circlePositions, circleFloatCount);
      gl.uniform1i(centerProgram.loc('u_backdrop'), 0);
      gl.uniform1f(centerProgram.loc('u_alpha'), alpha);
      const side = Math.min(width, height);
      const left = (width - side) / 2;
      const top = (height - side) / 2;
      gl.uniform4f(centerProgram.loc('u_circleRect'), left, top, side, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, sceneTargetA.tex);
      gl.drawArrays(gl.TRIANGLES, 0, circleFloatCount / 2);
    } else if (circleOn && circleEffect === 'semiTransparent') {
      drawSolidShape(circlePositions, circleFloatCount, alpha * circleSemi, gl.TRIANGLES);
    } else if (circleOn && circleEffect === 'none' && strokeFloatCount > 0) {
      drawSolidShape(strokePositions, strokeFloatCount, alpha * 0.7, gl.TRIANGLE_STRIP);
    }

    // 6. 中心频谱边缘高光描边
    if (circleFrosted && strokeFloatCount > 0) {
      bindShapeBuffer(strokeProgram, strokePositions, strokeFloatCount);
      gl.uniform1f(strokeProgram.loc('u_alpha'), alpha);
      gl.uniform3f(strokeProgram.loc('u_strokeParams'), centerX, centerY, Math.min(width, height) / 2);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, strokeFloatCount / 2);
    }

    // 7. 音浪冲浪小人：样式跟随底部频谱，阴影跟随底部阴影开关
    if (surferActiveNow) {
      const barShadowOn = !!(opts && opts.barShadow);
      if (barShadowOn) {
        const surferBBox = computeBBox(surferCorners, 8, bboxScratchA);
        drawSurferShadow(surferBBox);
      }
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      drawSurferStyled(barEffect, alpha, barSemi, barShadowOn ? SHADOW_STRENGTH : 0);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return true;
  }

  function clear() {
    if (!gl || contextLost) return;
    clearMain();
  }

  function reset() {
    if (!gl) return;
    alpha = 0;
    surfer.reset();
    if (!contextLost) {
      clearMain();
    }
  }

  function dispose() {
    if (!gl) return;
    disposed = true;
    canvas.removeEventListener('webglcontextlost', handleContextLost, false);
    canvas.removeEventListener('webglcontextrestored', handleContextRestored, false);
    const canCleanupGl = !skipGlCleanup && !gl.isContextLost();
    background.dispose(!canCleanupGl);
    if (canCleanupGl) {
      destroyTarget(gl, targetA);
      destroyTarget(gl, targetB);
      destroyTarget(gl, rawLowTarget);
      destroyTarget(gl, bottomLayerTarget);
      destroyTarget(gl, sceneTargetA);
      destroyTarget(gl, sceneTargetB);
      destroyTarget(gl, shadowMaskTarget);
      destroyTarget(gl, shadowCircleTarget);
      destroyTarget(gl, shadowBlurTarget);
      destroyTarget(gl, shadowQuarterTarget);
      destroyTarget(gl, shadowQuarterTargetB);
    }
    targetA = null;
    targetB = null;
    rawLowTarget = null;
    bottomLayerTarget = null;
    sceneTargetA = null;
    sceneTargetB = null;
    shadowMaskTarget = null;
    shadowCircleTarget = null;
    shadowBlurTarget = null;
    shadowQuarterTarget = null;
    shadowQuarterTargetB = null;
    targetsReady = false;
    if (canCleanupGl) {
      if (quadBuffer) gl.deleteBuffer(quadBuffer);
      if (shapeBuffer) gl.deleteBuffer(shapeBuffer);
      if (spriteBuffer) gl.deleteBuffer(spriteBuffer);
      if (surferIconTexture) gl.deleteTexture(surferIconTexture);
      gl.deleteProgram(layerProgram.program);
      gl.deleteProgram(blurProgram.program);
      gl.deleteProgram(bottomProgram.program);
      gl.deleteProgram(centerProgram.program);
      gl.deleteProgram(solidProgram.program);
      gl.deleteProgram(copyProgram.program);
      gl.deleteProgram(shadowCompositeProgram.program);
      gl.deleteProgram(strokeProgram.program);
      gl.deleteProgram(sceneCompositeProgram.program);
      gl.deleteProgram(surferProgram.program);
      gl.deleteProgram(surferStyleProgram.program);
    }
  }

  return {
    setLayout,
    prepare,
    render,
    clear,
    reset,
    dispose,
    isAnimating: () => alpha > 0,
  };
}
