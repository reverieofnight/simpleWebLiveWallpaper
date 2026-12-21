<template>
  <div class="view-container">
    <clockModule ref="clockModuleRef" :base="clockBaseWidth" :style="{transform:'translate3d(-50%,-'+ clockBaseWidth * 6 + 'px,0)'}" />
    <backgroundModule ref="backgroundModuleRef" />
    <div id="bar-glass" class="bar-glass-layer"></div>
    <div id="circle-glass" class="circle-glass-layer"></div>
    <audioVisualizerModule ref="audioVisualizerModuleRef" />
    <weatherModule ref="weatherModuleRef" />
    <div class="control-panel" >
      <button v-if="backgroundType === 'slide'" class="button" :disabled="onlineLoading" @click="handleClickNext">{{ onlineLoading ? '获取中' : '下一张' }}</button>
      <button v-if="showWeather" class="button" @click="handleUpdateWeather">更新天气</button>
      <span v-if="onlineError" class="online-error">{{ onlineError }}</span>
    </div>
  </div>
</template>

<script setup>
import backgroundModule from '@/modules/background/index.vue'
import clockModule from '@/modules/clock/index.vue';
import weatherModule from '@/modules/weather/index.vue';
import audioVisualizerModule from '@/modules/audioVisualizer/index.vue';
import { onMounted,ref,computed } from 'vue';
import { useStore } from "@/pinia";
import emitter from '@/utils/mitt';

const backgroundModuleRef = ref();
const clockModuleRef = ref();
const weatherModuleRef = ref();
const audioVisualizerModuleRef = ref();
const store = useStore();
const backgroundType = computed(() => store.bgSet.backgroundType);
const showWeather = computed(() => store.weatherSet.showWeather);
const onlineLoading = computed(() => store.bgSet.onlineLoading);
const onlineError = computed(() => store.bgSet.onlineError);
let clockBaseWidth = ref(0);
onMounted(() => {
  console.log('store',store);
  console.log('环境',process.env.NODE_ENV );
  clockBaseWidth.value = window.innerWidth * 0.01;
  if(process.env.NODE_ENV === 'production'){
     //监听用户属性改变
     //持续时间改变防抖
     let picDurationTimer = '';
     //城市编码输入防抖
     let cityCodeTimer = '';
     //apiKey输入防抖
     let apiKeyTimer = '';
    window.wallpaperPropertyListener = {
      applyUserProperties: function (properties) {
        console.log('用户属性改变', properties);
        //显示背景
        if(properties.showBackground){
          let showBackground = properties.showBackground.value;
          store.bgSet.showBackground = showBackground;
          if(showBackground === true){
            backgroundModuleRef.value.init();
          } else if(showBackground === false){
            backgroundModuleRef.value.destroy();
          }
        }
        //背景类型，壁纸来源，在线壁纸分类，文件目录
        Object.keys(properties).forEach((key) => {
          if(['backgroundType','wallpaperSource','onlineCategory','onlineResolution','onlineKeyword','fileDirectory'].includes(key)){
            store.bgSet[key] = properties[key].value;
          }
        })
        //文件路径
        if(properties.filePath){
          store.bgSet.filePath = 'file:///' + properties.filePath.value;
        }
        //视频文件路径
        if(properties.videoFilePath){
          store.bgSet.videoFilePath = 'file:///' + properties.videoFilePath.value;
        }
        //视频音量
        if(properties.videoVolume){
          store.bgSet.videoVolume = properties.videoVolume.value;
        }
        //持续时间
        if(properties.picDuration){
          if(!store.bgSet.duration){
            store.bgSet.duration = properties.picDuration.value * 1000 * 60;
          } else {
            if(picDurationTimer){
              clearTimeout(picDurationTimer);
            }
            picDurationTimer = setTimeout(() => {
              store.bgSet.duration = properties.picDuration.value * 1000 * 60;
            }, 1000);
          }
          
        }
        //切换动画效果
        if(properties.switchAnimation){
          store.bgSet.switchAnimation = properties.switchAnimation.value;
        }
        //显示时钟
        if(properties.showClock){
          let showClock = properties.showClock.value;
          store.clockSet.showClock = showClock;
          if(showClock === true){
            clockModuleRef.value.init();
          } else {
            clockModuleRef.value.destroy();
          }
        }
        //显示天气
        if(properties.showWeather){
          let showWeather = properties.showWeather.value;
          store.weatherSet.showWeather = showWeather;
          if(showWeather === true){
            weatherModuleRef.value.init();
          } else {
            weatherModuleRef.value.destroy();
          }
        }
        //城市编码
        if(properties.cityCode){
          let cityCode = properties.cityCode.value;
          if( cityCode.length === 6){
            if(!store.weatherSet.cityCode){
              store.weatherSet.cityCode = cityCode;
              weatherModuleRef.value.init();
            } else {
              if(cityCodeTimer){
                clearTimeout(cityCodeTimer);
              }
              cityCodeTimer = setTimeout(() => {
                store.weatherSet.cityCode = cityCode;
                weatherModuleRef.value.init();
              }, 1000);
            }
          }
          
        }
        //定位apiKey
        if(properties.apiKey){
          let apiKey = properties.apiKey.value;
          if(!store.weatherSet.apiKey){
            store.weatherSet.apiKey = apiKey;
            weatherModuleRef.value.init();
          } else {
            if(apiKeyTimer){
              clearTimeout(apiKeyTimer);
            }
            apiKeyTimer = setTimeout(() => {
              store.weatherSet.apiKey = apiKey;
              weatherModuleRef.value.init();
            }, 1000);
          }
        }
        //音频可视化
        if(properties.audioVisualizer){
          let audioVisualizer = properties.audioVisualizer.value;
          store.visSet.audioVisualizer = audioVisualizer;
          if(audioVisualizer === true){
            audioVisualizerModuleRef.value.init();
          } else {
            audioVisualizerModuleRef.value.destroy();
          }
        }
        //条形可视化
        if(properties.enableBar){
          let enableBar = properties.enableBar.value;
          store.visSet.enableBar = enableBar;
          if(enableBar === true){
            store.visSet.enableWave = false;
          }
        }
        //音浪冲浪可视化（与条形互斥）
        if(properties.enableWave){
          let enableWave = properties.enableWave.value;
          store.visSet.enableWave = enableWave;
          if(enableWave === true){
            store.visSet.enableBar = false;
          }
        }
        //圆形可视化
        if(properties.enableCircle){
          let enableCircle = properties.enableCircle.value;
          store.visSet.enableCircle = enableCircle;
        }
        //条形频谱填充效果
        if(properties.barFillEffect){
          store.visSet.barFillEffect = properties.barFillEffect.value;
        }
        //圆形频谱填充效果
        if(properties.circleFillEffect){
          store.visSet.circleFillEffect = properties.circleFillEffect.value;
        }
        //条形频谱半透明透明度
        if(properties.barSemiOpacity){
          store.visSet.barSemiOpacity = properties.barSemiOpacity.value;
        }
        //圆形频谱半透明透明度
        if(properties.circleSemiOpacity){
          store.visSet.circleSemiOpacity = properties.circleSemiOpacity.value;
        }
        //条形频谱阴影
        if(properties.barShadow){
          store.visSet.barShadow = properties.barShadow.value;
        }
        //圆形频谱阴影
        if(properties.circleShadow){
          store.visSet.circleShadow = properties.circleShadow.value;
        }
        //显示FPS
        if(properties.showFPS){
          let showFPS = properties.showFPS.value;
          store.visSet.showFPS = showFPS;
        }
      },
      applyGeneralProperties:function(properties){
        if(properties.fps){
          store.fpsLimit = properties.fps;
          console.log('帧数限制',store.fpsLimit);
        }
      }
    }
  } else if( process.env.NODE_ENV === 'development'){
    //显示背景层
    store.bgSet.showBackground = true;
    //背景类型为幻灯片
    store.bgSet.backgroundType = 'slide';
    //持续时间
    store.bgSet.duration = 1 * 1000 * 60;
    //切换效果
    store.bgSet.switchAnimation = 'random';
    //壁纸来源（在线壁纸）
    store.bgSet.wallpaperSource = 'online';
    //在线壁纸分类
    store.bgSet.onlineCategory = 'random';
    //在线壁纸尺寸
    store.bgSet.onlineResolution = '2560x1440';
    //在线壁纸搜索关键词
    store.bgSet.onlineKeyword = '';
    //文件目录
    store.bgSet.fileDirectory = 'fileDirectory';
    // 视频音量
    store.bgSet.videoVolume = 0.5;
    backgroundModuleRef.value.init();
    //显示时钟
    store.clockSet.showClock = true;
    clockModuleRef.value.init();
    //显示天气
    store.weatherSet.showWeather = true;
    //城市编码和 apiKey 通过本地环境变量配置，避免写入源码
    store.weatherSet.cityCode = import.meta.env.VITE_AMAP_CITY_CODE || '';
    store.weatherSet.apiKey = import.meta.env.VITE_AMAP_API_KEY || '';
    weatherModuleRef.value.init();
    //音频可视化
    store.visSet.audioVisualizer = true;
    store.visSet.enableBar = true;
    store.visSet.enableWave = false;
    store.visSet.enableCircle = true;
    store.visSet.barFillEffect = 'semiTransparent';
    store.visSet.barSemiOpacity = 40;
    store.visSet.barShadow = true;
    store.visSet.circleFillEffect = 'frosted';
    store.visSet.circleSemiOpacity = 20;
    store.visSet.circleShadow = true;
    store.visSet.showFPS = true;
    audioVisualizerModuleRef.value.init();
    //设置fps
    store.fpsLimit = 160;
    console.log('帧数限制',store.fpsLimit);
  }
  window.onresize = () => {
    emitter.emit('windowResize');
    clockBaseWidth.value = window.innerWidth * 0.01;
  }
})

function handleClickNext(){
  backgroundModuleRef.value.handleClickNext();
}
//更新天气
function handleUpdateWeather(){
  weatherModuleRef.value.getWeather();
}

</script>

<style lang="less">
@font-face {
  font-family: "digital";
  src: url("@/assets/fonts/digital.ttf");
}

.view-container{
  width: 100vw;
  height:100vh;
  background-color: black;
  .background-layer,
  .weather-layer,
  .audio-visualizer-layer
  {
    width: 100%;
    height:100%;
    overflow: hidden;
    position: absolute;
    z-index: 0;
    transform: translate3d(0,0,0);
  }
  .circle-glass-layer,
  .bar-glass-layer{
    position: absolute;
    z-index: 0;
    display: none;
    pointer-events: none;
    overflow: hidden;
    background-image:
      radial-gradient(circle at 30% 25%, rgba(255,255,255,0.18), transparent 55%),
      linear-gradient(180deg, rgba(255,255,255,0.2) 0%, rgba(255,255,255,0.08) 45%, rgba(255,255,255,0.11) 100%);
    backdrop-filter: blur(6px) saturate(150%) brightness(1.05);
    -webkit-backdrop-filter: blur(6px) saturate(150%) brightness(1.05);
  }
  .bar-glass-layer{
    left: 0;
    top: 0;
    width: 100%;
    height: 100%;
  }
  .clock-layer{
    z-index: 1;
    position: absolute;
    transform: translate3d(0,0,0);
    left:50%;
    top:50%;
  }
  .control-panel{
    padding:20px;
    position: absolute;
    right:0%;
    top:20%;
    z-index: 999;
    .button{
      padding:10px 20px;
      margin:10px;
      font-size:20px;
      font-weight: bold;
      cursor: pointer;
      color:white;
      text-shadow: 0 0 3px rgba(0,0,0,0.7);
      background-color: rgba(255,255,255,0.3);
      border:1px solid white;
      border-radius: 10px;
      box-shadow: 0 0 20px rgba(0,0,0,0.4);
      opacity: 0;
      transition: opacity 0.3s ease-in-out;
      &:hover{
        opacity: 1;
      }
      &:disabled{
        cursor: not-allowed;
        opacity: 0.6;
        pointer-events: none;
      }
    }
    .online-error{
      display:block;
      margin:10px;
      font-size:16px;
      color:#ff6b6b;
      text-shadow: 0 0 3px rgba(0,0,0,0.7);
    }
    
  }
}
*{
  margin:0;
  padding:0;
}
</style>
