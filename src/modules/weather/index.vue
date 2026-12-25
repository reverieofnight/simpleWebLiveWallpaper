<template>
  <div class="weather-layer" :style="{'--weather-scale': weatherCardScale}">
    <div class="weather-widget" v-show="!hideWeatherCard" :style="{opacity:lives.adcode ? 1 : 0}">
      <div class="top">
        <div class="weather">
          <svg-icon :name="lives.weather ? weatherToIcon(lives.weather):''" width="50" height="50"></svg-icon>
          <span>{{ lives.weather }}</span>
        </div>
        <div class="right">
          <div class="temperature">{{ lives.temperature }}℃</div>
          <div class="humidity">
            <svg-icon :name="calcComfort(lives.humidity)" width="30" height="30"></svg-icon>
            <span>{{ lives.humidity }}%</span>
           </div>
        </div>
      </div>
      <div class="city">{{ lives.city }}</div>
      <div class="message" :style="{opacity:message.opacity}">{{ message.value }}</div>
    </div>
    <div class="weather-fps" v-show="showWeatherFPS && effectFps > 0">FPS:{{ effectFps }}</div>
    <canvas id="weather-canvas" ref="weatherCanvas"></canvas>
  </div>
</template>

<script setup>
import { onMounted, onUnmounted, reactive, ref, computed, watch } from 'vue';
import { weatherToIcon, weatherMerge } from './weatherToIcon';
import { useStore } from '@/pinia';
import emitter from '@/utils/mitt';
import {
  WEATHER_DEFAULTS,
  WEATHER_REFRESH_INTERVAL,
  WEATHER_INIT_DEBOUNCE,
  WEATHER_MESSAGE_DURATION,
  WEATHER_CLEAR_DELAY,
  WEATHER_CARD_SIZE_MIN,
  WEATHER_CARD_SIZE_MAX,
  WEATHER_CARD_SIZE_DEFAULT,
  WEATHER_MESSAGE_UPDATED,
  WEATHER_MESSAGE_CACHE,
  WEATHER_MESSAGE_FAILED,
  WEATHER_EFFECT_TYPES,
} from './constants';
import { createWeatherService } from './weatherService';
import { createWeatherEffect } from './effect';

const store = useStore();
const cityCode = computed(() => store.weatherSet.cityCode);
const apiKey = computed(() => store.weatherSet.apiKey);
//天气卡片大小缩放（50% ~ 200%，默认 100%）
const weatherCardScale = computed(() => {
  const raw = store.weatherSet.weatherCardSize;
  const value = typeof raw === 'number' ? raw : WEATHER_CARD_SIZE_DEFAULT;
  return Math.min(WEATHER_CARD_SIZE_MAX, Math.max(WEATHER_CARD_SIZE_MIN, value)) / 100;
});
//是否隐藏天气卡片
const hideWeatherCard = computed(() => store.weatherSet.weatherHideCard === true);
const showWeatherFPS = computed(() => store.weatherSet.weatherShowFPS === true);
const effectFps = ref(0);

const lives = reactive({ ...WEATHER_DEFAULTS });
const message = reactive({
  value: WEATHER_MESSAGE_UPDATED,
  opacity: 0,
});
const weatherCanvas = ref(null);

let timer = 0;
let messageTimer = 0;
let initTimer = 0;
let clearDataTimer = 0;

const weatherEffect = createWeatherEffect({
  getCanvas: () => weatherCanvas.value,
  getFpsLimit: () => store.fpsLimit,
  onFps: (fps) => {
    effectFps.value = fps;
  },
});

const weatherService = createWeatherService({
  getApiKey: () => apiKey.value,
  getCityCode: () => cityCode.value,
  setCityCode: (code) => {
    store.weatherSet.cityCode = code;
  },
  onData: (data, source) => setWeatherData(data, source),
  onError: () => showMessage(WEATHER_MESSAGE_FAILED),
});

function clearTimers() {
  if (initTimer) {
    clearTimeout(initTimer);
    initTimer = 0;
  }
  if (timer) {
    clearInterval(timer);
    timer = 0;
  }
  if (messageTimer) {
    clearTimeout(messageTimer);
    messageTimer = 0;
  }
  if (clearDataTimer) {
    clearTimeout(clearDataTimer);
    clearDataTimer = 0;
  }
}

function init() {
  if (initTimer) {
    clearTimeout(initTimer);
    initTimer = 0;
  }
  // 取消上次关闭后尚未执行的数据清空，避免误清新数据
  if (clearDataTimer) {
    clearTimeout(clearDataTimer);
    clearDataTimer = 0;
  }
  initTimer = setTimeout(() => {
    initTimer = 0;
    console.log('初始化天气层');
    if (!apiKey.value) {
      if (timer) {
        clearInterval(timer);
        timer = 0;
      }
      return;
    }
    getWeather();
    if (timer) {
      clearInterval(timer);
    }
    timer = setInterval(() => {
      getWeather();
    }, WEATHER_REFRESH_INTERVAL);
  }, WEATHER_INIT_DEBOUNCE);
}

function getWeather() {
  weatherService.fetchWeather();
}

//根据特效选项与当前天气解析特效类型
function resolveEffectType() {
  const option = store.weatherSet.weatherEffectType;
  if (WEATHER_EFFECT_TYPES.includes(option)) {
    return option;
  }
  if (!lives.weather) {
    return '';
  }
  const weather = weatherMerge(lives.weather);
  if (weather === '雨') {
    return 'rain';
  }
  if (weather === '雪') {
    return 'snow';
  }
  if (weather === '雨夹雪') {
    return 'sleet';
  }
  return '';
}

//按开关与选项启动或停止天气特效
function applyWeatherEffect() {
  if (!store.weatherSet.showWeather || store.weatherSet.weatherEffect === false) {
    weatherEffect.stop();
    return;
  }
  const type = resolveEffectType();
  if (!type) {
    weatherEffect.stop();
    return;
  }
  weatherEffect.start(type, lives.weather);
}

//设置天气并且判断是否开启特效
function setWeatherData(data, source = 'network') {
  Object.assign(lives, WEATHER_DEFAULTS, data);
  showMessage(source === 'cache' ? WEATHER_MESSAGE_CACHE : WEATHER_MESSAGE_UPDATED);
  applyWeatherEffect();
}

watch(
  () => [store.weatherSet.weatherEffect, store.weatherSet.weatherEffectType],
  () => applyWeatherEffect()
);

//显示天气提示
function showMessage(text = WEATHER_MESSAGE_UPDATED) {
  message.value = text;
  message.opacity = 1;
  if (messageTimer) {
    clearTimeout(messageTimer);
  }
  messageTimer = setTimeout(() => {
    messageTimer = 0;
    message.opacity = 0;
  }, WEATHER_MESSAGE_DURATION);
}

//计算是否舒适
function calcComfort(humidity) {
  if (humidity >= 40 && humidity <= 70) {
    return 'smile';
  }
  return 'cry';
}

function handleWindowResize() {
  weatherEffect.resize();
}

onMounted(() => {
  weatherEffect.resize();
  emitter.on('windowResize', handleWindowResize);
});

onUnmounted(() => {
  clearTimers();
  weatherService.cancelPending();
  emitter.off('windowResize', handleWindowResize);
  weatherEffect.destroy();
});

function destroy() {
  clearTimers();
  weatherService.cancelPending();
  message.opacity = 0;
  //结束天气特效
  weatherEffect.stop();
  //隐藏天气层
  if (lives.adcode) {
    lives.adcode = '';
    clearDataTimer = setTimeout(() => {
      clearDataTimer = 0;
      Object.assign(lives, WEATHER_DEFAULTS);
    }, WEATHER_CLEAR_DELAY);
  }
}

defineExpose({
  init,
  destroy,
  getWeather,
});
</script>

<style lang="less" scoped>
.weather-layer{
  // 以 1920px 宽为基准的缩放单位，1920px 宽时为 18px 基础字号（旧基准 20px 缩小 10%），带上下限避免极端屏幕下过小或过大
  --weather-u: clamp(10.8px, 0.9375vw, 36px);

  .weather-widget{
    position: absolute;
    right:5%;
    top:10%;
    color:white;
    text-shadow: 0 0 5px rgba(0,0,0,0.7);
    font-size: var(--weather-u);
    border-radius: calc(var(--weather-u) * 0.5);
    width: calc(var(--weather-u) * 9);
    height: calc(var(--weather-u) * 7);
    font-family: 'Microsoft YaHei','SimHei';
    transition: opacity 1s ease;
    // 以卡片中心为原点缩放，避免缩放时中心位置漂移
    transform: scale(var(--weather-scale, 1));
    transform-origin: center center;
    .top{
      display: flex;
      height: calc(var(--weather-u) * 4.5);
      .weather{
        width:40%;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        svg{
          width: calc(var(--weather-u) * 2.5);
          height: calc(var(--weather-u) * 2.5);
        }
      }
      .right{
        width:60%;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        .temperature{
          font-size: calc(var(--weather-u) * 2);
        }
        .humidity{
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-evenly;
          svg{
            width: calc(var(--weather-u) * 1.5);
            height: calc(var(--weather-u) * 1.5);
          }
        }
      }
    }
    .city{
      text-align: center;
      font-size: calc(var(--weather-u) * 1.5);
    }
    .message{
      text-align: center;
      transition: opacity 0.5s linear;
    }
    svg{
      filter: drop-shadow(0 0 3px rgba(0,0,0,0.4));
    }
  }
  .weather-fps{
    position: absolute;
    z-index: 2;
    left: 100px;
    top: 112px;
    font: 20px Arial;
    color: rgba(255,255,255,0.75);
    text-shadow: 0 0 3px rgba(0,0,0,0.5);
    pointer-events: none;
    white-space: nowrap;
  }
  #weather-canvas{
    position: absolute;
    top: 0;
    left: 0;
    pointer-events: none;
  }
  
}


</style>
