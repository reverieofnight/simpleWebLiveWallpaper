<template>
  <div class="weather-layer">
    <div class="weather-widget" :style="{opacity:lives.adcode ? 1 : 0}">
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
    <canvas id="weather-canvas" ref="weatherCanvas"></canvas>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref, computed } from 'vue';
import axios from 'axios';
import { weatherToIcon, weatherMerge, weatherMergeList } from './weatherToIcon';
import { useStore } from '@/pinia';
import dayjs from 'dayjs';
import emitter from '@/utils/mitt';
import adCodeMap from "@/assets/adCodeMap";
const store = useStore();
const cityCode = computed(() => store.weatherSet.cityCode)
const apiKey = computed(() => store.weatherSet.apiKey)
let lives = reactive({
  province:'',
  city:'',
  adcode:'',
  weather:'',
  temperature:'',
  winddirection:'',
  windpower:'',
  humidity:'',
  reporttime:'',
  temperature_float:'',
  humidity_float:'',
})
let timer = '';
let messageTimer = '';
const refreshInterval = 10 * 60 * 1000;
const message = reactive({
  value:'天气数据已更新',
  opacity:0,
})
//初始化防抖定时器
let initTimer = '';
function init(){
  if(initTimer){
    clearTimeout(initTimer);
  }
  initTimer = setTimeout(() => {
    console.log('初始化天气层');
    if(!apiKey.value){
      return;
    }
    getWeather();
    if(timer){
      clearInterval(timer);
    }
    timer = setInterval(() => {
      getWeather();
    },refreshInterval)
  }, 100);
}
function getWeather(){
  waitCityCode().then(() => {
    let city = cityCode.value;
    let key = apiKey.value;
    let data = {
      key:key,
      city:city,
      extensions:'base'
    }
    axios({
      url:'https://restapi.amap.com/v3/weather/weatherInfo',
      method:'get',
      params:data,
      timeout:8000
    }).then((res) => {
      if(res.status === 200 && res.data && res.data.status === '1' && res.data.lives && res.data.lives[0]){
        let data = res.data.lives[0];
        console.log('实时天气',data);
        setWeatherData(data);
        localStorage.setItem('lives',JSON.stringify(data));
      } else {
        console.log('天气获取失败',res.data);
        if(!getOfflineWeather()){
          showMessage('天气获取失败');
        }
      }
    })
    .catch((err) => {
      console.log('err',err);
      if(!getOfflineWeather()){
        showMessage('天气获取失败');
      }
    })
    .finally(() => {
      
    })
  })
  .catch((err) => {
    console.log(err);
    if(!getOfflineWeather()){
      showMessage('天气获取失败');
    }
  })
}
function waitCityCode(){
  return new Promise((resolve, reject) => {
    if(!cityCode.value){
      //尝试ip定位
      let data = {
        key:apiKey.value
      }
      axios({
        url:'https://restapi.amap.com/v3/ip',
        method:'get',
        params:data,
        timeout:8000
      })
      .then((res) => {
        if(res.status === 200 && res.data && res.data.status === '1' && res.data.adcode){
          console.log('ip定位结果',res.data);
          let adcode = adCodeMap[res.data.city];
          if(!adcode){
            reject('ip定位城市编码匹配失败');
            return;
          }
          store.weatherSet.cityCode = adcode;
          resolve();
        } else {
          reject('ip定位失败');
        }
      })
      .catch((err) => {
        reject('ip定位失败');
      })
    } else {
      resolve();
    }
  })
}
//获取离线数据，返回是否成功使用缓存
function getOfflineWeather(){
  try {
    let tempLives = JSON.parse(localStorage.getItem('lives'))
    if(tempLives && tempLives.reporttime){
      let now = dayjs().valueOf();
      let old = dayjs(tempLives.reporttime).valueOf();
      let dt = now - old;
      if(dt <= 1 * 60 * 60 * 1000){
        setWeatherData(tempLives);
        console.log('离线天气',tempLives);
        return true;
      } else {
        console.log('离线天气数据过时');
      }
    }
  } catch (err) {
    console.log('离线天气数据解析失败',err);
  }
  return false;
}
//设置天气并且判断是否开启特效
function setWeatherData(data){
  Object.assign(lives,data);
  showMessage();
  if(lives.weather){
    // lives.weather = '中雪';
    let weather = weatherMerge(lives.weather);
    if(weather === '雨'){
      //开启下雨效果
      startWeatherEffect('rain');
    } else if(weather === '雪'){
      //开启下雪效果
      startWeatherEffect('snow');
    } else if(weather === '雨夹雪'){
      //雨夹雪同时飘雨和雪
      startWeatherEffect('sleet');
    } else {
      stopWeatherEffect();
    }
  }
}
//显示天气提示
function showMessage(text = '天气数据已更新'){
  message.value = text;
  message.opacity = 1;
  if(messageTimer){
    clearTimeout(messageTimer);
  }
  messageTimer = setTimeout(() => {
    message.opacity = 0;
  },5000)
}
//计算是否舒适
function calcComfort(humidity){
  if(humidity >= 40 && humidity <= 70){
    return 'smile'
  } else {
    return 'cry'
  }
}
//天气特效实现（雨、雪、雨夹雪）
let weatherCanvas = '';
let ctx = '';
const rainArr = [];
const snowArr = [];
const SPEED_BASE_HEIGHT = 1080;//速度基准屏幕高度，实际速度会按当前屏幕高度等比缩放
const SNOW_FALL_SPEED = 300;//以 1080p 高度为基准的雪花下落速度(px/s)
let activeEffect = ''; // '' | 'rain' | 'snow' | 'sleet'
let rainTarget = 0;
let snowTarget = 0;
let effectRaf = 0;
let lastDrawTime = 0;
let effectTime = 0;
const fpsLimit = computed(() => store.fpsLimit);
onMounted(() => {
  weatherCanvas = document.getElementById('weather-canvas');
  resizeWeatherCanvas();
  ctx = weatherCanvas.getContext('2d');
  emitter.on('windowResize', () => {
    resizeWeatherCanvas();
  })
})
function resizeWeatherCanvas(){
  if(!weatherCanvas){
    return;
  }
  weatherCanvas.width = window.innerWidth;
  weatherCanvas.height = window.innerHeight;
}
function startWeatherEffect(type){
  if(activeEffect === type){
    updateEffectTargets(type);
    syncParticles();
    return;
  }
  stopWeatherEffect();
  activeEffect = type;
  updateEffectTargets(type);
  syncParticles();
  if(!ctx){
    return;
  }
  lastDrawTime = 0;
  effectRaf = requestAnimationFrame(drawWeatherEffect);
}
function stopWeatherEffect(){
  activeEffect = '';
  if(effectRaf){
    cancelAnimationFrame(effectRaf);
    effectRaf = 0;
  }
  rainArr.length = 0;
  snowArr.length = 0;
  rainTarget = 0;
  snowTarget = 0;
  lastDrawTime = 0;
  effectTime = 0;
  if(ctx && weatherCanvas){
    ctx.clearRect(0,0,weatherCanvas.width,weatherCanvas.height);
  }
}
function updateEffectTargets(type){
  rainTarget = 0;
  snowTarget = 0;
  if(type === 'rain'){
    rainTarget = getRainCount();
  } else if(type === 'snow'){
    snowTarget = getSnowCount();
  } else if(type === 'sleet'){
    rainTarget = 120;
    snowTarget = 70;
  }
}
//根据雨势等级计算雨滴数量
function getRainCount(){
  let level = weatherMergeList['雨'].indexOf(lives.weather);
  if(level === -1){
    level = 2;
  }
  return Math.min(560, 60 + level * 28);
}
//根据雪势等级计算雪花数量
function getSnowCount(){
  const snowCounts = [30, 45, 60, 90, 130, 180, 75, 110, 155, 30];
  let level = weatherMergeList['雪'].indexOf(lives.weather);
  if(level === -1){
    level = 2;
  }
  return snowCounts[level];
}
function syncParticles(){
  const needRain = activeEffect === 'rain' || activeEffect === 'sleet';
  const needSnow = activeEffect === 'snow' || activeEffect === 'sleet';
  if(needRain){
    while(rainArr.length < rainTarget){
      rainArr.push(createRain(Math.random() * window.innerHeight));
    }
    if(rainArr.length > rainTarget){
      rainArr.length = rainTarget;
    }
  } else {
    rainArr.length = 0;
  }
  if(needSnow){
    while(snowArr.length < snowTarget){
      snowArr.push(createSnow(Math.random() * window.innerHeight));
    }
    if(snowArr.length > snowTarget){
      snowArr.length = snowTarget;
    }
  } else {
    snowArr.length = 0;
  }
}
function createRain(y){
  const depth = Math.random();
  const width = window.innerWidth;
  return {
    x: Math.random() * (width + 120) - 120,
    y,
    length: 8 + depth * 14,
    slant: 0.18 + Math.random() * 0.1,
    speed: 850 + depth * 650,
    lineWidth: 1 + depth * 0.9,
    opacity: 0.2 + depth * 0.35,
  };
}
function createSnow(y){
  const radius = Math.random() * 2.5 + 1;
  const depth = (radius - 1) / 2.5;
  return {
    x: Math.random() * window.innerWidth,
    y,
    radius,
    speed: SNOW_FALL_SPEED,
    drift: (Math.random() - 0.5) * 24,
    swayAmp: 8 + Math.random() * 16,
    swayFreq: 0.6 + Math.random() * 1.4,
    phase: Math.random() * Math.PI * 2,
    opacity: 0.45 + depth * 0.5,
  };
}
function drawWeatherEffect(now){
  if(!activeEffect || !ctx){
    return;
  }
  if(!lastDrawTime){
    lastDrawTime = now;
  }
  const minFrameTime = fpsLimit.value > 0 ? 1000 / fpsLimit.value : 0;
  const elapsed = now - lastDrawTime;
  if(minFrameTime && elapsed < minFrameTime){
    effectRaf = requestAnimationFrame(drawWeatherEffect);
    return;
  }
  lastDrawTime = now;
  const dt = Math.min(elapsed / 1000, 0.1);
  const width = weatherCanvas.width;
  const height = weatherCanvas.height;
  const speedScale = height / SPEED_BASE_HEIGHT;
  effectTime += dt;
  ctx.clearRect(0,0,width,height);
  //绘制雨滴下落
  ctx.lineCap = 'round';
  for(const e of rainArr){
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(255,255,255,' + e.opacity + ')';
    ctx.lineWidth = e.lineWidth;
    ctx.moveTo(e.x, e.y);
    ctx.lineTo(e.x + e.length * e.slant, e.y + e.length);
    ctx.stroke();
    e.x += e.speed * e.slant * speedScale * dt;
    e.y += e.speed * speedScale * dt;
    if(e.y > height + e.length){
      e.y = -e.length - Math.random() * 30;
      e.x = Math.random() * (width + 120) - 120;
    }
  }
  //绘制雪花飘落
  for(const e of snowArr){
    const drawX = e.x + Math.sin(e.phase + effectTime * e.swayFreq) * e.swayAmp;
    ctx.beginPath();
    ctx.arc(drawX,e.y,e.radius,0,Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,' + e.opacity + ')';
    ctx.fill();
    e.y += e.speed * speedScale * dt;
    e.x += e.drift * speedScale * dt;
    if(e.x < -e.swayAmp - e.radius){
      e.x = width + e.swayAmp + e.radius;
    } else if(e.x > width + e.swayAmp + e.radius){
      e.x = -e.swayAmp - e.radius;
    }
    if(e.y - e.radius > height){
      e.y = -e.radius - Math.random() * 40;
      e.x = Math.random() * width;
    }
  }
  effectRaf = requestAnimationFrame(drawWeatherEffect);
}

// 阴天效果

function destroy(){
  //清除定时器
  if(initTimer){
    clearTimeout(initTimer);
    initTimer = '';
  }
  if(timer){
    clearInterval(timer);
    timer = '';
  }
  if(messageTimer){
    clearTimeout(messageTimer);
    messageTimer = '';
  }
  message.opacity = 0;
  //结束天气特效
  stopWeatherEffect();
  //隐藏天气层
  if(lives.adcode){
    lives.adcode = '';
    setTimeout(() => {
      //清除数据
      for(let key in lives){
        lives[key] = '';
      }
    }, 1000);
  }
  
}
defineExpose({
  init,
  destroy,
  getWeather
})
</script>

<style lang="less" scoped>
.weather-layer{
  
  .weather-widget{
    position: absolute;
    right:5%;
    top:10%;
    color:white;
    text-shadow: 0 0 5px rgba(0,0,0,0.7);
    font-size: 20px;
    border-radius: 10px;
    width:180px;
    height:140px;
    font-family: 'Microsoft YaHei','SimHei';
    transition: opacity 1s ease;
    .top{
      display: flex;
      height:90px;
      .weather{
        width:40%;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
      }
      .right{
        width:60%;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        .temperature{
          font-size: 40px;
        }
        .humidity{
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-evenly;
        }
      }
    }
    .city{
      text-align: center;
      font-size: 30px;
    }
    .message{
      text-align: center;
      transition: opacity 0.5s linear;
    }
    svg{
      filter: drop-shadow(0 0 3px rgba(0,0,0,0.4));
    }
  }
  #weather-canvas{
    position: absolute;
    top: 0;
    left: 0;
    pointer-events: none;
  }
  
}


</style>