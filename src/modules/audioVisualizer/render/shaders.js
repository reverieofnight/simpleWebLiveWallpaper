export const VERTEX_SRC = `
attribute vec2 a_pos;
uniform vec2 u_res;
uniform vec2 u_offset;
varying vec2 v_pos;
void main() {
  vec2 p = a_pos + u_offset;
  v_pos = p;
  vec2 clip = (p / u_res) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}
`;

export const LAYER_FRAG_SRC = `
precision highp float;
varying vec2 v_pos;
uniform sampler2D u_tex;
uniform vec2 u_screenRes;
uniform vec2 u_layerSize;
uniform vec4 u_inv;
uniform vec2 u_bias;
uniform vec4 u_cover;
uniform float u_opacity;
uniform int u_clipType;
uniform vec2 u_clipCenter;
uniform vec2 u_clipRadius;
uniform vec2 u_targetRes;

bool insideClip(vec2 local) {
  if (u_clipType == 0) return true;
  vec2 d = (local - u_clipCenter) / max(u_clipRadius, vec2(0.0001));
  return dot(d, d) <= 1.0;
}

void main() {
  // 按低分辨率目标像素覆盖的 4x4 屏幕像素做盒式采样，避免高频噪点走样闪烁
  vec2 boxSize = u_screenRes / u_targetRes;
  vec3 sum = vec3(0.0);
  float hit = 0.0;
  for (int y = 0; y < 4; y++) {
    for (int x = 0; x < 4; x++) {
      vec2 sub = (vec2(float(x) + 0.5, float(y) + 0.5) * 0.25 - 0.5) * boxSize;
      vec2 screenPos = v_pos + sub;
      vec2 local = vec2(
        u_inv.x * screenPos.x + u_inv.z * screenPos.y + u_bias.x,
        u_inv.y * screenPos.x + u_inv.w * screenPos.y + u_bias.y
      );
      bool inside = local.x >= 0.0 && local.x <= u_layerSize.x && local.y >= 0.0 && local.y <= u_layerSize.y;
      if (inside) inside = insideClip(local);
      if (inside) {
        vec2 elemUv = vec2(local.x / u_layerSize.x, 1.0 - local.y / u_layerSize.y);
        sum += texture2D(u_tex, elemUv * u_cover.xy + u_cover.zw).rgb;
        hit += 1.0;
      }
    }
  }
  float alpha = hit / 16.0 * u_opacity;
  vec3 col = hit > 0.0 ? sum / hit : vec3(0.0);
  gl_FragColor = vec4(col * alpha, alpha);
}
`;

export const BLUR_FRAG_SRC = `
precision highp float;
varying vec2 v_pos;
uniform sampler2D u_tex;
uniform vec2 u_res;
uniform vec2 u_uvScale;
uniform vec2 u_uvOffset;
uniform vec2 u_step;
uniform float u_weights[9];
uniform float u_weightSum;
void main() {
  vec2 screenUv = vec2(v_pos.x / u_res.x, 1.0 - v_pos.y / u_res.y);
  vec2 uv = screenUv * u_uvScale + u_uvOffset;
  vec3 sum = texture2D(u_tex, uv).rgb;
  // 17 抽头高斯（中心 + 8 对对称采样点），配合降采样后的低分辨率输入避免走样
  for (int i = 1; i <= 8; i++) {
    float fi = float(i);
    vec2 offset = u_step * fi;
    sum += (texture2D(u_tex, uv + offset).rgb + texture2D(u_tex, uv - offset).rgb) * u_weights[i];
  }
  gl_FragColor = vec4(sum / u_weightSum, 1.0);
}
`;

const ADJUST_FN = `
vec3 adjust(vec3 c) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  vec3 outColor = mix(vec3(l), c, 1.5) * 1.05;
  return clamp(outColor, 0.0, 1.0);
}
`;

export const BOTTOM_FRAG_SRC = `
precision highp float;
varying vec2 v_pos;
uniform sampler2D u_bg;
uniform sampler2D u_shadow;
uniform vec2 u_res;
uniform float u_alpha;
uniform float u_shadowStrength;
uniform float u_bottomTop;
uniform float u_bottomHeight;
${ADJUST_FN}
void main() {
  vec2 uv = vec2(v_pos.x / u_res.x, 1.0 - v_pos.y / u_res.y);
  float s = texture2D(u_shadow, uv).r * u_shadowStrength * u_alpha;
  vec3 bg = adjust(texture2D(u_bg, uv).rgb) * (1.0 - s);
  float t = clamp((v_pos.y - u_bottomTop) / u_bottomHeight, 0.0, 1.0);
  float g = t < 0.4 ? mix(0.26, 0.1, t / 0.4) : mix(0.1, 0.04, (t - 0.4) / 0.6);
  vec3 col = mix(bg, vec3(1.0), g);
  // 预乘 alpha 输出，保证淡入淡出时与阴影保持线性同步
  gl_FragColor = vec4(col * u_alpha, u_alpha);
}
`;

export const CENTER_FRAG_SRC = `
precision highp float;
varying vec2 v_pos;
uniform sampler2D u_backdrop;
uniform vec2 u_res;
uniform float u_alpha;
uniform vec4 u_circleRect;
${ADJUST_FN}
void main() {
  vec2 uv = vec2(v_pos.x / u_res.x, 1.0 - v_pos.y / u_res.y);
  vec3 backdrop = adjust(texture2D(u_backdrop, uv).rgb);
  vec2 local = (v_pos - u_circleRect.xy) / u_circleRect.z;
  float dist = length(local - vec2(0.14645));
  float t = clamp(dist / 0.7071, 0.0, 1.0);
  float g;
  if (t < 0.15) {
    g = mix(0.5, 0.25, t / 0.15);
  } else if (t < 0.45) {
    g = mix(0.25, 0.06, (t - 0.15) / 0.3);
  } else {
    g = mix(0.06, 0.0, (t - 0.45) / 0.55);
  }
  vec3 col = mix(backdrop, vec3(1.0), g);
  gl_FragColor = vec4(col * u_alpha, u_alpha);
}
`;

export const SCENE_COMPOSITE_FRAG_SRC = `
precision highp float;
varying vec2 v_pos;
uniform sampler2D u_bg;
uniform sampler2D u_bottom;
uniform sampler2D u_shadow;
uniform vec2 u_res;
uniform float u_alpha;
uniform float u_shadowStrength;
void main() {
  vec2 screenUv = vec2(v_pos.x / u_res.x, 1.0 - v_pos.y / u_res.y);
  float s = texture2D(u_shadow, screenUv).r * u_shadowStrength * u_alpha;
  vec3 bg = texture2D(u_bg, screenUv).rgb * (1.0 - s);
  vec4 bottom = texture2D(u_bottom, screenUv);
  // 底部层为预乘 alpha，按预乘方式合成到场景
  vec3 col = bg * (1.0 - bottom.a) + bottom.rgb;
  gl_FragColor = vec4(col, 1.0);
}
`;

export const SOLID_FRAG_SRC = `
precision highp float;
uniform vec4 u_color;
void main() {
  gl_FragColor = u_color;
}
`;

export const COPY_FRAG_SRC = `
precision highp float;
varying vec2 v_pos;
uniform sampler2D u_tex;
uniform vec2 u_res;
void main() {
  vec2 uv = vec2(v_pos.x / u_res.x, 1.0 - v_pos.y / u_res.y);
  float v = texture2D(u_tex, uv).r;
  gl_FragColor = vec4(v, v, v, v);
}
`;

export const SHADOW_COMPOSITE_FRAG_SRC = `
precision highp float;
varying vec2 v_pos;
uniform sampler2D u_mask;
uniform vec2 u_res;
uniform float u_alpha;
uniform float u_strength;
void main() {
  vec2 uv = vec2(v_pos.x / u_res.x, 1.0 - v_pos.y / u_res.y);
  float m = texture2D(u_mask, uv).r;
  gl_FragColor = vec4(0.0, 0.0, 0.0, m * u_strength * u_alpha);
}
`;

export const STROKE_FRAG_SRC = `
precision highp float;
varying vec2 v_pos;
uniform float u_alpha;
uniform vec3 u_strokeParams;
float gradMain(float t) {
  if (t < 0.35) return mix(0.6, 0.25, t / 0.35);
  if (t < 0.5) return mix(0.25, 0.08, (t - 0.35) / 0.15);
  return mix(0.08, 0.0, clamp((t - 0.5) / 0.1, 0.0, 1.0));
}
float gradRim(float t) {
  float u = 1.0 - t;
  if (u < 0.35) return mix(0.18, 0.07, u / 0.35);
  if (u < 0.5) return mix(0.07, 0.02, (u - 0.35) / 0.15);
  return mix(0.02, 0.0, clamp((u - 0.5) / 0.1, 0.0, 1.0));
}
void main() {
  float t = clamp(
    ((v_pos.x - u_strokeParams.x) + (v_pos.y - u_strokeParams.y) + 2.0 * u_strokeParams.z)
      / (4.0 * u_strokeParams.z),
    0.0,
    1.0
  );
  float a = clamp(gradMain(t) + gradRim(t), 0.0, 1.0) * u_alpha;
  gl_FragColor = vec4(a, a, a, a);
}
`;

// 冲浪小人图标精灵：顶点带 UV，片元只取图标透明度输出预乘白色
export const SURFER_VERTEX_SRC = `
attribute vec2 a_pos;
attribute vec2 a_uv;
uniform vec2 u_res;
uniform vec2 u_offset;
varying vec2 v_pos;
varying vec2 v_uv;
void main() {
  vec2 p = a_pos + u_offset;
  v_pos = p;
  v_uv = a_uv;
  vec2 clip = (p / u_res) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}
`;

export const SURFER_FRAG_SRC = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_icon;
uniform float u_alpha;
void main() {
  float a = texture2D(u_icon, v_uv).a * u_alpha;
  gl_FragColor = vec4(a, a, a, a);
}
`;

// 冲浪小人主画布绘制：样式跟随底部频谱（0 线条 / 1 半透明 / 2 毛玻璃）
export const SURFER_STYLE_FRAG_SRC = `
precision highp float;
varying vec2 v_pos;
varying vec2 v_uv;
uniform sampler2D u_icon;
uniform sampler2D u_bg;
uniform sampler2D u_shadow;
uniform vec2 u_res;
uniform float u_alpha;
uniform float u_shadowStrength;
uniform float u_bottomTop;
uniform float u_bottomHeight;
uniform int u_style;
${ADJUST_FN}
float iconAlpha(vec2 uv) {
  return texture2D(u_icon, uv).a;
}
void main() {
  float a = iconAlpha(v_uv);
  if (u_style == 0) {
    // 线条：取图标边缘形成描边轮廓
    vec2 texel = vec2(1.6 / 256.0);
    float maxN = max(
      max(iconAlpha(v_uv + vec2(texel.x, 0.0)), iconAlpha(v_uv - vec2(texel.x, 0.0))),
      max(iconAlpha(v_uv + vec2(0.0, texel.y)), iconAlpha(v_uv - vec2(0.0, texel.y)))
    );
    float minN = min(
      min(iconAlpha(v_uv + vec2(texel.x, 0.0)), iconAlpha(v_uv - vec2(texel.x, 0.0))),
      min(iconAlpha(v_uv + vec2(0.0, texel.y)), iconAlpha(v_uv - vec2(0.0, texel.y)))
    );
    float edge = clamp(max(maxN - a, a - minN) * 1.6, 0.0, 1.0);
    float alpha = edge * u_alpha;
    gl_FragColor = vec4(alpha, alpha, alpha, alpha);
  } else if (u_style == 1) {
    float alpha = a * u_alpha;
    gl_FragColor = vec4(alpha, alpha, alpha, alpha);
  } else {
    // 毛玻璃：采样底部同一份模糊背景与阴影，并复用相同的渐变提亮
    float alpha = a * u_alpha;
    vec2 uv = vec2(v_pos.x / u_res.x, 1.0 - v_pos.y / u_res.y);
    float s = texture2D(u_shadow, uv).r * u_shadowStrength * u_alpha;
    vec3 bg = adjust(texture2D(u_bg, uv).rgb) * (1.0 - s);
    float t = clamp((v_pos.y - u_bottomTop) / u_bottomHeight, 0.0, 1.0);
    float g = t < 0.4 ? mix(0.26, 0.1, t / 0.4) : mix(0.1, 0.04, (t - 0.4) / 0.6);
    vec3 col = mix(bg, vec3(1.0), g);
    gl_FragColor = vec4(col * alpha, alpha);
  }
}
`;
