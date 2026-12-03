import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';

dayjs.extend(utc);
dayjs.extend(timezone);

export function calendarWindow(zone: string, days = 1, now = new Date()) {
  const start = dayjs(now).tz(zone).startOf('day');
  const endDate = dayjs(start.format('YYYY-MM-DD')).add(days, 'day').format('YYYY-MM-DD');
  const end = dayjs.tz(`${endDate}T00:00:00`, zone).subtract(1, 'millisecond');
  return { from: start.toISOString(), to: end.toISOString() };
}

export function calendarWeekWindow(zone: string, now = new Date()) {
  const local = dayjs(now).tz(zone);
  const monday = local.subtract((local.day() + 6) % 7, 'day').format('YYYY-MM-DD');
  return calendarWindow(zone, 7, dayjs.tz(`${monday}T12:00:00`, zone).toDate());
}
