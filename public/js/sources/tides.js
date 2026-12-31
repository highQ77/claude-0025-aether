// 潮汐預報：撈取、下次乾滿潮與潮高推估
import { DAY, clock, dateOf, fetchRecords, shortDate, today } from '/js/common.js';

export const TOWN = '沿海鄉鎮';
export const signed = (cm) => (cm > 0 ? `+${cm}` : String(cm).replace('-', '−'));

function parse(records) {
  return records.TideForecasts.map(({ Location: loc }) => {
    const [, type = TOWN, name] =
      loc.LocationName.match(/^(漁港|海水浴場|海釣|潛點|衝浪)?(.+)$/);
    // 原始資料的日期沒有依序排列
    const days = loc.TimePeriods.Daily.toSorted((a, b) => a.Date.localeCompare(b.Date));
    const events = days.flatMap((day) => day.Time)
      .map((t) => ({
        time: Date.parse(t.DateTime),
        high: t.Tide === '滿潮',
        tide: t.Tide,
        height: Number(t.TideHeights.AboveLocalMSL),
      }))
      .sort((a, b) => a.time - b.time);
    return {
      id: loc.LocationId, name, type, events,
      latLng: [Number(loc.Latitude), Number(loc.Longitude)],
      days: days.map((day) => ({ date: day.Date, lunar: day.LunarDate, range: day.TideRange })),
    };
  }).sort((a, b) => b.latLng[0] - a.latLng[0]);
}

export const nextEvent = (place) => {
  const now = Date.now();
  return place.events.find((e) => e.time > now);
};
export const stateOf = (place) => {
  const next = nextEvent(place);
  return !next ? 'ended' : next.high ? 'rising' : 'falling';
};
export const describeNext = (event) => {
  const date = dateOf(event.time);
  return `${date === today() ? '' : `${shortDate(date)} `}${clock(event.time)}`;
};

// 以餘弦曲線連接前後兩個乾滿潮，推估任一時刻的潮高
export function heightAt(events, time) {
  const i = events.findIndex((e) => e.time >= time);
  if (i < 0) return null;
  const b = events[i];
  if (b.time === time) return b.height;
  if (i === 0) return null;
  const a = events[i - 1];
  const t = (time - a.time) / (b.time - a.time);
  return a.height + ((b.height - a.height) * (1 - Math.cos(Math.PI * t))) / 2;
}

// 完整資料約一個月；days：只撈取今天起的幾天
export const fetchTides = async (days) => parse(await fetchRecords('F-A0021-001', days
  ? { timeFrom: `${today()}T00:00:00`, timeTo: `${dateOf(Date.now() + days * DAY)}T00:00:00` } : {}));
