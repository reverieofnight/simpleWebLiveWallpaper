# simpleWebLiveWallpaper Code Wiki

## 目录

1. [项目概述](#1-项目概述)
2. [技术栈](#2-技术栈)
3. [项目结构](#3-项目结构)
4. [整体架构](#4-整体架构)
5. [模块详解](#5-模块详解)
    1. [背景模块（核心）](#51-背景模块核心)
    2. [时钟模块](#52-时钟模块)
    3. [天气模块](#53-天气模块)
    4. [音频可视化模块](#54-音频可视化模块)
6. [核心服务层](#6-核心服务层)
7. [在线壁纸 API 说明](#7-在线壁纸-api-说明)
8. [Wallpaper Engine 集成](#8-wallpaper-engine-集成)
9. [开发与生产环境](#9-开发与生产环境)

---

## 1. 项目概述

**simpleWebLiveWallpaper** 是一个基于 Vue 3 的 Web 动态壁纸，专为 **Steam Wallpaper Engine** 平台设计，包含以下核心能力：

- **三种背景类型**：静态图片、图片幻灯片（本地文件夹 / 在线壁纸双来源）、视频播放
- **在线壁纸**：12 个分类 + 自定义关键词搜索 + 6 档分辨率 + 智能缓存（刷新恢复同一张）
- **8 种切换动画**：淡入淡出、左右滑动、上滑、覆盖、圆形展开、缩放淡出、对焦、随机（默认随机）
- **增强功能**：数字时钟、高德实时天气 + 下雨特效、音频可视化（条形/圆形）、FPS 显示
- **交互控制**：控制面板按钮（下一张 / 更新天气）、获取中状态、错误提示

---

## 2. 技术栈

| 技术 | 用途 | 版本 |
|------|------|------|
| Vue 3 | 前端框架（Composition API + `<script setup>`） | ^3.4.29 |
| Vite | 构建工具 | ^5.3.1 |
| Pinia | 状态管理 | ^2.1.7 |
| Vue Router | 路由管理 | ^4.3.3 |
| Axios | HTTP 请求（天气模块） | ^1.7.2 |
| Day.js | 日期时间处理 | ^1.11.11 |
| Less | CSS 预处理器 | ^4.2.0 |
| Mitt | 事件总线 | ^3.0.1 |

---

## 3. 项目结构

```
simpleWebLiveWallpaper/
├── public/
│   ├── project.json         # Wallpaper Engine 项目配置（属性面板、多语言、描述）
│   └── preview.jpg          # 壁纸预览图
├── samples/
│   └── backgroundImages.js  # 开发模式本地示例图片列表
├── src/
│   ├── modules/             # 核心功能模块（壁纸层）
│   │   ├── background/      # 背景模块（静态/幻灯片/视频/在线壁纸）
│   │   ├── clock/           # 时钟模块
│   │   ├── weather/         # 天气模块 + 下雨动画
│   │   └── audioVisualizer/ # 音频可视化模块
│   ├── pinia/index.js       # 全局状态（bgSet/clockSet/weatherSet/visSet）
│   ├── utils/mitt.js        # 事件总线实例
│   ├── translate/clock.js   # 时钟星期/月份中英文
│   ├── assets/              # 字体、SVG 天气图标、adCodeMap 城市表
│   ├── App.vue              # 根组件（模块容器 + 属性监听 + 控制面板）
│   └── main.js              # 应用入口
├── index.html
├── vite.config.js           # Vite 构建配置
└── package.json
```

---

## 4. 整体架构

### 4.1 分层结构

```
┌──────────────────────────────────────────────────────────┐
│                     App.vue（根容器）                     │
│  ┌──────────────┐ ┌────────┐ ┌────────┐ ┌──────────────┐ │
│  │ Background   │ │ Clock  │ │Weather │ │AudioVisualizer│ │
│  │   模块       │ │  模块  │ │  模块  │ │    模块       │ │
│  └──────────────┘ └────────┘ └────────┘ └──────────────┘ │
│  ┌──────────────┐                                        │
│  │ 控制面板       │ 下一张 / 更新天气 / 错误提示          │
│  └──────────────┘                                        │
└──────────────────────────────────────────────────────────┘
        │                 │             │
        └─────────────────┴─────────────┘
                    Pinia Store（全局状态）
        │                 │             │
   Mitt 事件总线        Vue Router     Axios（天气）
```

- 各模块以 `<div>` 层叠加在同一视口，通过 `z-index` 分层（背景 0、时钟 1、控制面板 999）
- 模块通过 `defineExpose` 暴露 `init()` / `destroy()` / `handleClickNext()`，由 App.vue 统一调度
- 所有配置状态集中在 Pinia，模块通过 `computed` 响应式读取，属性变化靠 `watch` 驱动

### 4.2 数据流（生产环境）

```
Wallpaper Engine 属性面板
        │ window.wallpaperPropertyListener.applyUserProperties()
        ▼
App.vue（更新 store，调用模块 init/destroy）
        ├──▶ Pinia Store（bgSet / weatherSet ...）
        └──▶ 模块内部 watch（backgroundType、wallpaperSource、onlineCategory ...）
                ▼
          模块视图更新（图片/视频/CSS 动画/Canvas）
```

---

## 5. 模块详解

### 5.1 背景模块（核心）

**文件**: [src/modules/background/index.vue](file:///c:/Users/YangHai/Desktop/桌面文件/Code/simpleWebLiveWallpaper/src/modules/background/index.vue)

背景模块是整个壁纸最复杂的部分，承担三类渲染 + 在线壁纸的获取、缓存、状态管理。

#### 5.1.1 三层图片架构

幻灯片模式下使用 **3 个 `<img>` 图层**：

| 图层 | 变量 | 层级 | 角色 |
|------|------|------|------|
| preRef | `prevSrc` | z-index 2 | 承载**旧图**（滑出/淡出的一方） |
| nextRef | `nextSrc` | z-index 1 | 承载**新图**（滑入/淡入的一方） |
| currentRef | `currentSrc` | 默认基底 | 常驻**当前图**（动画结束后显示它） |

对应的**数据层**变量（非响应式）：
- `preBackSrc`：当前旧图地址
- `nextBackSrc`：即将切换的新图地址

切换流程：数据层更新 → 视图层 `prevSrc/nextSrc/currentSrc` 同步 → 播放动画 → `transitionend` 后由 `onTransitionEnd()` 统一清理样式，并把 `currentRef` 恢复为可见基底。

#### 5.1.2 动画体系

**统一入口 `handler()`**：

1. 取消正在进行的动画（`switchTimer`）、`transitionend` 监听（`switchCleanup`），重置样式
2. 若 `currentSrc` 为空（首次），执行**黑暗淡入**：`currentRef` 从 opacity 0 → 1
3. 否则 `nextTick` 后调用 `chooseAnimation(switchAnimation)` 派发动画

**8 种动画**（`DURATION = 1.5s`，全部基于 CSS transition）：

| 动画 | 实现要点 |
|------|----------|
| fade 淡入淡出 | 旧图 opacity → 0 |
| slideLeft 左滑 | 旧图 translateX(-100%)，新图从 translateX(100%) 归位 |
| slideUp 上滑 | 旧图 translateY(-100%)，新图从 translateY(100%) 归位 |
| cover 覆盖 | 旧图不动，新图从右侧滑入（zIndex 3） |
| wipe 圆形展开 | 新图 clip-path 从 circle(0%) 展开到 circle(100%)（zIndex 3） |
| zoomOut 缩放淡出 | 旧图 scale(1.15) + opacity 0 |
| focus 对焦 | 旧图瞬隐，新图从 blur(8px) 渐清晰 |
| random 随机 | 从 fade/slideLeft/slideUp/zoomOut/focus/cover/wipe 随机选一 |

动画结束统一走 `onTransitionEnd()`：清样式、`preRef/nextRef` opacity 0、`currentRef` opacity 1、**解锁在线切换**（`onlineSwitching = false`、`onlineLoading = false`）。

#### 5.1.3 幻灯片轮播

- `initSlide()`：延迟 100ms 后首次切换，随后 `setInterval` 按 `duration` 轮播
- `switchBackgroundImage()`：核心切换入口
  - **首次**（`firstIn`）→ 检查 localStorage 缓存，`duration` 内则恢复上次壁纸，否则重新获取
  - **非首次** → 直接获取新壁纸
- `getWallpaperFilePath()`：
  - 在线来源 → `onlineSwitch()`
  - 生产环境 → `window.wallpaperRequestRandomFileForProperty('fileDirectory')` 随机取本地文件
  - 开发环境 → 从 `samples/backgroundImages` 随机取一张

#### 5.1.4 在线壁纸（重点）

**请求地址构建 `buildOnlineApiUrl(jsonMode)`**：

```
https://wp.upx8.com/api.php?
    category=xxx          # 分类（12 类，来自 ONLINE_CATEGORY_CONFIG）
  | content=xxx           # 关键词搜索（custom 分类时用用户输入）
    resolution=1920x1080  # 尺寸（用户选择）
  | format=json           # JSON 模式（获取真实图片地址，可缓存）
    _=时间戳              # 防浏览器缓存，保证每次新图
```

**分类配置表 `ONLINE_CATEGORY_CONFIG`**：random（综合随机）、nature/anime/game/animal/city/abstract/space/car/girl/sport（10 分类）、custom（关键词搜索）。

**获取流程 `onlineSwitch()`**：

1. 防重入锁 `onlineSwitching`（手动点击与定时器不能重叠）
2. 清错误提示 → `onlineLoading = true`（按钮变「获取中」并禁用）
3. **优先 JSON 模式** `fetchOnlineWallpaperUrl()` 拿真实图片地址（可缓存）；失败自动降级为 302 直链 `getOnlineWallpaperUrl()`
4. `nextRef` 隐藏后设置新地址（避免加载完成瞬间闪现旧图）
5. `waitForImageLoad()`（10s 超时）等待图片真正加载完，避免过渡动画中出现空白
6. 成功 → 真实地址写入 localStorage 缓存 → 调 `handler()` 播放用户选择的动画
7. 失败/超时 → 回滚数据层（保持当前图）→ 显示错误提示 3 秒（不阻塞下次点击）
8. 动画结束 → 解锁，`onlineLoading = false`

**竞态防护**：
- 加载期间切出在线来源 → 放弃本次切换，回滚状态
- 关键词输入 → 300ms 防抖后才重新获取，避免逐字请求

**缓存机制**（与本地壁纸共用）：

- 键名 `wallpaperFileInfo`：`{ filePath, time }` 存于 localStorage
- 在线壁纸存**真实图片地址**（JSON 模式拿到），因此刷新后可恢复同一张
- 恢复条件：距上次保存时间 < `duration`；超时则重新获取新图

**加载状态管理**（Pinia `bgSet`）：
- `onlineLoading`：请求/加载中为 true，控制按钮禁用与文案
- `onlineError`：错误提示文本（「获取超时，请检查网络后重试」/「获取失败，请重试」），3 秒后清空

#### 5.1.5 视频模式

- `initPlayer()`：动态创建 `<video>`，loop 循环、object-fit cover 全屏
- `destroyPlayer()`：暂停、移除 src、卸载 DOM
- 监听 `videoFilePath` / `videoVolume` 实时更新

#### 5.1.6 外部接口与监听

| 接口 | 说明 |
|------|------|
| `init()` | 按背景类型初始化（slide → initSlide） |
| `destroy()` | 销毁幻灯片与播放器 |
| `handleClickNext()` | 手动切下一张；在线加载中直接 return（防重复请求） |

`onMounted` 中 watch：`backgroundType`、`duration`、`fileDirectory`、`wallpaperSource`、`onlineCategory`、`onlineResolution`、`onlineKeyword`（防抖）、`videoFilePath`、`videoVolume`、`switchAnimation`。

**关键函数速查**：

| 函数 | 说明 |
|------|------|
| `handler()` | 统一动画入口（清理→首次淡入→派发动画） |
| `onTransitionEnd()` | 动画结束清理 + 解锁 |
| `chooseAnimation(value)` | 动画名 → 动画函数派发 |
| `switchBackgroundImage()` | 幻灯片切换主入口（缓存/获取） |
| `onlineSwitch()` | 在线壁纸获取 + 状态管理 |
| `buildOnlineApiUrl(jsonMode)` | 拼接 upx8 请求地址 |
| `fetchOnlineWallpaperUrl()` | JSON 模式拿真实地址（失败返回 null） |
| `preloadImage(src)` | 图片预加载 Promise |
| `waitForImageLoad(el, 10s)` | 等待图片元素加载完成 |
| `saveWallpaperFileInfo / getWallpaperFileInfo` | localStorage 缓存读写 |
| `initSlide() / destroySlide()` | 轮播启动/销毁 |

---

### 5.2 时钟模块

**文件**: [src/modules/clock/index.vue](file:///c:/Users/YangHai/Desktop/桌面文件/Code/simpleWebLiveWallpaper/src/modules/clock/index.vue)

- 大字体数字时钟，显示时:分:秒、日期、星期
- 使用自定义字体 `digital.ttf`，冒号每秒闪烁
- `init()` 每秒更新一次时间，`destroy()` 停止
- 多语言星期/月份通过 `translate/clock.js` 映射

### 5.3 天气模块

**文件**: [src/modules/weather/index.vue](file:///c:/Users/YangHai/Desktop/桌面文件/Code/simpleWebLiveWallpaper/src/modules/weather/index.vue)

- 通过**高德地图 Web 服务 API**（需用户自备 Key）获取实时天气，显示温度、湿度、天气图标
- 城市通过 adcode 指定（`weatherSet.cityCode`），`assets/adCodeMap.js` 提供城市名 → adcode 映射
- **下雨特效**：天气为雨时自动渲染雨滴动画
- 暴露 `getWeather()` 供「更新天气」按钮调用

### 5.4 音频可视化模块

**文件**: [src/modules/audioVisualizer/index.vue](file:///c:/Users/YangHai/Desktop/桌面文件/Code/simpleWebLiveWallpaper/src/modules/audioVisualizer/index.vue)

- 读取 Wallpaper Engine 音频频谱数据，驱动**条形**（enableBar）与**圆形**（enableCircle）可视化
- 可显示 FPS（showFPS）
- 由 `audioVisualizer` 布尔开关统一启停

---

## 6. 核心服务层

### 6.1 Pinia 全局状态

**文件**: [src/pinia/index.js](file:///c:/Users/YangHai/Desktop/桌面文件/Code/simpleWebLiveWallpaper/src/pinia/index.js)

| Store | 字段 | 说明 |
|-------|------|------|
| `bgSet` | `showBackground` | 是否显示背景 |
| | `backgroundType` | static / slide / video |
| | `wallpaperSource` | local / online |
| | `onlineCategory` | 在线分类（12 类） |
| | `onlineResolution` | 在线尺寸（如 2560x1440） |
| | `onlineKeyword` | 关键词搜索内容 |
| | `onlineLoading` | 在线获取中状态（控制按钮） |
| | `onlineError` | 在线错误提示文本 |
| | `filePath / videoFilePath / videoVolume / duration / switchAnimation` | 各类背景配置 |
| `clockSet` | `showClock` | 时钟开关 |
| `weatherSet` | `showWeather / cityCode / apiKey` | 天气配置 |
| `visSet` | `audioVisualizer / enableBar / enableCircle / showFPS` | 可视化配置 |
| 顶层 | `fpsLimit` | WE 传入的帧率上限 |

### 6.2 Mitt 事件总线

**文件**: [src/utils/mitt.js](file:///c:/Users/YangHai/Desktop/桌面文件/Code/simpleWebLiveWallpaper/src/utils/mitt.js)

- 模块间解耦通信；目前主要用于 `windowResize` 事件广播

### 6.3 Vue Router

- 提供 HomeView / AboutView，壁纸主界面不依赖路由

---

## 7. 在线壁纸 API 说明

**接口**：upx8 壁纸 API v2.0（`https://wp.upx8.com/api.php`）

- 免费、无需 Key、支持 CORS
- 双数据源自动切换 + 必应兜底，7×24 可用
- **分类模式**：`category=nature|anime|game|animal|city|abstract|space|car|girl|sport`
- **关键词模式**：`content=关键词`（自定义搜索）
- **尺寸模式**：`resolution=1920x1080` 等（免费源按原图返回，尺寸仅作参考）
- **JSON 模式**：`format=json` → `{ data: { url: "真实图片地址" } }`，用于缓存真实 URL
- **直链模式**：不加 format → 302 重定向到真实图片

限流约 60 次/分钟，对壁纸轮播场景足够。

---

## 8. Wallpaper Engine 集成

### 8.1 属性面板（public/project.json）

- `general.properties` 定义全部配置项（21 个），通过 `order` 控制显示顺序、`index` 保证唯一
- 支持**条件显示**（`condition`）：如「在线壁纸分类」仅在 幻灯片 + 在线来源 时出现
- 多语言：`general.localization` 提供 `zh-chs` / `en-us` 两套文案
- 属性值通过 `window.wallpaperPropertyListener.applyUserProperties()` 回传

### 8.2 属性监听（App.vue）

- `applyUserProperties(properties)`：逐属性写入 store 并调用对应模块 init/destroy
- 输入类属性（picDuration/cityCode/apiKey）做了 **1s 防抖**
- `applyGeneralProperties`：接收 WE 帧率限制（fpsLimit）

### 8.3 本地文件读取

- 静态图/视频路径：`file:///` 前缀拼接
- 幻灯片随机取图：`window.wallpaperRequestRandomFileForProperty('fileDirectory', callback)`

### 8.4 控制面板（App.vue）

- 「下一张」：仅幻灯片模式显示；在线获取中禁用并显示「获取中」
- 「更新天气」：仅显示天气时显示，调用 `weatherModule.getWeather()`
- 错误提示：`onlineError` 非空时在按钮下方显示红色文本

---

## 9. 开发与生产环境

### 9.1 开发模式（`npm run dev`）

- 不依赖 Wallpaper Engine，App.vue 硬编码预设配置（在线壁纸分类 random、江阴市天气 Key 等）
- 本地图片从 `samples/backgroundImages.js` 随机读取
- 支持热更新调试

### 9.2 生产构建（`npm run build`）

- `vite.config.js` 中 `outDir` 指向 Wallpaper Engine 项目目录
  `D:/SteamLibrary/steamapps/common/wallpaper_engine/projects/myprojects/simpleweblivewal/`
- `emptyOutDir: true` 构建时清空旧产物
- 构建后 `public/`（含 project.json、preview.jpg）自动复制到输出目录

### 9.3 环境变量

- `.env.dev` / `.env.prod` 区分模式；构建通过 `vite build --mode prod`
