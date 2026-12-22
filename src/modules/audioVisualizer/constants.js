// 频谱可视化相关常量
export const BAR_COUNT = 128;
export const SOURCE_BINS = 64;
export const BAR_GAP = 4;
// 基础半径比例（相对于窗口短边）
export const BASE_RADIUS_RATIO = 0.25;
// 振幅比例（相对于窗口短边）
export const RADIUS_AMPLITUDE_RATIO = 0.15;
// 数据平滑速率（每秒逼近目标值的比例）
export const SMOOTH_RATE = 30;
// 音浪平滑速率（每秒），时间常数约 0.1 秒
export const WAVE_SMOOTH_RATE = 10;
// 透明度淡入淡出速度（每秒）
export const ALPHA_FADE_SPEED = 0.5;
// 与旧版一致按 1x 绘制，避免高分屏下画布像素量翻倍拖慢软件渲染
export const MAX_DPR = 1;
// 开发模式模拟音频的推送间隔
export const SAMPLE_INTERVAL_MS = 33.3;
