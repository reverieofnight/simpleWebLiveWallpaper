import { createProgram } from '../audioVisualizer/render/glUtils';
import { SNOW_FALL_SPEED } from './constants';

const RAIN_VERT_SRC = `
attribute vec2 a_corner;
attribute vec4 a_p0; // x0, y0, speed, slant
attribute vec4 a_p1; // length, lineWidth, opacity, unused
uniform vec2 u_res;
uniform float u_time;
uniform float u_speedScale;
varying float v_along;
varying float v_side;
varying float v_halfL;
varying float v_halfW;
varying float v_opacity;
void main() {
  float speed = a_p0.z;
  float slant = a_p0.w;
  float length = a_p1.x;
  float lineWidth = a_p1.y;
  float opacity = a_p1.z;
  float vy = speed * u_speedScale;
  float vx = speed * slant * u_speedScale;
  // 纵向循环下落，等价于原 Canvas 逻辑中落到底部后从顶部重新进入
  float cyc = u_res.y + length + 30.0;
  float s = mod(a_p0.y + vy * u_time + length + 30.0, cyc);
  float y = s - length - 30.0;
  // 横向循环漂移（在屏幕外回绕，避免可见跳变）
  float span = u_res.x + 240.0;
  float x = mod(a_p0.x + vx * u_time + 120.0, span) - 120.0;
  vec2 dir = normalize(vec2(slant, 1.0));
  vec2 nrm = vec2(-dir.y, dir.x);
  float L = length * sqrt(1.0 + slant * slant);
  float halfW = lineWidth * 0.5;
  float pad = halfW + 1.0;
  float halfExt = L * 0.5 + pad;
  vec2 center = vec2(x, y) + dir * (L * 0.5);
  vec2 pos = center + dir * (a_corner.x * halfExt) + nrm * (a_corner.y * pad);
  v_along = a_corner.x * halfExt;
  v_side = a_corner.y * pad;
  v_halfL = L * 0.5;
  v_halfW = halfW;
  v_opacity = opacity;
  vec2 clip = (pos / u_res) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}
`;

const RAIN_FRAG_SRC = `
precision mediump float;
varying float v_along;
varying float v_side;
varying float v_halfL;
varying float v_halfW;
varying float v_opacity;
void main() {
  // 用胶囊形 SDF 绘制带圆头的短雨丝
  float dx = max(abs(v_along) - v_halfL, 0.0);
  float dist = sqrt(dx * dx + v_side * v_side);
  float coverage = 1.0 - smoothstep(max(v_halfW - 0.5, 0.0), v_halfW + 0.5, dist);
  float alpha = coverage * v_opacity;
  gl_FragColor = vec4(alpha, alpha, alpha, alpha);
}
`;

const SNOW_VERT_SRC = `
attribute vec2 a_corner;
attribute vec4 a_p0; // x0, y0, drift, swayAmp
attribute vec4 a_p1; // swayFreq, phase, radius, opacity
uniform vec2 u_res;
uniform float u_time;
uniform float u_speedScale;
uniform float u_fallSpeed;
varying vec2 v_local;
varying float v_radius;
varying float v_opacity;
void main() {
  float radius = a_p1.z;
  float swayAmp = a_p0.w;
  float pad = swayAmp + radius;
  float spanX = u_res.x + 2.0 * pad;
  float xBase = mod(a_p0.x + a_p0.z * u_speedScale * u_time + pad, spanX) - pad;
  float drawX = xBase + sin(a_p1.y + u_time * a_p1.x) * swayAmp;
  float vy = u_fallSpeed * u_speedScale;
  float cycY = u_res.y + 2.0 * radius + 40.0;
  float y = mod(a_p0.y + vy * u_time + radius + 40.0, cycY) - radius - 40.0;
  float ext = radius + 1.0;
  vec2 pos = vec2(drawX, y) + a_corner * ext;
  v_local = a_corner * ext;
  v_radius = radius;
  v_opacity = a_p1.w;
  vec2 clip = (pos / u_res) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}
`;

const SNOW_FRAG_SRC = `
precision mediump float;
varying vec2 v_local;
varying float v_radius;
varying float v_opacity;
void main() {
  float dist = length(v_local);
  float coverage = 1.0 - smoothstep(max(v_radius - 0.5, 0.0), v_radius + 0.5, dist);
  float alpha = coverage * v_opacity;
  gl_FragColor = vec4(alpha, alpha, alpha, alpha);
}
`;

const STRIDE_FLOATS = 10;
const STRIDE_BYTES = STRIDE_FLOATS * 4;
const CORNERS = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

// 绝对时间在单精度浮点中持续增大会导致位置精度下降，定期将当前相位折叠回初始参数并归零计时
const REBASE_INTERVAL = 300;

function getUniforms(programInfo, names) {
  const result = {};
  names.forEach((name) => {
    result[name] = programInfo.loc(name);
  });
  return result;
}

function getAttribs(gl, programInfo) {
  return {
    corner: gl.getAttribLocation(programInfo.program, 'a_corner'),
    p0: gl.getAttribLocation(programInfo.program, 'a_p0'),
    p1: gl.getAttribLocation(programInfo.program, 'a_p1'),
  };
}

// 天气特效 WebGL 渲染器：粒子运动全部由顶点着色器按时间计算，每帧仅更新 uniform 并批量绘制
export function createWeatherWebglRenderer({ canvas, onContextRestored }) {
  if (!canvas) return null;
  const contextAttrs = {
    alpha: true,
    antialias: false,
    premultipliedAlpha: true,
    depth: false,
    stencil: false,
  };
  const gl = canvas.getContext('webgl', contextAttrs) || canvas.getContext('experimental-webgl', contextAttrs);
  if (!gl) return null;

  const rainProgram = createProgram(gl, RAIN_VERT_SRC, RAIN_FRAG_SRC);
  const snowProgram = createProgram(gl, SNOW_VERT_SRC, SNOW_FRAG_SRC);
  if (!rainProgram || !snowProgram) return null;

  const rainAttribs = getAttribs(gl, rainProgram);
  const snowAttribs = getAttribs(gl, snowProgram);
  if (
    rainAttribs.corner < 0 || rainAttribs.p0 < 0 || rainAttribs.p1 < 0 ||
    snowAttribs.corner < 0 || snowAttribs.p0 < 0 || snowAttribs.p1 < 0
  ) {
    return null;
  }
  const rainUniforms = getUniforms(rainProgram, ['u_res', 'u_time', 'u_speedScale']);
  const snowUniforms = getUniforms(snowProgram, ['u_res', 'u_time', 'u_speedScale', 'u_fallSpeed']);

  const rainBuffer = gl.createBuffer();
  const snowBuffer = gl.createBuffer();
  if (!rainBuffer || !snowBuffer) return null;

  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  // 长时间运行遇到显卡驱动重置/TDR 导致上下文丢失时，允许上下文恢复并由编排层重建渲染器
  let contextLost = false;
  let skipGlCleanup = false;
  const handleContextLost = (event) => {
    event.preventDefault();
    contextLost = true;
  };
  const handleContextRestored = () => {
    contextLost = false;
    // 上下文恢复后旧 GPU 资源已由浏览器清空，跳过对失效句柄的 delete 操作
    skipGlCleanup = true;
    if (onContextRestored) {
      onContextRestored();
    }
  };
  canvas.addEventListener('webglcontextlost', handleContextLost, false);
  canvas.addEventListener('webglcontextrestored', handleContextRestored, false);

  let rainCount = 0;
  let snowCount = 0;
  let rainVertexCount = 0;
  let snowVertexCount = 0;
  let rainBuiltWidth = 0;
  let rainBuiltHeight = 0;
  let snowBuiltWidth = 0;
  let snowBuiltHeight = 0;
  let rainParams = null; // 每个雨滴 7 个参数：x, y, speed, slant, length, lineWidth, opacity
  let snowParams = null; // 每个雪花 8 个参数：x, y, drift, swayAmp, swayFreq, phase, radius, opacity
  let rainVertexData = null; // 复用的上传缓冲，避免每次重定基准都新建临时数组
  let snowVertexData = null;
  let shaderTime = 0;
  let enabledAttribs = [];

  function positiveMod(value, mod) {
    const r = value % mod;
    return r < 0 ? r + mod : r;
  }

  function bindAttribs(attribs) {
    enabledAttribs.forEach((loc) => gl.disableVertexAttribArray(loc));
    enabledAttribs = [attribs.corner, attribs.p0, attribs.p1];
    gl.enableVertexAttribArray(attribs.corner);
    gl.vertexAttribPointer(attribs.corner, 2, gl.FLOAT, false, STRIDE_BYTES, 0);
    gl.enableVertexAttribArray(attribs.p0);
    gl.vertexAttribPointer(attribs.p0, 4, gl.FLOAT, false, STRIDE_BYTES, 8);
    gl.enableVertexAttribArray(attribs.p1);
    gl.vertexAttribPointer(attribs.p1, 4, gl.FLOAT, false, STRIDE_BYTES, 24);
  }

  function writeParticle(data, offset, p0, p1) {
    for (let c = 0; c < 6; c++) {
      const co = offset + c * STRIDE_FLOATS;
      data[co] = CORNERS[c][0];
      data[co + 1] = CORNERS[c][1];
      data[co + 2] = p0[0];
      data[co + 3] = p0[1];
      data[co + 4] = p0[2];
      data[co + 5] = p0[3];
      data[co + 6] = p1[0];
      data[co + 7] = p1[1];
      data[co + 8] = p1[2];
      data[co + 9] = p1[3];
    }
  }

  function uploadRainBuffer() {
    const params = rainParams;
    if (!params || rainCount <= 0) return;
    const needed = rainCount * 6 * STRIDE_FLOATS;
    if (!rainVertexData || rainVertexData.length !== needed) {
      rainVertexData = new Float32Array(needed);
    }
    const data = rainVertexData;
    for (let i = 0; i < rainCount; i++) {
      const o = i * 7;
      writeParticle(
        data,
        i * 6 * STRIDE_FLOATS,
        [params[o], params[o + 1], params[o + 2], params[o + 3]],
        [params[o + 4], params[o + 5], params[o + 6], 0]
      );
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, rainBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  }

  function uploadSnowBuffer() {
    const params = snowParams;
    if (!params || snowCount <= 0) return;
    const needed = snowCount * 6 * STRIDE_FLOATS;
    if (!snowVertexData || snowVertexData.length !== needed) {
      snowVertexData = new Float32Array(needed);
    }
    const data = snowVertexData;
    for (let i = 0; i < snowCount; i++) {
      const o = i * 8;
      writeParticle(
        data,
        i * 6 * STRIDE_FLOATS,
        [params[o], params[o + 1], params[o + 2], params[o + 3]],
        [params[o + 4], params[o + 5], params[o + 6], params[o + 7]]
      );
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, snowBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  }

  function rebuildRain(count) {
    const width = canvas.width;
    const height = canvas.height;
    rainCount = count;
    rainBuiltWidth = width;
    rainBuiltHeight = height;
    rainVertexCount = count * 6;
    if (count <= 0) {
      rainParams = null;
      rainVertexData = null;
      return;
    }
    const params = new Float64Array(count * 7);
    for (let i = 0; i < count; i++) {
      const o = i * 7;
      const depth = Math.random();
      params[o] = Math.random() * (width + 120) - 120;
      params[o + 1] = Math.random() * height;
      params[o + 2] = 850 + depth * 650; // speed
      params[o + 3] = 0.18 + Math.random() * 0.1; // slant
      params[o + 4] = 8 + depth * 14; // length
      params[o + 5] = 1 + depth * 0.9; // lineWidth
      params[o + 6] = 0.2 + depth * 0.35; // opacity
    }
    rainParams = params;
    uploadRainBuffer();
  }

  function rebuildSnow(count) {
    const width = canvas.width;
    const height = canvas.height;
    snowCount = count;
    snowBuiltWidth = width;
    snowBuiltHeight = height;
    snowVertexCount = count * 6;
    if (count <= 0) {
      snowParams = null;
      snowVertexData = null;
      return;
    }
    const params = new Float64Array(count * 8);
    for (let i = 0; i < count; i++) {
      const o = i * 8;
      const radius = Math.random() * 2.5 + 1;
      const depth = (radius - 1) / 2.5;
      params[o] = Math.random() * width;
      params[o + 1] = Math.random() * height;
      params[o + 2] = (Math.random() - 0.5) * 24; // drift
      params[o + 3] = 8 + Math.random() * 16; // swayAmp
      params[o + 4] = 0.6 + Math.random() * 1.4; // swayFreq
      params[o + 5] = Math.random() * Math.PI * 2; // phase
      params[o + 6] = radius;
      params[o + 7] = 0.45 + depth * 0.5; // opacity
    }
    snowParams = params;
    uploadSnowBuffer();
  }

  // 用 JS 双精度把 t 时刻的位置/相位折叠为新的初始参数，使着色器时间归零后画面连续无跳变
  function rebaseParticles(t, speedScale) {
    const width = canvas.width;
    const height = canvas.height;
    if (rainParams && rainCount > 0) {
      const params = rainParams;
      for (let i = 0; i < rainCount; i++) {
        const o = i * 7;
        const speed = params[o + 2];
        const slant = params[o + 3];
        const length = params[o + 4];
        const vy = speed * speedScale;
        const vx = vy * slant;
        const cyc = height + length + 30;
        params[o + 1] =
          positiveMod(params[o + 1] + vy * t + length + 30, cyc) - length - 30;
        params[o] = positiveMod(params[o] + vx * t + 120, width + 240) - 120;
      }
      uploadRainBuffer();
    }
    if (snowParams && snowCount > 0) {
      const params = snowParams;
      const twoPi = Math.PI * 2;
      const vy = SNOW_FALL_SPEED * speedScale;
      for (let i = 0; i < snowCount; i++) {
        const o = i * 8;
        const radius = params[o + 6];
        const drift = params[o + 2];
        const swayAmp = params[o + 3];
        const swayFreq = params[o + 4];
        const pad = swayAmp + radius;
        const cycY = height + 2 * radius + 40;
        params[o + 1] =
          positiveMod(params[o + 1] + vy * t + radius + 40, cycY) - radius - 40;
        params[o] =
          positiveMod(params[o] + drift * speedScale * t + pad, width + 2 * pad) - pad;
        params[o + 5] = positiveMod(params[o + 5] + t * swayFreq, twoPi);
      }
      uploadSnowBuffer();
    }
  }

  function setEffect(type, rainTarget, snowTarget) {
    const width = canvas.width;
    const height = canvas.height;
    let rebuilt = false;
    if (
      rainTarget !== rainCount ||
      (rainTarget > 0 && (width !== rainBuiltWidth || height !== rainBuiltHeight))
    ) {
      rebuildRain(rainTarget);
      rebuilt = true;
    }
    if (
      snowTarget !== snowCount ||
      (snowTarget > 0 && (width !== snowBuiltWidth || height !== snowBuiltHeight))
    ) {
      rebuildSnow(snowTarget);
      rebuilt = true;
    }
    if (rebuilt) {
      shaderTime = 0;
    }
  }

  function resize() {
    const width = canvas.width;
    const height = canvas.height;
    gl.viewport(0, 0, width, height);
    let rebuilt = false;
    if (rainCount > 0 && (width !== rainBuiltWidth || height !== rainBuiltHeight)) {
      rebuildRain(rainCount);
      rebuilt = true;
    }
    if (snowCount > 0 && (width !== snowBuiltWidth || height !== snowBuiltHeight)) {
      rebuildSnow(snowCount);
      rebuilt = true;
    }
    if (rebuilt) {
      shaderTime = 0;
    }
  }

  function render(dt, speedScale) {
    if (contextLost) {
      return;
    }
    shaderTime += dt;
    if (shaderTime >= REBASE_INTERVAL) {
      rebaseParticles(shaderTime, speedScale);
      shaderTime = 0;
    }
    const width = canvas.width;
    const height = canvas.height;
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (rainVertexCount > 0) {
      gl.useProgram(rainProgram.program);
      if (rainUniforms.u_res) gl.uniform2f(rainUniforms.u_res, width, height);
      if (rainUniforms.u_time) gl.uniform1f(rainUniforms.u_time, shaderTime);
      if (rainUniforms.u_speedScale) gl.uniform1f(rainUniforms.u_speedScale, speedScale);
      gl.bindBuffer(gl.ARRAY_BUFFER, rainBuffer);
      bindAttribs(rainAttribs);
      gl.drawArrays(gl.TRIANGLES, 0, rainVertexCount);
    }
    if (snowVertexCount > 0) {
      gl.useProgram(snowProgram.program);
      if (snowUniforms.u_res) gl.uniform2f(snowUniforms.u_res, width, height);
      if (snowUniforms.u_time) gl.uniform1f(snowUniforms.u_time, shaderTime);
      if (snowUniforms.u_speedScale) gl.uniform1f(snowUniforms.u_speedScale, speedScale);
      if (snowUniforms.u_fallSpeed) gl.uniform1f(snowUniforms.u_fallSpeed, SNOW_FALL_SPEED);
      gl.bindBuffer(gl.ARRAY_BUFFER, snowBuffer);
      bindAttribs(snowAttribs);
      gl.drawArrays(gl.TRIANGLES, 0, snowVertexCount);
    }
  }

  function clear() {
    gl.clear(gl.COLOR_BUFFER_BIT);
    rainVertexCount = 0;
    snowVertexCount = 0;
    // 标记下次启动需要重新生成粒子
    rainCount = -1;
    snowCount = -1;
    rainParams = null;
    snowParams = null;
    rainVertexData = null;
    snowVertexData = null;
    shaderTime = 0;
  }

  let destroyed = false;
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    canvas.removeEventListener('webglcontextlost', handleContextLost, false);
    canvas.removeEventListener('webglcontextrestored', handleContextRestored, false);
    if (!skipGlCleanup && !gl.isContextLost()) {
      enabledAttribs.forEach((loc) => gl.disableVertexAttribArray(loc));
      gl.deleteBuffer(rainBuffer);
      gl.deleteBuffer(snowBuffer);
      gl.deleteProgram(rainProgram.program);
      gl.deleteProgram(snowProgram.program);
    }
    enabledAttribs = [];
    rainVertexCount = 0;
    snowVertexCount = 0;
    rainCount = 0;
    snowCount = 0;
    rainParams = null;
    snowParams = null;
    rainVertexData = null;
    snowVertexData = null;
    shaderTime = 0;
  }

  return {
    resize,
    setEffect,
    render,
    clear,
    destroy,
  };
}
