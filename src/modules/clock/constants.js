// 时钟默认配置，供 store、属性监听与时钟组件共用
export const CLOCK_DEFAULTS = {
  showClock:false,
  clockHourFormat:'24',
  clockShowSeconds:true,
  clockDateFormat:'en',
  clockShowDate:true,
  clockShowYear:true,
  clockShowWeekday:true,
  clockDateStyle:'text',
  clockColonStyle:'blink',
  clockShowPeriod:true,
  clockPadZero:true,
  clockOpacity:100,
  clockFont:'digital',
  clockFontSize:100,
}

// showClock 需要控制模块初始化和销毁，单独处理；其余属性与 store 字段同名，可直接映射
export const CLOCK_PROPERTY_KEYS = Object.keys(CLOCK_DEFAULTS).filter((key) => key !== 'showClock')

export const CLOCK_FONT_FAMILIES = {
  digital: "'digital'",
  sans: "'Microsoft YaHei', 'Segoe UI', sans-serif",
  serif: "'SimSun', 'Georgia', serif",
  mono: "'Consolas', 'Courier New', monospace",
}

export const CLOCK_FONT_SIZE_MIN = 50
export const CLOCK_FONT_SIZE_MAX = 200
