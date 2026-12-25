<template>
  <div v-show="showLayer" class="clock-layer" :style="clockLayerStyle">
    <div class="clock-wrapper" :style="{opacity: clockOpacity, fontFamily: clockFontFamily, fontWeight: clockFontWeight, color: clockColor, textShadow: clockTextShadow, transform: clockTransform}">
      <div class="clock" :class="{'digit-animation': settings.clockDigitAnimation, 'hourly-pulse': hourlyPulseActive}" :style="{fontSize:scaledBase * 12 + 'px'}">
        <div class="hour">
          <span v-for="(digit, index) in hourDigits" :key="index" class="bit" :style="{width:bitWidth}">
            <Transition name="digit">
              <span :key="digit" class="digit">{{ digit }}</span>
            </Transition>
          </span>
        </div>
        <div class="dot" :class="dotActive && 'active'">:</div>
        <div class="minute">
          <span v-for="(digit, index) in minuteDigits" :key="index" class="bit" :style="{width:bitWidth}">
            <Transition name="digit">
              <span :key="digit" class="digit">{{ digit }}</span>
            </Transition>
          </span>
        </div>
        <template v-if="showSeconds">
          <div class="dot" :class="dotActive && 'active'">:</div>
          <div class="second">
            <span v-for="(digit, index) in secondDigits" :key="index" class="bit" :style="{width:bitWidth}">
              <Transition name="digit">
                <span :key="digit" class="digit">{{ digit }}</span>
              </Transition>
            </span>
          </div>
        </template>
        <div v-if="time.period" class="period">{{ time.period }}</div>
      </div>
      <div v-if="time.dateLine || time.yearLine || time.lunarLine || time.countdownLine" class="date-wrapper" :style="{opacity: extraOpacity}">
        <div v-if="time.dateLine" class="date" :style="{fontSize:dateFontSize + 'px'}">
          {{ time.dateLine }}
        </div>
        <div v-if="time.lunarLine" class="lunar" :style="{fontSize:lunarFontSize + 'px'}">
          {{ time.lunarLine }}
        </div>
        <div v-if="time.yearLine" class="year" :style="{fontSize:dateFontSize + 'px'}">
          {{ time.yearLine }}
        </div>
        <div v-if="time.countdownLine" class="countdown" :style="{fontSize:countdownFontSize + 'px'}">
          {{ time.countdownLine }}
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref,reactive,computed,watch } from 'vue';
import dayjs from 'dayjs';
import { useStore } from '@/pinia';
import { CLOCK_DEFAULTS, CLOCK_FONT_FAMILIES, CLOCK_YAHEI_LIGHT_FAMILY, CLOCK_FONT_SIZE_MIN, CLOCK_FONT_SIZE_MAX } from './constants';
import { formatClock } from './formatter';
import { sampleBackgroundThemeColor } from './autoColor';
const props = defineProps({
  // 时钟基础宽度
  base: {
    type: Number,
    default: 0
  }
})
const store = useStore();
const settings = computed(() => {
  const merged = { ...CLOCK_DEFAULTS };
  Object.keys(CLOCK_DEFAULTS).forEach((key) => {
    const value = store.clockSet[key];
    if(value !== undefined && value !== null){
      merged[key] = value;
    }
  });
  return merged;
});
const showSeconds = computed(() => settings.value.clockShowSeconds !== false);
const currentMinutes = ref(0);
const baseOpacity = computed(() => {
  const raw = settings.value.clockOpacity;
  const value = typeof raw === 'number' ? raw : CLOCK_DEFAULTS.clockOpacity;
  return Math.min(100, Math.max(0, value)) / 100;
});
function parseTimeToMinutes(raw){
  const match = String(raw || '').trim().match(/^(\d{1,2}):(\d{1,2})$/);
  if(!match){
    return null;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if(hour < 0 || hour > 23 || minute < 0 || minute > 59){
    return null;
  }
  return hour * 60 + minute;
}
//夜间自动调暗：按设定的时间段降低整体透明度（支持跨零点）
const clockOpacity = computed(() => {
  if(settings.value.clockNightDim !== true){
    return baseOpacity.value;
  }
  const start = parseTimeToMinutes(settings.value.clockNightDimStart);
  const end = parseTimeToMinutes(settings.value.clockNightDimEnd);
  if(start === null || end === null || start === end){
    return baseOpacity.value;
  }
  const minutes = currentMinutes.value;
  const inRange = start < end ? (minutes >= start && minutes < end) : (minutes >= start || minutes < end);
  if(!inRange){
    return baseOpacity.value;
  }
  const raw = settings.value.clockNightDimOpacity;
  const night = (typeof raw === 'number' ? Math.min(100, Math.max(0, raw)) : CLOCK_DEFAULTS.clockNightDimOpacity) / 100;
  return Math.min(baseOpacity.value, night);
});
const clockFontFamily = computed(() => {
  const key = settings.value.clockFont;
  if((key === 'sans' && settings.value.clockFontWeight === 'light') || key === 'yaheiLight'){
    return CLOCK_YAHEI_LIGHT_FAMILY;
  }
  return CLOCK_FONT_FAMILIES[key] || CLOCK_FONT_FAMILIES.bahnschrift;
});
const FONT_WEIGHTS = {
  light:300,
  regular:400,
  semibold:600,
};
const clockFontWeight = computed(() => FONT_WEIGHTS[settings.value.clockFontWeight] || 400);
function toColorChannel(value){
  const num = Number(value);
  if(!Number.isFinite(num)) return 0;
  return Math.round(Math.min(1, Math.max(0, num)) * 255);
}
function parseClockColor(raw){
  if(raw && typeof raw === 'object'){
    return `rgb(${toColorChannel(raw.r)}, ${toColorChannel(raw.g)}, ${toColorChannel(raw.b)})`;
  }
  const parts = String(raw || '').trim().split(/\s+/).map(Number);
  if(parts.length === 3 && parts.every((value) => Number.isFinite(value))){
    return `rgb(${toColorChannel(parts[0])}, ${toColorChannel(parts[1])}, ${toColorChannel(parts[2])})`;
  }
  return 'rgb(255, 255, 255)';
}
//自动配色：跟随背景实时提取主题色，采样不可用时回退手动颜色
const autoThemeColor = ref(null);
let autoColorTimer = null;
const AUTO_COLOR_INTERVAL = 1500;
function refreshAutoColor(force = false){
  if(settings.value.clockAutoColor !== true){
    return;
  }
  autoThemeColor.value = sampleBackgroundThemeColor({ force });
}
function stopAutoColorTimer(){
  if(autoColorTimer){
    clearInterval(autoColorTimer);
    autoColorTimer = null;
  }
}
function startAutoColorTimer(){
  stopAutoColorTimer();
  refreshAutoColor(true);
  autoColorTimer = setInterval(() => {
    refreshAutoColor();
  }, AUTO_COLOR_INTERVAL);
}
const clockColor = computed(() => {
  if(settings.value.clockAutoColor === true && autoThemeColor.value){
    return autoThemeColor.value;
  }
  return parseClockColor(settings.value.clockColor);
});
const clockTextShadow = computed(() => {
  if(settings.value.clockTextShadow === false){
    return 'none';
  }
  const raw = settings.value.clockTextShadowStrength;
  const strength = typeof raw === 'number' ? Math.min(100, Math.max(0, raw)) : CLOCK_DEFAULTS.clockTextShadowStrength;
  if(strength <= 0){
    return 'none';
  }
  const blur = strength * 0.2;
  const alpha = (strength * 0.006).toFixed(3);
  return `0 0 ${blur}px rgba(0,0,0,${alpha})`;
});
const fontScale = computed(() => {
  const raw = settings.value.clockFontSize;
  const value = typeof raw === 'number' ? raw : CLOCK_DEFAULTS.clockFontSize;
  return Math.min(CLOCK_FONT_SIZE_MAX, Math.max(CLOCK_FONT_SIZE_MIN, value)) / 100;
});
const scaledBase = computed(() => props.base * fontScale.value);
const extraFontScale = computed(() => {
  const raw = settings.value.clockExtraFontSize;
  const value = typeof raw === 'number' ? raw : CLOCK_DEFAULTS.clockExtraFontSize;
  return Math.min(150, Math.max(50, value)) / 100;
});
const extraOpacity = computed(() => {
  const raw = settings.value.clockExtraOpacity;
  const value = typeof raw === 'number' ? raw : CLOCK_DEFAULTS.clockExtraOpacity;
  return Math.min(100, Math.max(0, value)) / 100;
});
//数码字体沿用 0.5em 固定宽度，其余系统字体按实际数字宽度 1ch 排布，避免相邻数字重叠
const bitWidth = computed(() => settings.value.clockFont === 'digital' ? scaledBase.value * 6 + 'px' : '1ch');
//以屏幕中心为 0 点，按屏幕宽高的百分比调整位置，范围 -50 ~ 50
function clampOffset(raw){
  const value = typeof raw === 'number' ? raw : 0;
  return Math.min(50, Math.max(-50, value));
}
const clockLayerStyle = computed(() => ({
  left: `calc(50% + ${clampOffset(settings.value.clockOffsetX)}vw)`,
  top: `calc(50% + ${clampOffset(settings.value.clockOffsetY)}vh)`
}));
//防烧屏微偏移
const shift = reactive({
  x: 0,
  y: 0,
});
const clockTransform = computed(() => `translate3d(${shift.x}px, ${shift.y}px, 0)`);
let shiftTimer = null;
const SHIFT_RANGE = 25;
const SHIFT_MIN_INTERVAL = 3 * 60 * 1000;
const SHIFT_MAX_INTERVAL = 5 * 60 * 1000;
function pickShiftValue(){
  return Math.round((Math.random() * 2 - 1) * SHIFT_RANGE);
}
function clearShiftTimer(){
  if(shiftTimer){
    clearTimeout(shiftTimer);
    shiftTimer = null;
  }
}
function resetShift(){
  shift.x = 0;
  shift.y = 0;
}
function scheduleShift(){
  clearShiftTimer();
  const delay = SHIFT_MIN_INTERVAL + Math.random() * (SHIFT_MAX_INTERVAL - SHIFT_MIN_INTERVAL);
  shiftTimer = setTimeout(() => {
    shiftTimer = null;
    shift.x = pickShiftValue();
    shift.y = pickShiftValue();
    scheduleShift();
  }, delay);
}
function startShift(){
  resetShift();
  scheduleShift();
}

const time = reactive({
  dateLine:'',
  yearLine:'',
  lunarLine:'',
  countdownLine:'',
  hour:'',
  minute:'',
  second:'',
  period:'',
})
const hourDigits = computed(() => time.hour.split(''));
const minuteDigits = computed(() => time.minute.split(''));
const secondDigits = computed(() => time.second.split(''));
const viewportHeight = ref(window.innerHeight);
function handleResize(){
  viewportHeight.value = window.innerHeight;
}
//农历与纪念日附加行按日期字号的比例渲染，视觉大小与年份行接近
const EXTRA_FONT_SCALE = 0.85;
//日期区域按行数自适应缩放，避免显示附加信息后超出屏幕底部
const dateFontSize = computed(() => {
  const base = scaledBase.value;
  const desired = base * 4 * extraFontScale.value;
  const weight = (time.dateLine ? 1 : 0) + (time.yearLine ? 1 : 0)
    + (time.lunarLine ? EXTRA_FONT_SCALE : 0) + (time.countdownLine ? EXTRA_FONT_SCALE : 0);
  if(!weight){
    return desired;
  }
  const available = viewportHeight.value / 2 - base * 6 - (settings.value.clockAntiBurnIn ? SHIFT_RANGE : 0);
  if(available <= 0){
    return desired;
  }
  return Math.min(desired, available / weight);
});
const lunarFontSize = computed(() => dateFontSize.value * EXTRA_FONT_SCALE);
const countdownFontSize = computed(() => dateFontSize.value * EXTRA_FONT_SCALE);
//时钟更新定时器
let timer = null;
//是否显示时钟层
const showLayer = ref(false);
//冒号激活状态
const dotActive = computed(() => {
  const style = settings.value.clockColonStyle;
  if(style === 'steady'){
    return true;
  }
  const second = Number(time.second) || 0;
  if(style === 'slow'){
    return Math.floor(second / 2) % 2 === 0;
  }
  return second % 2 === 0;
});
//整点轻微脉冲动效
const hourlyPulseActive = ref(false);
let hourlyPulseTimer = null;
let lastHourKey = '';
function clearHourlyPulse(){
  if(hourlyPulseTimer){
    clearTimeout(hourlyPulseTimer);
    hourlyPulseTimer = null;
  }
}
function triggerHourlyPulse(){
  if(settings.value.clockHourlyEffect !== true){
    return;
  }
  hourlyPulseActive.value = false;
  clearHourlyPulse();
  hourlyPulseActive.value = true;
  hourlyPulseTimer = setTimeout(() => {
    hourlyPulseActive.value = false;
    hourlyPulseTimer = null;
  }, 1600);
}
function renderTime(){
  const now = dayjs();
  currentMinutes.value = now.hour() * 60 + now.minute();
  const hourKey = `${now.year()}-${now.month()}-${now.date()}-${now.hour()}`;
  if(lastHourKey !== '' && hourKey !== lastHourKey && now.minute() === 0 && now.second() === 0){
    triggerHourlyPulse();
  }
  lastHourKey = hourKey;
  Object.assign(time, formatClock(now, settings.value));
}
function clearTimer(){
  if(timer){
    clearTimeout(timer);
    timer = null;
  }
}
//对齐到下一个整秒触发，每次触发后基于当前时间重新计算，避免累计漂移
function scheduleTick(){
  clearTimer();
  const delay = 1000 - (Date.now() % 1000);
  timer = setTimeout(() => {
    timer = null;
    renderTime();
    scheduleTick();
  }, delay);
}
//壁纸从全屏暂停或休眠恢复后立即刷新并重新对齐
function handleResume(){
  if(!showLayer.value || document.hidden){
    return;
  }
  renderTime();
  scheduleTick();
}
function handleVisibilityChange(){
  if(!document.hidden){
    handleResume();
  }
}
function init(){
  showLayer.value = true;
  viewportHeight.value = window.innerHeight;
  clearTimer();
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('focus', handleResume);
  window.addEventListener('resize', handleResize);
  renderTime();
  scheduleTick();
  if(settings.value.clockAntiBurnIn){
    startShift();
  }
  if(settings.value.clockAutoColor){
    startAutoColorTimer();
  }
}
function destroy(){
  showLayer.value = false;
  clearTimer();
  stopAutoColorTimer();
  autoThemeColor.value = null;
  clearShiftTimer();
  resetShift();
  clearHourlyPulse();
  hourlyPulseActive.value = false;
  lastHourKey = '';
  document.removeEventListener('visibilitychange', handleVisibilityChange);
  window.removeEventListener('focus', handleResume);
  window.removeEventListener('resize', handleResize);
}
watch(settings, () => {
  if(showLayer.value){
    renderTime();
    refreshAutoColor();
  }
});
watch(() => settings.value.clockAutoColor, (enabled) => {
  if(enabled && showLayer.value){
    startAutoColorTimer();
  } else {
    stopAutoColorTimer();
    autoThemeColor.value = null;
  }
});
watch(() => settings.value.clockAntiBurnIn, (enabled) => {
  if(enabled && showLayer.value){
    startShift();
  } else {
    clearShiftTimer();
    resetShift();
  }
});
watch(() => settings.value.clockHourlyEffect, (enabled) => {
  if(!enabled){
    clearHourlyPulse();
    hourlyPulseActive.value = false;
  }
});

defineExpose({
  init,
  destroy,
})
</script>

<style lang="less" scoped>
.clock-layer{
  position: absolute;
  z-index: 3;
  left: 50%;
  top: 50%;
  width: max-content;
  transform: translate3d(-50%,-50%,0);
}
.clock-wrapper{
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  line-height: 1;
  transition: opacity 0.3s ease, transform 0.8s ease, color 0.8s ease;
  .date-wrapper{
    position: absolute;
    top: 100%;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    line-height: 1;
    white-space: nowrap;
    transition: opacity 0.3s ease;
  }
  .clock{
    display: flex;
    font-variant-numeric: tabular-nums;
    &.hourly-pulse{
      animation: hourly-pulse 1.6s ease-out;
    }
    .hour{
      display: flex;
      flex-shrink: 0;
    }
    .minute{
      display: flex;
      flex-shrink: 0;
    }
    .second{
      display: flex;
      flex-shrink: 0;
    }
    .bit{
      position: relative;
      display: block;
      height: 1em;
      text-align: end;
    }
    .digit{
      position: absolute;
      top: 0;
      left: 0;
      display: block;
      width: 100%;
      height: 100%;
      line-height: 1;
      text-align: end;
    }
    &.digit-animation{
      .digit-enter-active,
      .digit-leave-active{
        transition: opacity 0.18s ease, transform 0.18s ease;
      }
      .digit-enter-from{
        opacity: 0;
        transform: translateY(0.12em);
      }
      .digit-leave-to{
        opacity: 0;
        transform: translateY(-0.12em);
      }
    }
    .dot{
      opacity: 0.4;
      transform: translateY(-5%);
    }
    .dot.active{
      opacity: 1;
    }
    .period{
      font-size: 0.22em;
      align-self: flex-end;
      margin-left: 0.4em;
      margin-bottom: 0.25em;
    }
  }
}
@keyframes hourly-pulse{
  0%{
    transform: scale(1);
    filter: brightness(1);
  }
  22%{
    transform: scale(1.015);
    filter: brightness(1.35);
  }
  100%{
    transform: scale(1);
    filter: brightness(1);
  }
}
</style>
