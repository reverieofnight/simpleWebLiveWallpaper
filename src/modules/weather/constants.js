// 天气模块常量集中定义
export const WEATHER_REFRESH_INTERVAL = 10 * 60 * 1000;
export const WEATHER_REQUEST_TIMEOUT = 8000;
export const WEATHER_INIT_DEBOUNCE = 100;
export const WEATHER_MESSAGE_DURATION = 5000;
export const WEATHER_CLEAR_DELAY = 1000;
export const WEATHER_CACHE_KEY = 'simpleWebLiveWallpaper.weatherLives';
export const WEATHER_CACHE_TTL = 60 * 60 * 1000;

export const WEATHER_CARD_SIZE_MIN = 50;
export const WEATHER_CARD_SIZE_MAX = 200;
export const WEATHER_CARD_SIZE_DEFAULT = 100;

// 无需特殊处理的天气属性，直接映射到 store.weatherSet 同名字段
export const WEATHER_PROPERTY_KEYS = [
  'weatherCardSize',
  'weatherHideCard',
  'weatherEffect',
  'weatherEffectType',
  'weatherShowFPS',
];
export const WEATHER_EFFECT_TYPE_AUTO = 'auto';
export const WEATHER_EFFECT_TYPES = ['rain', 'snow', 'sleet'];

export const AMAP_WEATHER_URL = 'https://restapi.amap.com/v3/weather/weatherInfo';
export const AMAP_IP_URL = 'https://restapi.amap.com/v3/ip';

export const WEATHER_DEFAULTS = {
  province: '',
  city: '',
  adcode: '',
  weather: '',
  temperature: '',
  winddirection: '',
  windpower: '',
  humidity: '',
  reporttime: '',
  temperature_float: '',
  humidity_float: '',
};

export const WEATHER_MESSAGE_UPDATED = '天气数据已更新';
export const WEATHER_MESSAGE_CACHE = '已使用离线天气数据';
export const WEATHER_MESSAGE_FAILED = '天气获取失败';

// 雨雪粒子特效参数
export const SPEED_BASE_HEIGHT = 1080; // 速度基准屏幕高度，实际速度按当前屏幕高度等比缩放
export const SNOW_FALL_SPEED = 300; // 以 1080p 高度为基准的雪花下落速度(px/s)
export const RAIN_COUNT_MAX = 560;
export const RAIN_COUNT_BASE = 60;
export const RAIN_COUNT_PER_LEVEL = 28;
export const DEFAULT_PRECIP_LEVEL = 2;
export const SNOW_COUNTS = [30, 45, 60, 90, 130, 180, 75, 110, 155, 30];
export const SLEET_RAIN_COUNT = 120;
export const SLEET_SNOW_COUNT = 70;
