import axios from 'axios';
import dayjs from 'dayjs';
import adCodeMap from '@/assets/adCodeMap';
import {
  AMAP_WEATHER_URL,
  AMAP_IP_URL,
  WEATHER_REQUEST_TIMEOUT,
  WEATHER_CACHE_KEY,
  WEATHER_CACHE_TTL,
} from './constants';

// 天气数据服务：高德天气 / IP 定位 / 离线缓存，不依赖 Vue
export function createWeatherService({ getApiKey, getCityCode, setCityCode, onData, onError }) {
  // 请求序号，用于丢弃过期响应，避免连续修改城市/Key 时旧请求覆盖新数据
  let requestSeq = 0;

  function isValidWeatherResponse(res) {
    return res.status === 200 && res.data && res.data.status === '1' && res.data.lives && res.data.lives[0];
  }

  async function locateCityCode(key) {
    const res = await axios({
      url: AMAP_IP_URL,
      method: 'get',
      params: { key },
      timeout: WEATHER_REQUEST_TIMEOUT,
    });
    if (res.status === 200 && res.data && res.data.status === '1' && res.data.adcode) {
      const adcode = adCodeMap[res.data.city];
      if (!adcode) {
        throw new Error('ip定位城市编码匹配失败');
      }
      return adcode;
    }
    throw new Error('ip定位失败');
  }

  function writeOfflineWeather(data) {
    try {
      localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(data));
    } catch (err) {
      // 本地缓存写入失败不影响实时天气展示
    }
  }

  function readOfflineWeather(city) {
    try {
      const cached = JSON.parse(localStorage.getItem(WEATHER_CACHE_KEY));
      if (cached && cached.reporttime) {
        if (city && cached.adcode !== city) {
          return null;
        }
        const now = dayjs().valueOf();
        const old = dayjs(cached.reporttime).valueOf();
        if (now - old <= WEATHER_CACHE_TTL) {
          return cached;
        }
      }
    } catch (err) {
      // 缓存损坏时忽略，退回重新请求
    }
    return null;
  }

  function fallbackToOffline(city) {
    const cached = readOfflineWeather(city);
    if (cached) {
      onData(cached, 'cache');
    } else {
      onError();
    }
  }

  async function fetchWeather() {
    const key = getApiKey();
    if (!key) {
      return;
    }
    const seq = ++requestSeq;
    let city = getCityCode();
    try {
      if (!city) {
        city = await locateCityCode(key);
        if (seq !== requestSeq) {
          return;
        }
        setCityCode(city);
      }
      const res = await axios({
        url: AMAP_WEATHER_URL,
        method: 'get',
        params: {
          key,
          city,
          extensions: 'base',
        },
        timeout: WEATHER_REQUEST_TIMEOUT,
      });
      if (seq !== requestSeq) {
        return;
      }
      if (isValidWeatherResponse(res)) {
        const data = res.data.lives[0];
        writeOfflineWeather(data);
        onData(data, 'network');
      } else {
        fallbackToOffline(city);
      }
    } catch (err) {
      if (seq !== requestSeq) {
        return;
      }
      fallbackToOffline(city);
    }
  }

  // 使进行中的请求失效，避免天气层关闭或卸载后旧响应仍回调
  function cancelPending() {
    requestSeq++;
  }

  return {
    fetchWeather,
    cancelPending,
  };
}
