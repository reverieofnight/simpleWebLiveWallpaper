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
      <div class="date-wrapper">
        <div class="date" :style="{fontSize:scaledBase * 4 + 'px'}">
          <span>{{ time.month }}</span>
          <span>{{ time.day }}</span>
          <span>{{ time.weekday }}</span>
        </div>
        <div class="year" :style="{fontSize:scaledBase * 4 + 'px'}">
          {{ time.year }}
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref,reactive,computed } from 'vue';
import dayjs from 'dayjs';
import translate from '@/translate/clock';
import { useStore } from '@/pinia';
const props = defineProps({
  // 时钟基础宽度
  base: {
    type: Number,
    default: 0
  }
})
const store = useStore();
const hourFormat = computed(() => store.clockSet.clockHourFormat || '24');
const showSeconds = computed(() => store.clockSet.clockShowSeconds !== false);
const dateFormat = computed(() => store.clockSet.clockDateFormat || 'en');
const clockOpacity = computed(() => {
  const value = store.clockSet.clockOpacity;
  if(typeof value !== 'number') return 1;
  return Math.min(100, Math.max(0, value)) / 100;
});
const CLOCK_FONT_FAMILIES = {
  digital: "'digital'",
  sans: "'Microsoft YaHei', 'Segoe UI', sans-serif",
  serif: "'SimSun', 'Georgia', serif",
  mono: "'Consolas', 'Courier New', monospace",
};
const clockFontFamily = computed(() => CLOCK_FONT_FAMILIES[store.clockSet.clockFont] || CLOCK_FONT_FAMILIES.digital);
const fontScale = computed(() => {
  const value = store.clockSet.clockFontSize;
  if(typeof value !== 'number') return 1;
  return Math.min(200, Math.max(50, value)) / 100;
});
const scaledBase = computed(() => props.base * fontScale.value);

const time = reactive({
  year:'',
  month:'',
  day:'',
  weekday:'',
  hour:'',
  minute:'',
  second:'',
  period:'',
})
//时钟更新定时器
let timer = '';
//是否显示时钟层
const showLayer = ref(false);
//点激活
const dotActive = ref(false);
function renderTime(){
  const now = dayjs();
  const month = now.format('MM');
  const day = now.format('DD');
  if(dateFormat.value === 'zh'){
    time.year = now.format('YYYY') + '年';
    time.month = (now.month() + 1) + '月';
    time.day = now.date() + '日';
    time.weekday = '\u00A0' + translate.weekday.zh[now.day()];
  } else {
    time.year = now.format('YYYY');
    time.month = translate.month.en[month] + ',';
    time.day = day + ',';
    time.weekday = translate.weekday.en[now.day()];
  }
  const hour24 = now.hour();
  if(hourFormat.value === '12'){
    const hour12 = hour24 % 12 || 12;
    time.hour = hour12 < 10 ? ' ' + hour12 : String(hour12);
    time.period = hour24 < 12 ? 'AM' : 'PM';
  } else {
    time.hour = now.format('HH');
    time.period = '';
  }
  time.minute = now.format('mm');
  const second = now.format('ss');
  if(time.second !== second){
    dotActive.value = !dotActive.value;
  }
  time.second = second;
}
function init(){
  console.log('初始化时钟层');
  showLayer.value = true;
  if(timer){
    clearInterval(timer);
  }
  renderTime();
  timer = setInterval(renderTime,100);
}
function destroy(){
  showLayer.value = false;
  console.log('销毁时钟层');
  if(timer){
    clearInterval(timer);
  }
}

defineExpose({
  init,
  destroy,
  showLayer
})
</script>

<style lang="less" scoped>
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