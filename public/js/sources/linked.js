// 開放鏈結 API：以座標或縣市查詢空氣品質、行政區、觀測、預報與警特報
import { DAY, dateOf, normalize } from '/js/common.js';
import { levelOf } from '/js/sources/air.js';
import { LIGHTS, noLight } from '/js/sources/warnings.js';

async function fetchLinked(id, params) {
  const res = await fetch('/api/linked?' + new URLSearchParams({ id, ...params }));
  const body = await res.json();
  if (!res.ok) throw new Error(body.error);
  return body.data;
}

// 空字串、「-」與 −99 都代表沒有資料
const number = (text) => {
  const value = text === null || text === undefined || text === '' ? NaN : Number(text);
  return Number.isFinite(value) && value > -90 ? value : null;
};
const words = (text) => (!text || /^(-|-99.*)$/.test(text) ? null : text);

// 座標離陸地太遠時，API 會回傳全台所有測站，這時視為沒有資料
const only = (list) => (list?.length === 1 ? list[0] : null);

const readStation = (s) => s && {
  name: s.StationName, county: normalize(s.GeoInfo.CountyName), town: normalize(s.GeoInfo.TownName),
  time: Date.parse(s.ObsTime.DateTime), text: words(s.WeatherElement.Weather), temp: number(s.WeatherElement.AirTemperature),
};

// L-003：最近的環境部空品站與氣象測站
export async function fetchAir(point) {
  const item = only(await fetchLinked('L-003', point));
  if (!item) return null;
  const aqi = number(item.aqi);
  const station = readStation(item.station);
  return {
    site: item.sitename, county: normalize(item.county), aqi, pollutant: words(item.pollutant),
    level: aqi === null ? null : levelOf(aqi),
    pm25: number(item.pm2_5), pm10: number(item.pm10), o3: number(item.o3),
    time: Date.parse(item.publishtime.replaceAll('/', '-').replace(' ', 'T') + '+08:00'),
    station: station && { ...station, humidity: number(item.station.WeatherElement.RelativeHumidity), wind: number(item.station.WeatherElement.WindSpeed) },
  };
}

// L-007：最近的綜觀氣象站，有能見度、紫外線與氣壓
export async function fetchReport(point) {
  const report = only(await fetchLinked('L-007', point))?.report;
  if (!report) return null;
  const e = report.WeatherElement;
  return { ...readStation(report), visibility: words(e.VisibilityDescription), uv: number(e.UVIndex), pressure: number(e.AirPressure) };
}

// L-004：行政區與未來 3 天預報；不在陸地上時為 null
export async function fetchTown(point) {
  const town = await fetchLinked('L-004', point);
  if (!town) return null;
  const f = town.forecast72hr;
  const feels = new Map(f?.ApparentTemperature?.Time.map((t) => [t.DataTime, number(t.ApparentTemperature)]));
  const texts = f?.Weather?.Time.map((t) => ({ time: Date.parse(t.StartTime), text: t.Weather })) ?? [];
  return {
    county: normalize(town.ctyName), town: normalize(town.townName), village: town.villageName,
    hours: f?.Temperature?.Time.map((t) => {
      const time = Date.parse(t.DataTime);
      return { time, temp: number(t.Temperature), feel: feels.get(t.DataTime) ?? null, text: texts.findLast((w) => w.time <= time)?.text ?? '' };
    }) ?? [],
    rains: f?.ProbabilityOfPrecipitation?.Time.map((t) => ({
      time: Date.parse(t.StartTime), end: Date.parse(t.EndTime), value: number(t.ProbabilityOfPrecipitation),
    })) ?? [],
  };
}

// L-001：縣市未來 1 週，每 12 小時一筆
export async function fetchWeek(county) {
  const place = (await fetchLinked('L-001', { county }))?.Locations?.[0];
  if (!place) return [];
  const by = (name) => new Map(place[name]?.Time.map((t) => [t.StartTime, number(t[name])]));
  const [low, high, rain] = ['MinTemperature', 'MaxTemperature', 'ProbabilityOfPrecipitation'].map(by);
  const days = new Map();
  for (const { StartTime: start, Weather: text } of place.Weather.Time) {
    const date = start.slice(0, 10);
    const hour = Number(start.slice(11, 13));
    if (!days.has(date)) days.set(date, { date, periods: [] });
    days.get(date).periods.push({ text, night: hour >= 18 || hour < 6, low: low.get(start) ?? null, high: high.get(start) ?? null, rain: rain.get(start) ?? null });
  }
  return [...days.values()];
}

// L-005：今天起 8 天的日出日沒，日期 → { rise, set }
export async function fetchSun(county) {
  const place = (await fetchLinked('L-005', { county, until: dateOf(Date.now() + 7 * DAY) }))?.Locations?.[0];
  return new Map(place?.sunRise?.map((s) => [s.Date, { rise: s.SunRiseTime, set: s.SunSetTime }]));
}

// L-008：影響這個縣市的降雨、低溫、高溫與颱風警特報，不含強風與濃霧。areas 只會有這個縣市的鄉鎮
export async function fetchAlerts(county) {
  const groups = (await fetchLinked('L-008', { county })) ?? {};
  return Object.values(groups).flatMap((list) => list ?? []).map((info) => {
    const light = info.parameter?.find((p) => p?.valueName === 'alert_color')?.value;
    return {
      name: info.headline, light: light in LIGHTS ? light : null, display: LIGHTS[light] ?? noLight(info.severity),
      start: Date.parse(info.effective), end: Date.parse(info.expires), cancelled: info.urgency === 'Past' || info.headline.startsWith('解除'),
      areas: [...new Set((info.area ?? []).map((a) => normalize(a.areaDesc ?? '')))].filter((name) => name.startsWith(county)),
    };
  }).filter((w) => !w.cancelled && !(w.end <= Date.now()) && w.areas.length)
    .sort((a, b) => b.display.rank - a.display.rank);
}
