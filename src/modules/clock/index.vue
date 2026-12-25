<template>
  <div v-show="showLayer" class="clock-layer">
    <div class="clock-wrapper" :style="{opacity: clockOpacity, fontFamily: clockFontFamily}">
      <div class="clock" :style="{fontSize:scaledBase * 12 + 'px'}">
        <div class="hour">
          <span class="bit" :style="{width:scaledBase * 6 + 'px'}">{{ time.hour.slice(0,1) }}</span>
          <span class="bit" :style="{width:scaledBase * 6 + 'px'}">{{ time.hour.slice(1,2) }}</span>
        </div>
        <div class="dot" :class="dotActive && 'active'">:</div>
        <div class="minute">
          <span class="bit" :style="{width:scaledBase * 6 + 'px'}">{{ time.minute.slice(0,1) }}</span>
          <span class="bit" :style="{width:scaledBase * 6 + 'px'}">{{ time.minute.slice(1,2) }}</span>
        </div>
        <template v-if="showSeconds">
          <div class="dot" :class="dotActive && 'active'">:</div>
          <div class="second">
            <span class="bit" :style="{width:scaledBase * 6 + 'px'}">{{ time.second.slice(0,1) }}</span>
            <span class="bit" :style="{width:scaledBase * 6 + 'px'}">{{ time.second.slice(1,2) }}</span>
          </div>
        </template>
        <div v-if="time.period" class="period">{{ time.period }}</div>
      </div>
      <div v-if="time.dateLine || time.yearLine" class="date-wrapper">
        <div v-if="time.dateLine" class="date" :style="{fontSize:scaledBase * 4 + 'px'}">
          {{ time.dateLine }}
        </div>
        <div v-if="time.yearLine" class="year" :style="{fontSize:scaledBase * 4 + 'px'}">
          {{ time.yearLine }}
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref,reactive,computed,watch } from 'vue';
import dayjs from 'dayjs';
import { useStore } from '@/pinia';
import { CLOCK_DEFAULTS, CLOCK_FONT_FAMILIES, CLOCK_FONT_SIZE_MIN, CLOCK_FONT_SIZE_MAX } from './constants';
import { formatClock } from './formatter';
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
const clockOpacity = computed(() => {
  const raw = settings.value.clockOpacity;
  const value = typeof raw === 'number' ? raw : CLOCK_DEFAULTS.clockOpacity;
  return Math.min(100, Math.max(0, value)) / 100;
});
const clockFontFamily = computed(() => CLOCK_FONT_FAMILIES[settings.value.clockFont] || CLOCK_FONT_FAMILIES.digital);
const fontScale = computed(() => {
  const raw = settings.value.clockFontSize;
  const value = typeof raw === 'number' ? raw : CLOCK_DEFAULTS.clockFontSize;
  return Math.min(CLOCK_FONT_SIZE_MAX, Math.max(CLOCK_FONT_SIZE_MIN, value)) / 100;
});
const scaledBase = computed(() => props.base * fontScale.value);

const time = reactive({
  dateLine:'',
  yearLine:'',
  hour:'',
  minute:'',
  second:'',
  period:'',
})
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
function renderTime(){
  Object.assign(time, formatClock(dayjs(), settings.value));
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
  clearTimer();
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('focus', handleResume);
  renderTime();
  scheduleTick();
}
function destroy(){
  showLayer.value = false;
  clearTimer();
  document.removeEventListener('visibilitychange', handleVisibilityChange);
  window.removeEventListener('focus', handleResume);
}
watch(settings, () => {
  if(showLayer.value){
    renderTime();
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
  transition: opacity 0.3s ease;
  color:white;
  text-shadow: 0 0 10px rgba(0,0,0,0.3);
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
  }
  .clock{
    display: flex;
    .hour{
      flex-shrink: 0;
    }
    .minute{
      flex-shrink: 0;
    }
    .second{
      flex-shrink: 0;
    }
    .bit{
      display: inline-block;
      text-align: end;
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
</style>
