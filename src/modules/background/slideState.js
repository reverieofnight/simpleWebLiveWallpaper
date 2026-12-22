// 幻灯片切换动画共享状态：背景模块写入，可视化 WebGL 渲染器读取，
// 仅用于标记当前是否处于切换动画中，动画参数由渲染器直接读取真实计算样式。
export const slideAnimationState = {
  active: false,
};

export function clearSlideAnimationState() {
  slideAnimationState.active = false;
}
