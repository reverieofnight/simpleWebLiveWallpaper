import { SAMPLE_INTERVAL_MS } from '../constants';

let audioArraySample = new Array(128).fill(0);
// import audioArraySample from '../../../../samples/audioArraySample';

// 音频数据来源：生产环境监听 Wallpaper Engine 频谱，开发环境推送模拟数据
export function createAudioSource({ onAudio }) {
  let stopReceive = false;
  let listenerRegistered = false;
  let simulatorTimer = null;

  function handleAudio(audioArray) {
    if (stopReceive || !audioArray || audioArray.length === 0) {
      return;
    }
    onAudio(audioArray);
  }

  function start() {
    stopReceive = false;
    if (process.env.NODE_ENV === 'production') {
      // 重复开启可视化时不重复注册，避免同一帧音频被多次回调
      if (!listenerRegistered && typeof window.wallpaperRegisterAudioListener === 'function') {
        window.wallpaperRegisterAudioListener(handleAudio);
        listenerRegistered = true;
      }
    } else if (process.env.NODE_ENV === 'development') {
      let i = 0;
      if (simulatorTimer) {
        clearInterval(simulatorTimer);
      }
      simulatorTimer = setInterval(() => {
        handleAudio(audioArraySample[i]);
        i++;
        if (i >= audioArraySample.length) {
          i = 0;
        }
      }, SAMPLE_INTERVAL_MS);
    }
  }

  function stop() {
    stopReceive = true;
    if (simulatorTimer) {
      clearInterval(simulatorTimer);
      simulatorTimer = null;
    }
  }

  return { start, stop };
}
