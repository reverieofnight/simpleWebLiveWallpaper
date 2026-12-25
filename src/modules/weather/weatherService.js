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
    console.log('ip定位结果', res.data);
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
      console.log('离线天气缓存写入失败', err);
    }
  }

  function readOfflineWeather(city) {
    try {
      const cached = JSON.parse(localStorage.getItem(WEATHER_CACHE_KEY));
      if (cached && cached.reporttime) {
        if (city && cached.adcode !== city) {
          console.log('离线天气城市不匹配');
          return null;
        }
        const now = dayjs().valueOf();
        const old = dayjs(cached.reporttime).valueOf();
        if (now - old <= WEATHER_CACHE_TTL) {
          return cached;
        }
        console.log('离线天气数据过时');
      }
    } catch (err) {
      console.log('离线天气数据解析失败', err);
    }
    return null;
  }

  function fallbackToOffline(city) {
    const cached = readOfflineWeather(city);
    if (cached) {
      console.log('离线天气', cached);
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
        console.log('实时天气', data);
        writeOfflineWeather(data);
        onData(data, 'network');
      } else {
        console.log('天气获取失败', res.data);
        fallbackToOffline(city);
      }
    } catch (err) {
      if (seq !== requestSeq) {
        return;
      }
      console.log('天气请求失败', err);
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
