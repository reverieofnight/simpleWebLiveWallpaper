<template>
	<div class="background-layer" v-show="showBackground">
		<img class="static" v-show="backgroundType === 'static'" :src="backgroundType === 'static' ? filePath : ''" decoding="async"></img>
		<div class="slide" v-show="backgroundType === 'slide'">
			<img class="prev-image" ref="preRef" :src="prevSrc" alt="之前壁纸" decoding="async">
			<img class="next-image" ref="nextRef" :src="nextSrc" alt="之后壁纸" decoding="async">
			<img class="current-image" ref="currentRef" :src="currentSrc" alt="当前壁纸" decoding="async">
		</div>
		 <div id="videoContainer" v-show="backgroundType === 'video'"></div>
	</div>
</template>

<script setup>
import { useStore } from '@/pinia';
import { ref, watch, nextTick, computed, onMounted } from 'vue';
import { slideAnimationState, clearSlideAnimationState } from './slideState';
const store = useStore();
const backgroundType = computed(() => store.bgSet.backgroundType)
const filePath = computed(() => store.bgSet.filePath)
// const videoFilePath = new URL('../../../samples/GalaxyHome.mp4', import.meta.url);
const videoFilePath = computed(() => store.bgSet.videoFilePath)
const showBackground = computed(() => store.bgSet.showBackground)
const switchAnimation = computed(() => store.bgSet.switchAnimation)
const videoVolume = computed(() => store.bgSet.videoVolume)
const prevSrc = ref('');
const nextSrc = ref('');
const currentSrc = ref('');
let preBackSrc = '';
let nextBackSrc = '';
let player = null;
let playerContainer = null;
let firstIn = true;
let switchTimer = null;
let switchCleanup = null;
// 幻灯片专用
let timer = null;
let initDelayTimer = null;
let slideSwitching = false;
let switchAnimating = false;
const preRef = ref();
const nextRef = ref();
const currentRef = ref();
const duration = computed(() => store.bgSet.duration)
const fileDirectory = computed(() => store.bgSet.fileDirectory)
const wallpaperSource = computed(() => store.bgSet.wallpaperSource)
const onlineCategory = computed(() => store.bgSet.onlineCategory)
const onlineResolution = computed(() => store.bgSet.onlineResolution)
const onlineKeyword = computed(() => store.bgSet.onlineKeyword)

// ==================== 在线壁纸 API（壁纸API v2.0）====================
// 分类配置：键为属性面板中的选项值，值为请求参数（category）
// 参考 https://wp.upx8.com/（双数据源自动切换 + 必应兜底，7×24 可用）
const ONLINE_CATEGORY_CONFIG = {
  random:          {},
  nature:          { category: 'nature' },
  anime:           { category: 'anime' },
  game:            { category: 'game' },
  animal:          { category: 'animal' },
  city:            { category: 'city' },
  abstract:        { category: 'abstract' },
  space:           { category: 'space' },
  car:             { category: 'car' },
  girl:            { category: 'girl' },
  sport:           { category: 'sport' },
  custom:          { custom: true },
}

/** 根据用户选择的分类与尺寸生成在线壁纸请求地址（302 重定向到真实图片，降级方案） */
function getOnlineWallpaperUrl() {
  return buildOnlineApiUrl(false);
}
/** 生成在线壁纸 JSON 接口地址（可获取真实图片地址，用于缓存） */
function getOnlineWallpaperJsonUrl() {
  return buildOnlineApiUrl(true);
}
/** 拼接壁纸 API 请求地址 */
function buildOnlineApiUrl(jsonMode) {
  const cfg = ONLINE_CATEGORY_CONFIG[onlineCategory.value] || ONLINE_CATEGORY_CONFIG.random;
  const params = [];
  // 自定义关键词搜索：使用用户填写的关键词，为空则综合随机
  if (cfg.custom) {
    if (onlineKeyword.value) {
      params.push('content=' + encodeURIComponent(onlineKeyword.value));
    }
  } else if (cfg.content) {
    // 固定关键词（如「帅哥」）
    params.push('content=' + encodeURIComponent(cfg.content));
  } else if (cfg.category) {
    params.push('category=' + cfg.category);
  }
  if (onlineResolution.value) {
    params.push('resolution=' + onlineResolution.value);
  }
  if (jsonMode) {
    params.push('format=json');
  }
  // 加时间戳参数防止浏览器缓存，保证每次都是新图
  params.push('_=' + Date.now());
  return 'https://wp.upx8.com/api.php?' + params.join('&');
}
/** 请求 JSON 接口获取真实图片地址；失败返回 null（由调用方降级为 302 直链） */
async function fetchOnlineWallpaperUrl() {
  try {
    const res = await fetch(getOnlineWallpaperJsonUrl());
    if (!res.ok) {
      return null;
    }
    const data = await res.json();
    const url = data && data.data && data.data.url;
    return url || null;
  } catch (e) {
    console.error('JSON 模式获取在线壁纸地址失败，降级为 302 直链', e);
    return null;
  }
}

/** 切换过渡时长（秒） */
const DURATION = 1.5;

// ==================== 辅助函数 ====================

// 预加载并异步解码图片，避免切换动画开始时才解码造成卡顿
function preloadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    const finish = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(() => resolve(src)).catch(() => resolve(src));
      } else {
        resolve(src);
      }
    };
    img.onload = finish;
    img.onerror = reject;
    img.src = src;
  });
}
// 等待图片元素加载完成（用于在线壁纸，避免过渡动画中出现空白）
function waitForImageLoad(imgEl, timeout = 10000) {
  return new Promise((resolve, reject) => {
    if (!imgEl) {
      reject(new Error('图片元素不存在'));
      return;
    }
    if (imgEl.complete && imgEl.naturalWidth > 0) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('图片加载超时'));
    }, timeout);
    const onLoad = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('图片加载失败'));
    };
    function cleanup() {
      clearTimeout(timer);
      imgEl.removeEventListener('load', onLoad);
      imgEl.removeEventListener('error', onError);
    }
    imgEl.addEventListener('load', onLoad);
    imgEl.addEventListener('error', onError);
  });
}
//将当前壁纸地址保存在本地
function saveWallpaperFileInfo(filePath) {
	localStorage.setItem('wallpaperFileInfo',JSON.stringify({
		filePath:filePath,
		time:new Date().getTime()
	}));
}
//获取本地保存的壁纸信息
function getWallpaperFileInfo() {
	try {
		let wallpaperFileInfo = JSON.parse(localStorage.getItem('wallpaperFileInfo'));
		if(wallpaperFileInfo && wallpaperFileInfo.filePath){
			return wallpaperFileInfo;
		}
	} catch(e) {
		// localStorage 数据损坏，重新获取
	}
	return null;
}

// ==================== 动画核心 ====================

/** 同步按钮的“切换中”状态：加载或动画任一未结束都视为切换中 */
function updateSwitchingFlag() {
	store.bgSet.slideSwitching = slideSwitching || switchAnimating || !!switchCleanup;
}



/** 动画结束后统一重置样式和清理状态 */
function onTransitionEnd() {
	switchCleanup = null;
	switchAnimating = false;
	switchTimer = null;
	clearSlideAnimationState();
	preRef.value.style.transition = '';
	nextRef.value.style.transition = '';
	preRef.value.style.transform = '';
	nextRef.value.style.transform = '';
	preRef.value.style.filter = '';
	nextRef.value.style.filter = '';
	nextRef.value.style.clipPath = '';
	preRef.value.style.opacity = '0';
	nextRef.value.style.opacity = '0';
	nextRef.value.style.zIndex = '';
	currentRef.value.style.opacity = '1';
	// 空闲时让 prev-image 预先持有当前壁纸，下次切换无需等待旧图加载
	if (currentSrc.value) {
		prevSrc.value = currentSrc.value;
	}
	// 动画结束，解锁在线壁纸切换
	onlineSwitching = false;
	store.bgSet.onlineLoading = false;
	updateSwitchingFlag();
}
/** 淡入淡出切换：旧图渐出、新图直接显示 */
function fade(){
	prevSrc.value = preBackSrc;
	nextSrc.value = nextBackSrc;
	currentSrc.value = nextBackSrc;

	nextRef.value.style.transition = 'none';
	nextRef.value.style.transform = '';
	nextRef.value.style.opacity = '1';
	preRef.value.style.transition = 'none';
	preRef.value.style.transform = '';
	preRef.value.style.opacity = '1';
	void preRef.value.offsetHeight;

	preRef.value.style.transition = `opacity ${DURATION}s ease`;
	preRef.value.style.opacity = '0';

	switchCleanup = onTransitionEnd;
	preRef.value.addEventListener('transitionend', onTransitionEnd, { once: true });
}
/** 向左滑动切换：右图从右侧滑入、旧图向左滑出 */
function slideLeft(){
	prevSrc.value = preBackSrc;
	nextSrc.value = nextBackSrc;
	currentSrc.value = nextBackSrc;

	preRef.value.style.transition = 'none';
	nextRef.value.style.transition = 'none';
	preRef.value.style.opacity = '1';
	nextRef.value.style.opacity = '1';
	preRef.value.style.transform = '';
	nextRef.value.style.transform = 'translateX(100%)';
	void preRef.value.offsetHeight;

	preRef.value.style.transition = `transform ${DURATION}s ease`;
	nextRef.value.style.transition = `transform ${DURATION}s ease`;
	preRef.value.style.transform = 'translateX(-100%)';
	nextRef.value.style.transform = '';

	switchCleanup = onTransitionEnd;
	preRef.value.addEventListener('transitionend', onTransitionEnd, { once: true });
	nextRef.value.addEventListener('transitionend', onTransitionEnd, { once: true });
}
/** 向上滑动切换：新图从下方滑入、旧图向上滑出 */
function slideUp(){
	prevSrc.value = preBackSrc;
	nextSrc.value = nextBackSrc;
	currentSrc.value = nextBackSrc;

	preRef.value.style.transition = 'none';
	nextRef.value.style.transition = 'none';
	preRef.value.style.opacity = '1';
	nextRef.value.style.opacity = '1';
	preRef.value.style.transform = '';
	nextRef.value.style.transform = 'translateY(100%)';
	void preRef.value.offsetHeight;

	preRef.value.style.transition = `transform ${DURATION}s ease`;
	nextRef.value.style.transition = `transform ${DURATION}s ease`;
	preRef.value.style.transform = 'translateY(-100%)';
	nextRef.value.style.transform = '';

	switchCleanup = onTransitionEnd;
	preRef.value.addEventListener('transitionend', onTransitionEnd, { once: true });
	nextRef.value.addEventListener('transitionend', onTransitionEnd, { once: true });
}
/** 覆盖切入：新图从右侧滑入覆盖旧图，旧图静止不动 */
function cover(){
	prevSrc.value = preBackSrc;
	nextSrc.value = nextBackSrc;
	currentSrc.value = nextBackSrc;

	nextRef.value.style.transition = 'none';
	nextRef.value.style.transform = 'translateX(100%)';
	nextRef.value.style.opacity = '1';
	preRef.value.style.transition = 'none';
	preRef.value.style.transform = '';
	preRef.value.style.opacity = '1';
	void nextRef.value.offsetHeight;

	// 提升新图层级覆盖在旧图上方
	nextRef.value.style.zIndex = '3';

	nextRef.value.style.transition = `transform ${DURATION}s ease`;
	nextRef.value.style.transform = '';

	switchCleanup = onTransitionEnd;
	nextRef.value.addEventListener('transitionend', onTransitionEnd, { once: true });
}
/** 圆形展开：新图从中心圆形扩散展开，覆盖旧图 */
function wipe(){
	prevSrc.value = preBackSrc;
	nextSrc.value = nextBackSrc;
	currentSrc.value = nextBackSrc;

	nextRef.value.style.transition = 'none';
	nextRef.value.style.transform = '';
	nextRef.value.style.opacity = '1';
	nextRef.value.style.clipPath = 'circle(0% at 50% 50%)';
	preRef.value.style.transition = 'none';
	preRef.value.style.transform = '';
	preRef.value.style.opacity = '1';
	void nextRef.value.offsetHeight;

	// 新图在旧图上方圆形展开
	nextRef.value.style.zIndex = '3';
	nextRef.value.style.transition = `clip-path ${DURATION}s ease`;
	nextRef.value.style.clipPath = 'circle(100% at 50% 50%)';

	switchCleanup = onTransitionEnd;
	nextRef.value.addEventListener('transitionend', onTransitionEnd, { once: true });
}
/** 缩放淡出：旧图放大并淡出，新图直接显示 */
function zoomOut(){
	prevSrc.value = preBackSrc;
	nextSrc.value = nextBackSrc;
	currentSrc.value = nextBackSrc;

	nextRef.value.style.transition = 'none';
	nextRef.value.style.transform = '';
	nextRef.value.style.opacity = '1';
	preRef.value.style.transition = 'none';
	preRef.value.style.transform = '';
	preRef.value.style.opacity = '1';
	void preRef.value.offsetHeight;

	preRef.value.style.transition = `opacity ${DURATION}s ease, transform ${DURATION}s ease`;
	preRef.value.style.transform = 'scale(1.15)';
	preRef.value.style.opacity = '0';

	switchCleanup = onTransitionEnd;
	preRef.value.addEventListener('transitionend', onTransitionEnd, { once: true });
}
/** 对焦过渡：旧图瞬间隐藏，新图从模糊渐变为清晰 */
function focus(){
	prevSrc.value = preBackSrc;
	nextSrc.value = nextBackSrc;
	currentSrc.value = nextBackSrc;

	// 旧图立即隐藏
	preRef.value.style.transition = 'none';
	preRef.value.style.transform = '';
	preRef.value.style.filter = '';
	preRef.value.style.opacity = '0';
	// 新图初始模糊
	nextRef.value.style.transition = 'none';
	nextRef.value.style.transform = '';
	nextRef.value.style.filter = 'blur(8px)';
	nextRef.value.style.opacity = '1';
	void preRef.value.offsetHeight;

	// 新图渐变为清晰
	nextRef.value.style.transition = `filter ${DURATION}s ease`;
	nextRef.value.style.filter = '';

	switchCleanup = onTransitionEnd;
	nextRef.value.addEventListener('transitionend', onTransitionEnd, { once: true });
}
/** 随机选择一种动画效果 */
const SLIDE_ANIMATIONS = ['fade','slideLeft','slideUp','zoomOut','focus','cover','wipe'];
function random(){
	let index = Math.round((SLIDE_ANIMATIONS.length - 1) * Math.random());
	return SLIDE_ANIMATIONS[index];
}
/** 根据配置名称派发对应的动画，并写入共享动画状态供可视化 WebGL 读取 */
function chooseAnimation(value){
	let animation = value === 'random' ? random() : value;
	if(!SLIDE_ANIMATIONS.includes(animation)){
		animation = 'fade';
	}
	slideAnimationState.active = true;
	switch(animation){
		case 'fade':
			fade();
			break;
		case 'slideLeft':
			slideLeft();
			break;
		case 'slideUp':
			slideUp();
			break;
		case 'zoomOut':
			zoomOut();
			break;
		case 'focus':
			focus();
			break;
		case 'cover':
			cover();
			break;
		case 'wipe':
			wipe();
			break;
	}
}
/** 统一动画入口：清理旧动画→首次黑暗淡入→派发切换动画 */
function handler() {
	clearSlideAnimationState();
	// 取消正在进行的动画、定时器和transitionend监听
	if(switchTimer){
		clearTimeout(switchTimer);
		switchTimer = null;
	}
	if(switchCleanup){
		preRef.value?.removeEventListener('transitionend', switchCleanup);
		nextRef.value?.removeEventListener('transitionend', switchCleanup);
		switchCleanup = null;
	}
	preRef.value.style.transition = 'none';
	nextRef.value.style.transition = 'none';
	preRef.value.style.transform = '';
	nextRef.value.style.transform = '';
	preRef.value.style.filter = '';
	nextRef.value.style.filter = '';
	nextRef.value.style.clipPath = '';
	nextRef.value.style.zIndex = '';
	preRef.value.style.opacity = '0';
	nextRef.value.style.opacity = '0';
	void preRef.value.offsetHeight;
	preRef.value.style.transition = '';
	nextRef.value.style.transition = '';
	// 图片已就绪，进入过渡动画阶段，按钮由“获取中”切为“切换中”
	store.bgSet.onlineLoading = false;
	switchAnimating = true;
	updateSwitchingFlag();

	if(!currentSrc.value){
		// 首次初始化，第一张图片从黑暗中淡入
		if(preBackSrc){
			prevSrc.value = preBackSrc;
		}
		nextSrc.value = nextBackSrc;
		currentSrc.value = nextBackSrc;
		currentRef.value.style.opacity = '0';
		// 强制浏览器回流，让上面的 opacity=0 先生效，再设置 opacity=1 才能触发过渡动画
		void currentRef.value.offsetHeight;
		slideAnimationState.active = true;
		currentRef.value.style.transition = 'opacity 1s ease';
		currentRef.value.style.opacity = '1';
		currentRef.value.addEventListener('transitionend', () => {
			currentRef.value.style.transition = '';
			clearSlideAnimationState();
			if (currentSrc.value) {
				prevSrc.value = currentSrc.value;
			}
			// 首次淡入结束，解锁在线壁纸切换
			onlineSwitching = false;
			store.bgSet.onlineLoading = false;
			switchAnimating = false;
			updateSwitchingFlag();
		}, { once: true });
		startOnlinePrefetch();
		startLocalPrefetch();
		return;
	}
	nextTick(() => {
		chooseAnimation(switchAnimation.value);
	})
	startOnlinePrefetch();
	startLocalPrefetch();
}

// ==================== 在线壁纸控制 ====================

/** 是否正在执行在线壁纸切换，防止手动点击与定时器重叠 */
let onlineSwitching = false;
/** 在线壁纸预取结果：展示当前壁纸期间提前获取并解码下一张 */
let onlinePrefetch = null;
/** 本地壁纸预取结果：提前随机取文件并预加载解码 */
let localPrefetch = null;

/** 本地壁纸来源标识，目录或来源变化后丢弃旧预取 */
function getLocalSourceKey() {
	return `${wallpaperSource.value}|${fileDirectory.value || ''}`;
}

/** 请求随机本地壁纸文件路径（Wallpaper Engine 或开发样本） */
function requestLocalFilePath() {
	if (process.env.NODE_ENV === 'production') {
		return new Promise((resolve) => {
			window.wallpaperRequestRandomFileForProperty('fileDirectory', (propertyName, filePath) => {
				resolve(filePath ? 'file:///' + filePath : null);
			});
		});
	}
	return import('../../../samples/backgroundImages').then((mod) => {
		const picsList = mod.default || [];
		if (!picsList.length) return null;
		const index = Math.round((picsList.length - 1) * Math.random());
		return picsList[index] || null;
	}).catch(() => null);
}

/** 提前随机取下一张本地壁纸并预加载解码，减少切换等待 */
function startLocalPrefetch() {
	if (wallpaperSource.value === 'online' || localPrefetch) return;
	if (process.env.NODE_ENV === 'production' && !fileDirectory.value) return;
	const key = getLocalSourceKey();
	const promise = (async () => {
		const path = await requestLocalFilePath();
		if (!path) return null;
		await preloadImage(path);
		return path;
	})().catch(() => null);
	const entry = { key, promise };
	localPrefetch = entry;
	promise.then((result) => {
		if (!result && localPrefetch === entry) {
			localPrefetch = null;
		}
	});
}

/** 在线壁纸分类/关键词/分辨率组合标识，配置变化后丢弃旧预取 */
function getOnlineSettingsKey() {
	return `${onlineCategory.value}|${onlineKeyword.value}|${onlineResolution.value}`;
}

/** 提前获取下一张在线壁纸地址并预加载解码，减少切换时的等待 */
function startOnlinePrefetch() {
	if (wallpaperSource.value !== 'online' || onlinePrefetch) return;
	const key = getOnlineSettingsKey();
	const promise = (async () => {
		let url = await fetchOnlineWallpaperUrl();
		const isRealUrl = !!url;
		if (!url) {
			url = getOnlineWallpaperUrl();
		}
		await new Promise((resolve, reject) => {
			const img = new Image();
			img.decoding = 'async';
			img.onload = () => {
				if (typeof img.decode === 'function') {
					img.decode().then(resolve).catch(resolve);
				} else {
					resolve();
				}
			};
			img.onerror = () => reject(new Error('在线壁纸预取失败'));
			img.src = url;
		});
		return { url, isRealUrl };
	})().catch(() => null);
	const entry = { key, promise };
	onlinePrefetch = entry;
	promise.then((result) => {
		if (!result && onlinePrefetch === entry) {
			onlinePrefetch = null;
		}
	});
}
/** 获取超时提示定时器：2 秒后恢复「下一张」 */
let onlineErrorTimer = null;
/** 搜索关键词输入防抖定时器 */
let keywordTimer = null;

/**
 * 在线壁纸切换：壁纸API 随机接口每次返回不同的图片，
 * 采用固定图层角色——preRef 承载旧图、nextRef 加载新图、currentRef 常驻基底，
 * 复用 handler() 动画体系，让在线壁纸支持用户选择的切换动画（含随机）。
 */
async function onlineSwitch() {
	if(onlineSwitching){
		return;
	}
	onlineSwitching = true;
	// 新请求开始，清除超时提示并进入获取中状态
	if(onlineErrorTimer){
		clearTimeout(onlineErrorTimer);
		onlineErrorTimer = null;
	}
	store.bgSet.onlineError = '';
	store.bgSet.onlineLoading = true;
	// 优先使用预取结果；配置已变化或预取失败时重新获取
	const settingsKey = getOnlineSettingsKey();
	let prefetched = null;
	if (onlinePrefetch && onlinePrefetch.key === settingsKey) {
		prefetched = await onlinePrefetch.promise;
		onlinePrefetch = null;
	} else if (onlinePrefetch) {
		onlinePrefetch = null;
	}
	let url;
	let isRealUrl;
	if (prefetched && prefetched.url) {
		url = prefetched.url;
		isRealUrl = prefetched.isRealUrl;
	} else {
		// 优先 JSON 模式获取真实图片地址（可缓存）；失败降级为 302 直链
		url = await fetchOnlineWallpaperUrl();
		isRealUrl = !!url;
		if(!isRealUrl){
			url = getOnlineWallpaperUrl();
		}
	}
	const oldSrc = nextBackSrc;
	preBackSrc = oldSrc;
	nextBackSrc = url;
	// 新图先隐藏再设置地址，避免加载完成瞬间闪现旧图
	nextRef.value.style.transition = 'none';
	nextRef.value.style.opacity = '0';
	nextRef.value.src = url;
	try {
		// 等待新图加载并解码完成再播放切换动画，避免过渡中出现空白或解码卡顿
		await waitForImageLoad(nextRef.value);
		if(typeof nextRef.value.decode === 'function'){
			await nextRef.value.decode().catch(() => {});
		}
		// 加载期间可能已切出在线来源，放弃本次切换
		if(wallpaperSource.value !== 'online'){
			nextBackSrc = oldSrc;
			nextRef.value.src = '';
			onlineSwitching = false;
			store.bgSet.onlineLoading = false;
			return;
		}
		// 拿到真实地址并加载成功：缓存以便刷新后恢复同一张
		if(isRealUrl){
			saveWallpaperFileInfo(url);
		}
		handler();
	} catch (e) {
		console.error('在线壁纸获取失败，跳过本次切换', e);
		// 回滚数据层，保持当前壁纸不变
		nextBackSrc = oldSrc;
		nextRef.value.src = '';
		onlineSwitching = false;
		store.bgSet.onlineLoading = false;
		// 报错提示：独立文本行显示错误信息 3 秒，不阻塞下次点击
		const isTimeout = String(e && e.message || '').includes('超时');
		store.bgSet.onlineError = isTimeout ? '获取超时，请检查网络后重试' : '获取失败，请重试';
		onlineErrorTimer = setTimeout(() => {
			store.bgSet.onlineError = '';
			onlineErrorTimer = null;
		}, 3000);
	}
}

// ==================== 幻灯片控制 ====================

/** 切换幻灯片：首次优先恢复本地记录，后续随机获取新壁纸 */
async function switchBackgroundImage() {
	// 上一次加载或过渡尚未结束时跳过本次触发，避免切换叠加造成卡顿
	if(slideSwitching || switchAnimating || switchCleanup){
		return;
	}
	slideSwitching = true;
	updateSwitchingFlag();
	try {
		await doSwitchBackgroundImage();
	} catch (e) {
		console.error('切换壁纸失败', e);
	} finally {
		slideSwitching = false;
		updateSwitchingFlag();
	}
}

async function doSwitchBackgroundImage() {
	if(firstIn){
		firstIn = false;
		if(wallpaperSource.value === 'online'){
			// 在线壁纸：duration 内恢复上次缓存的真实地址，超时则重新获取
			let wallpaper = getWallpaperFileInfo();
			if(wallpaper){
				let now = new Date().getTime();
				if(now - wallpaper.time < duration.value){
					try {
						await preloadImage(wallpaper.filePath);
						if(nextBackSrc){
							preBackSrc = nextBackSrc;
						}
						nextBackSrc = wallpaper.filePath;
						handler();
						return;
					} catch (e) {
						console.log('在线壁纸缓存恢复失败，重新获取', e);
					}
				}
			}
			await getWallpaperFilePath();
			return;
		}
		let wallpaper = getWallpaperFileInfo();
		if(wallpaper){
			let now = new Date().getTime();
			let time = wallpaper.time;
			if(now - time < duration.value){
				await preloadImage(wallpaper.filePath);
				if(nextBackSrc){
					preBackSrc = nextBackSrc;
				}
				nextBackSrc = wallpaper.filePath;
				handler();
			} else {
				await getWallpaperFilePath();
			}
		} else {
			await getWallpaperFilePath();
		}
	} else {
		await getWallpaperFilePath();
	}

	/** 从 Wallpaper Engine 或本地样本中随机获取一张壁纸 */
	async function getWallpaperFilePath(){
		// 公共处理：预加载 → 保存 → 切换
		const processFile = async (filePath) => {
			// 预加载阶段先让 next-image 保持隐藏并绑定地址，供可视化提前上传纹理
			if (nextRef.value) {
				nextRef.value.style.transition = 'none';
				nextRef.value.style.opacity = '0';
			}
			nextSrc.value = filePath;
			await preloadImage(filePath);
			// 等待 next-image 元素本身加载解码完成，保证切换首帧可视化即可取得完整图层
			await nextTick();
			await waitForImageLoad(nextRef.value, 5000).catch(() => {});
			saveWallpaperFileInfo(filePath);
			if(nextBackSrc){
				preBackSrc = nextBackSrc;
			}
			nextBackSrc = filePath;
			handler();
		};

		// 在线壁纸来源：调用壁纸API 随机壁纸接口获取一张在线壁纸
		if (wallpaperSource.value === 'online') {
			await onlineSwitch();
			return;
		}

		// 优先使用预取的本地壁纸，配置变化或预取失败时回退到正常获取
		if (localPrefetch) {
			const entry = localPrefetch;
			localPrefetch = null;
			if (entry.key === getLocalSourceKey()) {
				const prefetchedPath = await entry.promise;
				if (prefetchedPath) {
					await processFile(prefetchedPath);
					return;
				}
			}
		}

		if (process.env.NODE_ENV === 'production') {
			return new Promise((resolve,reject) => {
				window.wallpaperRequestRandomFileForProperty('fileDirectory',async (propertyName, filePath) => {
					try {
						if(filePath){
							filePath = 'file:///' + filePath;
							console.log('filePath',filePath);
							await processFile(filePath);
						} else {
							console.log('未获取到壁纸文件！');
						}
						resolve();
					} catch (e) {
						reject(e);
					}
				});
			})
		} else if (process.env.NODE_ENV === 'development') {
			// 动态导入，生产构建时会被 tree-shake 移除
			const picsList = (await import('../../../samples/backgroundImages')).default;
			let index = Math.round((picsList.length - 1) * Math.random());
			let filePath = picsList[index];
			console.log('index',index);
			console.log('filePath',filePath);
			if(filePath){
				await processFile(filePath);
			} else {
				console.log('未检测到壁纸文件！');
			}
		}
	}

}
/** 初始化幻灯片定时器：延迟后首次切换并启动定时轮播 */
function initSlide() {
	// 本地来源必须有文件目录，在线来源不依赖文件目录
	if(wallpaperSource.value !== 'online' && !fileDirectory.value){
		console.log('未检测到文件目录！');
		return;
	}
	if(initDelayTimer){
		clearTimeout(initDelayTimer)
	}
	initDelayTimer = setTimeout(() => {
		if(duration.value > 0 && backgroundType.value === 'slide'){
			switchBackgroundImage();
			if(timer){
				clearInterval(timer);
			}
			timer = setInterval(() => {
				switchBackgroundImage();
			}, duration.value)
		}
	},100)
	
}
/** 销毁幻灯片：清除所有定时器、动画监听和图片状态 */
function destroySlide() {
	if(initDelayTimer){
		clearTimeout(initDelayTimer);
		initDelayTimer = null;
	}
	if(timer){
		clearInterval(timer);
		timer = null;
	}
	if(switchTimer){
		clearTimeout(switchTimer);
		switchTimer = null;
	}
	if(switchCleanup){
		preRef.value?.removeEventListener('transitionend', switchCleanup);
		nextRef.value?.removeEventListener('transitionend', switchCleanup);
		switchCleanup = null;
	}
	preRef.value.style.opacity = '';
	nextRef.value.style.opacity = '';
	currentRef.value.style.opacity = '';
	preRef.value.style.filter = '';
	nextRef.value.style.filter = '';
	currentRef.value.style.filter = '';
	preRef.value.style.transform = '';
	nextRef.value.style.transform = '';
	preRef.value.style.clipPath = '';
	nextRef.value.style.clipPath = '';
	preRef.value.style.transition = '';
	nextRef.value.style.transition = '';
	currentRef.value.style.transition = '';
	preRef.value.style.zIndex = '';
	nextRef.value.style.zIndex = '';
	currentRef.value.style.zIndex = '';
	firstIn = true;
	prevSrc.value = '';
	currentSrc.value = '';
	nextSrc.value = '';
	preBackSrc = '';
	nextBackSrc = '';
	// 重置切换状态
	slideSwitching = false;
	switchAnimating = false;
	onlineSwitching = false;
	onlinePrefetch = null;
	localPrefetch = null;
	clearSlideAnimationState();
	store.bgSet.slideSwitching = false;
	if(onlineErrorTimer){
		clearTimeout(onlineErrorTimer);
		onlineErrorTimer = null;
	}
	if(keywordTimer){
		clearTimeout(keywordTimer);
		keywordTimer = null;
	}
	store.bgSet.onlineLoading = false;
	store.bgSet.onlineError = '';
}

// ==================== 视频控制 ====================

/** 创建并初始化视频播放器 */
function initPlayer(){
	if(player){
		return;
	} else {
		playerContainer = document.getElementById('videoContainer');
		if(playerContainer){
			player = document.createElement('video');
			if(videoFilePath.value && videoFilePath.value !== 'file:///'){
				player.setAttribute('src',videoFilePath.value);
				player.onerror = () => {
					console.error('视频文件加载失败！',videoFilePath.value);
				}
			}
			player.volume = videoVolume.value;
			player.loop = true;
			player.style.width = '100%';
			player.style.height = '100%';
			player.style.objectFit = 'cover';
			player.style.position = 'absolute';
			playerContainer.appendChild(player);
		}
		
	}
}
/** 销毁视频播放器：停止播放并移除 DOM 元素 */
function destroyPlayer(){
	if(!player){
		return;
	}
	player.pause();
	player.removeAttribute('src');
	player.load();//重新加载视频元素
	// 检查 playerContainer 是否存在
	if (playerContainer && playerContainer.contains(player)) {
		playerContainer.removeChild(player);
	}
	player = null;
}

// ==================== 外部接口 ====================

/** 外部初始化入口：由父组件在 onMounted 时调用 */
function init() {
	console.log('初始化背景层');
	if(backgroundType.value === 'slide'){
		initSlide();
	}
	
}
/** 外部销毁入口：由父组件在 onUnmounted 时调用 */
function destroy() {
	console.log('销毁背景层');
	destroySlide();
	destroyPlayer();
}
/** 手动切换下一张壁纸（由父组件按钮触发） */
function handleClickNext(){
	// 在线壁纸加载中禁止再次点击，防止重复请求接口
	if(store.bgSet.onlineLoading){
		return;
	}
	if(backgroundType.value ==='slide'){
		switchBackgroundImage();
	}
}
defineExpose({
	init,
	destroy,
	handleClickNext
	
})

// ==================== 生命周期 & 监听 ====================

/** 背景类型变更时切换对应模块（幻灯片/视频/静态图） */
async function handleBackgroundTypeChange(val) {
	console.log('背景类型改变', val);
	if (val === 'slide') {
		nextTick(() => {
			initSlide();
		})
	} else if (val === 'video' && videoFilePath.value){
		initPlayer();
		nextTick(() => {
			player.play().catch((error) => {
				console.error('视频播放失败:', error);
			})	
		})
	} else {
		if(process.env.NODE_ENV === 'development'){
			if(backgroundType.value === 'static'){
				// 动态导入，生产构建时会被 tree-shake 移除
				const picsList = (await import('../../../samples/backgroundImages')).default;
				let index = Math.round(picsList.length * Math.random());
				let filePath = picsList[index];
				store.bgSet.filePath = filePath;
			}
		}
		nextTick(() => {
			destroySlide();
		})
	}
	if(val !== 'video' && player){
		destroyPlayer();
	}
}
/** 幻灯片切换间隔变化时重启轮播 */
function handleDurationChange(val) {
	console.log('持续时间改变',val);
	initSlide();
}
/** 壁纸目录变化时重新初始化幻灯片 */
function handleFileDirectoryChange(val) {
	console.log('文件目录改变',val);
	initSlide();
}
/** 壁纸来源（本地/在线）变化时重新初始化幻灯片 */
function handleWallpaperSourceChange(val) {
	console.log('壁纸来源改变',val);
	initSlide();
}
/** 视频文件路径变化时重新加载或销毁播放器 */
function handleVideoFilePathChange(val) {
	console.log('视频文件路径改变',val);
	if(backgroundType.value === 'video'){
		if(val === 'file:///'){
			if(player){
				destroyPlayer();
			}
		} else {
			if(player){
				player.setAttribute('src',val);
				nextTick(() => {
					player.play().catch((error) => {
						console.error('视频播放失败:', error);
					})
				})
			} else {
				initPlayer();
				nextTick(() => {
					player.play().catch((error) => {
						console.error('视频播放失败:', error);
					})
				})
			}
		}
	}
}
/** 视频音量变化时同步更新 */
function handleVideoVolumeChange(val) {
	console.log('视频音量改变',val);
	if(player){
		player.volume = val;
	}	
}
/** 切换动画效果改变时重置过渡状态并重启幻灯片 */
function handleSwitchAnimationChange(val) {
	console.log('切换动画效果改变',val);
	// 立即重置过渡状态
	if(switchTimer){
		clearTimeout(switchTimer);
		switchTimer = null;
	}
	if(switchCleanup){
		preRef.value?.removeEventListener('transitionend', switchCleanup);
		nextRef.value?.removeEventListener('transitionend', switchCleanup);
		switchCleanup = null;
	}
	// 中断正在进行的动画：清空共享动画状态与切换锁，避免可视化残留旧动画帧
	clearSlideAnimationState();
	slideSwitching = false;
	switchAnimating = false;
	onlineSwitching = false;
	store.bgSet.onlineLoading = false;
	updateSwitchingFlag();
	preRef.value.style.transition = 'none';
	nextRef.value.style.transition = 'none';
	currentRef.value.style.transition = 'none';
	preRef.value.style.transform = '';
	nextRef.value.style.transform = '';
	currentRef.value.style.transform = '';
	preRef.value.style.filter = '';
	nextRef.value.style.filter = '';
	currentRef.value.style.filter = '';
	preRef.value.style.clipPath = '';
	nextRef.value.style.clipPath = '';
	preRef.value.style.zIndex = '';
	nextRef.value.style.zIndex = '';
	preRef.value.style.opacity = '0';
	nextRef.value.style.opacity = '0';
	currentRef.value.style.opacity = '1';
	if (currentSrc.value) {
		prevSrc.value = currentSrc.value;
	}
	void preRef.value.offsetHeight;
	preRef.value.style.transition = '';
	nextRef.value.style.transition = '';
	currentRef.value.style.transition = '';
	initSlide();
}
onMounted(() => {
	watch(backgroundType, handleBackgroundTypeChange);
	watch(duration, handleDurationChange);
	watch(fileDirectory, handleFileDirectoryChange);
	watch(wallpaperSource, handleWallpaperSourceChange);
	watch(onlineCategory, handleWallpaperSourceChange);
	watch(onlineResolution, handleWallpaperSourceChange);
	// 关键词搜索输入防抖：连续输入时延迟 300ms 再重新获取壁纸
	watch(onlineKeyword, (val) => {
		console.log('搜索关键词改变',val);
		if(keywordTimer){
			clearTimeout(keywordTimer);
		}
		keywordTimer = setTimeout(() => {
			keywordTimer = null;
			handleWallpaperSourceChange();
		}, 300);
	});
	watch(videoFilePath, handleVideoFilePathChange);
	watch(videoVolume, handleVideoVolumeChange);
	watch(switchAnimation, handleSwitchAnimationChange);
})
</script>

<style lang="less" scoped>
/** 隐藏空 src 或加载失败的 img，防止显示破损图标 */
img[src=""],img:not([src]){
  opacity:0;
}
.static,
.slide,
.prev-image,
.next-image,
.current-image {
	width: 100%;
	height: 100%;
	object-fit: cover;
	position: absolute;
}

.slide {
	.prev-image {
		z-index: 2;
	}
	.next-image {
		z-index: 1;
	}

	.current-image {
		z-index: 0;
	}
}
#videoContainer{
	width: 100%;
	height: 100%;
}
.background-video {
	width: 100%;
	height: 100%;
	object-fit:cover;
	position: absolute;
}
</style>
