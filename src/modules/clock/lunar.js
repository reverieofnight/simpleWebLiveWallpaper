// 农历数据表（1900-2100），低 4 位为闰月月份，0x10000 位为闰月天数，其余位为 1~12 月天数
const LUNAR_INFO = [
  0x04bd8,0x04ae0,0x0a570,0x054d5,0x0d260,0x0d950,0x16554,0x056a0,0x09ad0,0x055d2,
  0x04ae0,0x0a5b6,0x0a4d0,0x0d250,0x1d255,0x0b540,0x0d6a0,0x0ada2,0x095b0,0x14977,
  0x04970,0x0a4b0,0x0b4b5,0x06a50,0x06d40,0x1ab54,0x02b60,0x09570,0x052f2,0x04970,
  0x06566,0x0d4a0,0x0ea50,0x16a95,0x05ad0,0x02b60,0x186e3,0x092e0,0x1c8d7,0x0c950,
  0x0d4a0,0x1d8a6,0x0b550,0x056a0,0x1a5b4,0x025d0,0x092d0,0x0d2b2,0x0a950,0x0b557,
  0x06ca0,0x0b550,0x15355,0x04da0,0x0a5b0,0x14573,0x052b0,0x0a9a8,0x0e950,0x06aa0,
  0x0aea6,0x0ab50,0x04b60,0x0aae4,0x0a570,0x05260,0x0f263,0x0d950,0x05b57,0x056a0,
  0x096d0,0x04dd5,0x04ad0,0x0a4d0,0x0d4d4,0x0d250,0x0d558,0x0b540,0x0b6a0,0x195a6,
  0x095b0,0x049b0,0x0a974,0x0a4b0,0x0b27a,0x06a50,0x06d40,0x0af46,0x0ab60,0x09570,
  0x04af5,0x04970,0x064b0,0x074a3,0x0ea50,0x06b58,0x05ac0,0x0ab60,0x096d5,0x092e0,
  0x0c960,0x0d954,0x0d4a0,0x0da50,0x07552,0x056a0,0x0abb7,0x025d0,0x092d0,0x0cab5,
  0x0a950,0x0b4a0,0x0baa4,0x0ad50,0x055d9,0x04ba0,0x0a5b0,0x15176,0x052b0,0x0a930,
  0x07954,0x06aa0,0x0ad50,0x05b52,0x04b60,0x0a6e6,0x0a4e0,0x0d260,0x0ea65,0x0d530,
  0x05aa0,0x076a3,0x096d0,0x04afb,0x04ad0,0x0a4d0,0x1d0b6,0x0d250,0x0d520,0x0dd45,
  0x0b5a0,0x056d0,0x055b2,0x049b0,0x0a577,0x0a4b0,0x0aa50,0x1b255,0x06d20,0x0ada0,
  0x14b63,0x09370,0x049f8,0x04970,0x064b0,0x168a6,0x0ea50,0x06b20,0x1a6c4,0x0aae0,
  0x092e0,0x0d2e3,0x0c960,0x0d557,0x0d4a0,0x0da50,0x05d55,0x056a0,0x0a6d0,0x055d4,
  0x052d0,0x0a9b8,0x0a950,0x0b4a0,0x0b6a6,0x0ad50,0x055a0,0x0aba4,0x0a5b0,0x052b0,
  0x0b273,0x06930,0x07337,0x06aa0,0x0ad50,0x14b55,0x04b60,0x0a570,0x054e4,0x0d260,
  0x0e968,0x0d520,0x0daa0,0x16aa6,0x056d0,0x04ae0,0x0a9d4,0x0a4d0,0x0d150,0x0f252,
  0x0d520,
];

const LUNAR_MIN_YEAR = 1900;
const LUNAR_MAX_YEAR = 2100;
const LUNAR_BASE_UTC = Date.UTC(1900, 0, 31);
const DAY_MS = 86400000;

const LUNAR_MONTH_NAMES = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊'];

function leapMonth(year) {
  return LUNAR_INFO[year - LUNAR_MIN_YEAR] & 0xf;
}

function leapDays(year) {
  if (!leapMonth(year)) {
    return 0;
  }
  return (LUNAR_INFO[year - LUNAR_MIN_YEAR] & 0x10000) ? 30 : 29;
}

function monthDays(year, month) {
  return (LUNAR_INFO[year - LUNAR_MIN_YEAR] & (0x10000 >> month)) ? 30 : 29;
}

function lunarYearDays(year) {
  let total = 0;
  for (let month = 1; month <= 12; month++) {
    total += monthDays(year, month);
  }
  return total + leapDays(year);
}

function getLunarMonthName(month, isLeap) {
  return `${isLeap ? '闰' : ''}${LUNAR_MONTH_NAMES[month - 1]}月`;
}

function getLunarDayName(day) {
  if (day === 10) {
    return '初十';
  }
  if (day === 20) {
    return '二十';
  }
  if (day === 30) {
    return '三十';
  }
  const digits = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  const prefix = day < 10 ? '初' : (day < 20 ? '十' : '廿');
  return prefix + digits[day % 10];
}

function lunarToSolarDate(lunarYear, month, day) {
  if (lunarYear < LUNAR_MIN_YEAR || lunarYear > LUNAR_MAX_YEAR || month < 1 || month > 12) {
    return null;
  }
  if (day < 1 || day > monthDays(lunarYear, month)) {
    return null;
  }
  let offset = 0;
  for (let y = LUNAR_MIN_YEAR; y < lunarYear; y++) {
    offset += lunarYearDays(y);
  }
  const leap = leapMonth(lunarYear);
  for (let m = 1; m < month; m++) {
    offset += monthDays(lunarYear, m);
    if (m === leap) {
      offset += leapDays(lunarYear);
    }
  }
  offset += day - 1;
  const date = new Date(LUNAR_BASE_UTC + offset * DAY_MS);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

export function solarToLunar(year, month, day) {
  if (year < LUNAR_MIN_YEAR || year > LUNAR_MAX_YEAR) {
    return null;
  }
  let offset = Math.floor((Date.UTC(year, month - 1, day) - LUNAR_BASE_UTC) / DAY_MS);
  let lunarYear = LUNAR_MIN_YEAR;
  while (lunarYear <= LUNAR_MAX_YEAR) {
    const days = lunarYearDays(lunarYear);
    if (offset < days) {
      break;
    }
    offset -= days;
    lunarYear++;
  }
  if (lunarYear > LUNAR_MAX_YEAR) {
    return null;
  }

  const leap = leapMonth(lunarYear);
  for (let m = 1; m <= 12; m++) {
    let days = monthDays(lunarYear, m);
    if (offset < days) {
      return { year: lunarYear, month: m, day: offset + 1, isLeap: false };
    }
    offset -= days;
    if (m === leap) {
      days = leapDays(lunarYear);
      if (offset < days) {
        return { year: lunarYear, month: m, day: offset + 1, isLeap: true };
      }
      offset -= days;
    }
  }
  return null;
}

// 二十四节气
const SOLAR_TERMS = [
  '小寒', '大寒', '立春', '雨水', '惊蛰', '春分', '清明', '谷雨',
  '立夏', '小满', '芒种', '夏至', '小暑', '大暑', '立秋', '处暑',
  '白露', '秋分', '寒露', '霜降', '立冬', '小雪', '大雪', '冬至',
];

// 20 世纪 C 值（顺序同 SOLAR_TERMS）
const SOLAR_TERM_C_20 = [
  6.11, 20.84, 4.6295, 19.4599, 6.3826, 21.4155, 5.59, 20.888,
  6.318, 21.86, 6.5, 22.2, 7.928, 23.65, 8.35, 23.95,
  8.44, 23.822, 9.098, 24.218, 8.218, 23.08, 7.9, 22.6,
];

// 21 世纪 C 值
const SOLAR_TERM_C_21 = [
  5.4055, 20.12, 3.87, 18.73, 5.63, 20.646, 4.81, 20.1,
  5.52, 21.04, 5.678, 21.37, 7.108, 22.83, 7.5, 23.13,
  7.646, 23.042, 8.318, 23.438, 7.438, 22.36, 7.18, 21.94,
];

const SOLAR_TERM_OFFSETS = {
  雨水: { 2026: -1 },
  冬至: { 1918: -1, 2021: -1 },
  小寒: { 1982: 1, 2019: -1 },
  大寒: { 2082: 1 },
  春分: { 2084: 1 },
  小满: { 2008: 1 },
  芒种: { 1902: 1 },
  夏至: { 1928: 1 },
  小暑: { 1925: 1, 2016: 1 },
  大暑: { 1922: 1 },
  立秋: { 2002: 1 },
  白露: { 1927: 1 },
  秋分: { 1942: 1 },
  霜降: { 2089: 1 },
  立冬: { 2089: 1 },
  小雪: { 1978: 1 },
  大雪: { 1954: 1 },
};

function getSolarTermDay(year, index) {
  if (year < 1901 || year > 2100) {
    return 0;
  }
  const centuryValues = year <= 2000 ? SOLAR_TERM_C_20 : SOLAR_TERM_C_21;
  const name = SOLAR_TERMS[index];
  let y = year % 100;
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  // 小寒、大寒、立春、雨水在 3 月 1 日前，闰年需按上一年计算闰年数
  if (isLeap && index <= 3) {
    y -= 1;
  }
  let day = Math.floor(y * 0.2422 + centuryValues[index]) - Math.floor(y / 4);
  const offset = SOLAR_TERM_OFFSETS[name];
  if (offset && offset[year]) {
    day += offset[year];
  }
  return day;
}

export function getSolarTerm(year, month, day) {
  const start = (month - 1) * 2;
  for (let i = start; i < start + 2; i++) {
    if (getSolarTermDay(year, i) === day) {
      return SOLAR_TERMS[i];
    }
  }
  return '';
}

const SOLAR_FESTIVALS = {
  '1-1': '元旦',
  '2-14': '情人节',
  '3-8': '妇女节',
  '3-12': '植树节',
  '5-1': '劳动节',
  '5-4': '青年节',
  '6-1': '儿童节',
  '7-1': '建党节',
  '8-1': '建军节',
  '9-10': '教师节',
  '10-1': '国庆节',
  '12-25': '圣诞节',
};

const LUNAR_FESTIVALS = {
  '1-1': '春节',
  '1-15': '元宵节',
  '5-5': '端午节',
  '7-7': '七夕节',
  '8-15': '中秋节',
  '9-9': '重阳节',
  '12-8': '腊八节',
  '12-23': '小年',
};

// 节日倒计时数据定义：solar 为阳历固定日期，term 为节气，lunar 为农历日期
const FESTIVAL_DEFS = {
  newYear: { name: '元旦', type: 'solar', month: 1, day: 1 },
  springFestival: { name: '春节', type: 'lunar', month: 1, day: 1 },
  lantern: { name: '元宵节', type: 'lunar', month: 1, day: 15 },
  qingming: { name: '清明节', type: 'term', term: '清明' },
  laborDay: { name: '劳动节', type: 'solar', month: 5, day: 1 },
  dragonBoat: { name: '端午节', type: 'lunar', month: 5, day: 5 },
  qixi: { name: '七夕节', type: 'lunar', month: 7, day: 7 },
  midAutumn: { name: '中秋节', type: 'lunar', month: 8, day: 15 },
  chongYang: { name: '重阳节', type: 'lunar', month: 9, day: 9 },
  laba: { name: '腊八节', type: 'lunar', month: 12, day: 8 },
  newYearEve: { name: '除夕', type: 'lunar', month: 12, day: 'last' },
  nationalDay: { name: '国庆节', type: 'solar', month: 10, day: 1 },
};

function getNextFestivalForDef(def, year, month, day, todayKey) {
  let best = null;
  const consider = (candidate) => {
    if (!candidate) {
      return;
    }
    const key = candidate.year * 10000 + candidate.month * 100 + candidate.day;
    if (key >= todayKey && (!best || key < best.key)) {
      best = { ...candidate, key };
    }
  };
  if (def.type === 'lunar') {
    const lunarToday = solarToLunar(year, month, day);
    if (!lunarToday) {
      return null;
    }
    for (let offset = 0; offset <= 2; offset++) {
      const lunarYear = lunarToday.year + offset;
      if (lunarYear > LUNAR_MAX_YEAR) {
        break;
      }
      const lunarDay = def.day === 'last' ? monthDays(lunarYear, def.month) : def.day;
      consider(lunarToSolarDate(lunarYear, def.month, lunarDay));
    }
  } else {
    for (let offset = 0; offset <= 1; offset++) {
      const targetYear = year + offset;
      if (def.type === 'term') {
        const termIndex = SOLAR_TERMS.indexOf(def.term);
        const termMonth = Math.floor(termIndex / 2) + 1;
        const termDay = getSolarTermDay(targetYear, termIndex);
        if (termDay) {
          consider({ year: targetYear, month: termMonth, day: termDay });
        }
      } else {
        consider({ year: targetYear, month: def.month, day: def.day });
      }
    }
  }
  if (!best) {
    return null;
  }
  return { name: def.name, year: best.year, month: best.month, day: best.day };
}

// 计算从 today 开始的下一个节日；id 为 auto 时返回最近的下一个节日
export function getNextFestival(id, year, month, day) {
  const todayKey = year * 10000 + month * 100 + day;
  if (id === 'auto') {
    let nearest = null;
    let nearestKey = Infinity;
    Object.values(FESTIVAL_DEFS).forEach((def) => {
      const next = getNextFestivalForDef(def, year, month, day, todayKey);
      if (!next) {
        return;
      }
      const key = next.year * 10000 + next.month * 100 + next.day;
      if (key < nearestKey) {
        nearest = next;
        nearestKey = key;
      }
    });
    return nearest;
  }
  const def = FESTIVAL_DEFS[id];
  if (!def) {
    return null;
  }
  return getNextFestivalForDef(def, year, month, day, todayKey);
}

// 返回农历信息行，例如“冬月初六 冬至”
export function getLunarLine(year, month, day) {
  const lunar = solarToLunar(year, month, day);
  const parts = [];
  if (lunar) {
    parts.push(`${getLunarMonthName(lunar.month, lunar.isLeap)}${getLunarDayName(lunar.day)}`);
  }
  const labels = [];
  const solarFestival = SOLAR_FESTIVALS[`${month}-${day}`];
  if (solarFestival) {
    labels.push(solarFestival);
  }
  if (lunar && !lunar.isLeap) {
    let lunarFestival = LUNAR_FESTIVALS[`${lunar.month}-${lunar.day}`] || '';
    if (!lunarFestival && lunar.month === 12 && lunar.day === monthDays(lunar.year, 12)) {
      lunarFestival = '除夕';
    }
    if (lunarFestival && lunarFestival !== solarFestival) {
      labels.push(lunarFestival);
    }
  }
  const term = getSolarTerm(year, month, day);
  if (term && !labels.includes(term)) {
    labels.push(term);
  }
  return [...parts, ...labels].join(' ');
}
