import translate from '@/translate/clock';
import { getLunarLine, getNextFestival } from './lunar';

const pad2 = (value) => String(value).padStart(2, '0');

function formatHour(value, padZero) {
  if (padZero) {
    return pad2(value);
  }
  return value < 10 ? ' ' + value : String(value);
}

function parseDateInput(raw) {
  const match = String(raw || '').trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return { year, month, day };
}

// 生成纪念日/倒计时信息行，支持自定义日期与节日倒计时
export function formatCountdown(now, settings) {
  if (!settings.clockShowCountdown) {
    return '';
  }
  const mode = settings.clockCountdownMode === 'festival' ? 'festival' : 'custom';
  let name = '';
  let target = null;
  if (mode === 'festival') {
    const festival = getNextFestival(settings.clockCountdownFestival, now.year(), now.month() + 1, now.date());
    if (!festival) {
      return '';
    }
    name = festival.name;
    target = festival;
  } else {
    target = parseDateInput(settings.clockCountdownDate);
    if (!target) {
      return '';
    }
    name = String(settings.clockCountdownName || '').trim().slice(0, 20) || '目标日';
  }
  const todayUtc = Date.UTC(now.year(), now.month(), now.date());
  const targetUtc = Date.UTC(target.year, target.month - 1, target.day);
  const diff = Math.round((targetUtc - todayUtc) / 86400000);
  if (diff > 0) {
    return `距${name}还有 ${diff} 天`;
  }
  if (diff === 0) {
    return `今天是${name}`;
  }
  return `${name}已过 ${Math.abs(diff)} 天`;
}

// 根据当前时间和配置生成时钟显示数据，不依赖组件状态，便于单独验证
export function formatClock(now, settings) {
  const year = String(now.year());
  const monthNum = now.month() + 1;
  const dayNum = now.date();
  const month = pad2(monthNum);
  const day = pad2(dayNum);
  const isZh = settings.clockDateFormat === 'zh';
  const style = settings.clockDateStyle;
  const weekday = isZh ? translate.weekday.zh[now.day()] : translate.weekday.en[now.day()];

  // 文字/月日样式下年份独立成行，完整/数字样式下年份可并入日期行
  const inlineYear = settings.clockShowDate && settings.clockShowYear && (style === 'full' || style === 'numeric');
  let datePart = '';
  if (settings.clockShowDate) {
    switch (style) {
      case 'full':
        if (isZh) {
          datePart = inlineYear ? `${year}年${monthNum}月${dayNum}日` : `${monthNum}月${dayNum}日`;
        } else {
          datePart = inlineYear ? `${translate.month.en[month]}, ${day}, ${year}` : `${translate.month.en[month]}, ${day}`;
        }
        break;
      case 'numeric':
        datePart = inlineYear ? `${year}-${month}-${day}` : `${month}-${day}`;
        break;
      case 'monthDay':
        datePart = `${month}/${day}`;
        break;
      default:
        datePart = isZh ? `${monthNum}月${dayNum}日` : `${translate.month.en[month]}, ${day}`;
    }
  }

  const dateParts = [];
  if (datePart) {
    dateParts.push(datePart);
  }
  if (settings.clockShowWeekday) {
    dateParts.push(weekday);
  }
  const dateLine = dateParts.join(isZh ? ' ' : ', ');
  const yearLine = settings.clockShowYear && !inlineYear ? (isZh ? `${year}年` : year) : '';

  const hour24 = now.hour();
  let hour = '';
  let period = '';
  if (settings.clockHourFormat === '12') {
    const hour12 = hour24 % 12 || 12;
    hour = formatHour(hour12, settings.clockPadZero);
    if (settings.clockShowPeriod) {
      const isPm = hour24 >= 12;
      if (settings.clockPeriodStyle === 'lower') {
        period = isPm ? 'pm' : 'am';
      } else if (settings.clockPeriodStyle === 'zh') {
        period = isPm ? '下午' : '上午';
      } else {
        period = isPm ? 'PM' : 'AM';
      }
    }
  } else {
    hour = formatHour(hour24, settings.clockPadZero);
  }

  const lunarLine = settings.clockShowLunar ? getLunarLine(Number(year), monthNum, dayNum) : '';
  const countdownLine = formatCountdown(now, settings);

  return {
    hour,
    minute: pad2(now.minute()),
    second: pad2(now.second()),
    period,
    dateLine,
    yearLine,
    lunarLine,
    countdownLine,
  };
}
