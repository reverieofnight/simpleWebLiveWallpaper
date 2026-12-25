import translate from '@/translate/clock';

const pad2 = (value) => String(value).padStart(2, '0');

function formatHour(value, padZero) {
  if (padZero) {
    return pad2(value);
  }
  return value < 10 ? ' ' + value : String(value);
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
      period = hour24 < 12 ? 'AM' : 'PM';
    }
  } else {
    hour = formatHour(hour24, settings.clockPadZero);
  }

  return {
    hour,
    minute: pad2(now.minute()),
    second: pad2(now.second()),
    period,
    dateLine,
    yearLine,
  };
}
