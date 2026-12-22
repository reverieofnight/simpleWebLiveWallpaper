// 幻灯片切换动画共享状态：背景模块写入，可视化 WebGL 渲染器读取，
// 已知动画可直接按进度生成图层参数，避免每帧读取 DOM 样式与解析 CSS 字符串。
export const slideAnimationState = {
  active: false,
  animation: '',
  startTime: 0,
  duration: 0,
};

export function clearSlideAnimationState() {
  slideAnimationState.active = false;
  slideAnimationState.animation = '';
  slideAnimationState.startTime = 0;
  slideAnimationState.duration = 0;
}
