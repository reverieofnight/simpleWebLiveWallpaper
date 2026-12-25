// 时钟默认配置，供 store、属性监听与时钟组件共用
export const CLOCK_DEFAULTS = {
  showClock:true,
  clockHourFormat:'24',
  clockShowSeconds:true,
  clockDateFormat:'zh',
  clockShowDate:true,
  clockShowYear:false,
  clockShowWeekday:true,
  clockDateStyle:'text',
  clockShowLunar:true,
  clockShowCountdown:false,
  clockCountdownMode:'festival',
  clockCountdownFestival:'auto',
  clockCountdownName:'元旦',
  clockCountdownDate:'2027-01-01',
  clockColonStyle:'blink',
  clockShowPeriod:true,
  clockPadZero:true,
  clockOpacity:100,
  clockFont:'bahnschrift',
  clockFontWeight:'regular',
  clockFontSize:100,
  clockExtraFontSize:100,
  clockExtraOpacity:100,
  clockAutoColor:false,
  clockColor:'1 1 1',
  clockTextShadow:true,
  clockTextShadowStrength:50,
  clockNightDim:false,
  clockNightDimStart:'23:00',
  clockNightDimEnd:'07:00',
  clockNightDimOpacity:40,
  clockAntiBurnIn:true,
  clockDigitAnimation:false,
  clockOffsetX:0,
  clockOffsetY:0,
  clockPeriodStyle:'upper',
  clockHourlyEffect:true,
}

// showClock 需要控制模块初始化和销毁，单独处理；其余属性与 store 字段同名，可直接映射
export const CLOCK_PROPERTY_KEYS = Object.keys(CLOCK_DEFAULTS).filter((key) => key !== 'showClock')

export const CLOCK_FONT_FAMILIES = {
  bahnschrift: "'Bahnschrift', 'Microsoft YaHei', sans-serif",
  digital: "'digital', 'Microsoft YaHei', sans-serif",
  sans: "'Microsoft YaHei', 'Segoe UI', sans-serif",
  kaiti: "'KaiTi', 'STKaiti', 'KaiTi_GB2312', serif",
  cascadiaMono: "'Cascadia Mono', 'Cascadia Code', Consolas, monospace",
};
//微软雅黑在细体字重下优先使用独立的 Light 字体族
export const CLOCK_YAHEI_LIGHT_FAMILY = "'Microsoft YaHei Light', 'Microsoft YaHei UI Light', 'Microsoft YaHei', sans-serif";

export const CLOCK_FONT_SIZE_MIN = 50
export const CLOCK_FONT_SIZE_MAX = 200
