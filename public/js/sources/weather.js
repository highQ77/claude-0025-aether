// 天氣圖示、鄉鎮預報與日月出沒
import { DAY, dayStart, fetchRecords, normalize, shortDate, today } from '/js/common.js';
import { svg } from '/js/ui/chart.js';

// 各縣市「未來 3 天」預報的資料集編號，加 2 為「未來 1 週」；由北到南，離島在最後
const FORECAST_IDS = {
  基隆市: 49, 臺北市: 61, 新北市: 69, 桃園市: 5, 新竹市: 53, 新竹縣: 9, 苗栗縣: 13, 臺中市: 73, 彰化縣: 17, 南投縣: 21, 雲林縣: 25,
  嘉義市: 57, 嘉義縣: 29, 臺南市: 77, 高雄市: 65, 屏東縣: 33, 宜蘭縣: 1, 花蓮縣: 41, 臺東縣: 37, 澎湖縣: 45, 金門縣: 85, 連江縣: 81,
};
export const COUNTIES = Object.keys(FORECAST_IDS);

// 圖示依天氣描述決定，夜間的太陽改為月亮
export function weatherIcon(text, night) {
  // 會動的部分各自一層，由瀏覽器的合成器處理，不需要每一格都重新排版
  const layer = (className = '') => svg('svg', { class: className, viewBox: '0 0 48 48', fill: 'none', 'stroke-linecap': 'round' });
  const box = document.createElement('span');
  box.className = 'icon';
  box.ariaHidden = 'true';
  const icon = layer();
  const clear = text.includes('晴');
  const wet = /雨|雷/.test(text);
  const cloudy = wet || /雲|陰|霧/.test(text);
  if (clear) {
    const move = { transform: cloudy ? 'translate(9 -5) scale(.8)' : '' };
    const sky = svg('g', move);
    if (night) {
      sky.append(svg('path', { d: 'M31 29A12 12 0 1 1 22 13 10 10 0 0 0 31 29Z', fill: '#d6e0ee' }));
    } else {
      const rays = svg('g', { ...move, stroke: '#f5c84c', 'stroke-width': 2.5 });
      for (let i = 0; i < 8; i++) rays.append(svg('path', { d: 'M24 6v4', transform: `rotate(${i * 45} 24 24)` }));
      const turning = layer(cloudy ? 'rays aside' : 'rays');
      turning.append(rays);
      box.append(turning);
      sky.append(svg('circle', { cx: 24, cy: 24, r: 8.5, fill: '#f5c84c' }));
    }
    icon.append(sky);
  }
  if (cloudy) icon.append(svg('path', { d: 'M14 35a7.5 7.5 0 0 1 .6-15 11 11 0 0 1 20.8 2.6A6.3 6.3 0 0 1 35 35Z', fill: wet ? '#b9c6cf' : '#eef4f8' }));
  if (text.includes('雷')) icon.append(svg('path', { d: 'M26 25l-5 8h5l-2 7 7-10h-5l2-5Z', fill: '#f5c84c' }));
  if (text.includes('霧')) icon.append(svg('path', { d: 'M12 40h24M16 45h16', stroke: '#9fb2b6', 'stroke-width': 2.5 }));
  box.append(icon);
  for (const x of wet ? [17, 25, 33] : []) {
    const drop = layer('drop');
    drop.append(svg('path', { stroke: '#7fe0f5', 'stroke-width': 2.5, d: `M${x} 38l-1.5 4` }));
    box.append(drop);
  }
  return box;
}

// 今天、明天、後天，其餘為日期
export const dayName = (date) =>
  ({ 0: '今天', 1: '明天', 2: '後天' }[Math.round((dayStart(date) - dayStart(today())) / DAY)] ?? shortDate(date));

const number = (text) => {
  const value = Number.parseFloat(String(text).replace(/[^\d.-]/g, '')); // 「>= 11」取 11，「-」為沒有資料
  return Number.isFinite(value) ? value : null;
};

// 回傳 Map：鄉鎮名稱 → { 要素名稱: [{ time, end, ...數值 }] }
const fetchTowns = async (id, params) => readTowns((await fetchRecords(id, params)).Locations[0].Location);
function readTowns(Location) {
  return new Map(Location.map(({ LocationName, WeatherElement }) => [normalize(LocationName),
    Object.fromEntries(WeatherElement.map(({ ElementName, Time }) => [ElementName, Time.map((t) => ({
      start: t.DataTime ?? t.StartTime,
      time: Date.parse(t.DataTime ?? t.StartTime),
      end: Date.parse(t.EndTime ?? t.DataTime),
      ...t.ElementValue[0],
    })).sort((a, b) => a.time - b.time)]))]));
}
const idOf = (county, week) => `F-D0047-${String(FORECAST_IDS[county] + (week ? 2 : 0)).padStart(3, '0')}`;

// 未來 3 天逐時預報
export async function fetchHourly(county) {
  const towns = await fetchTowns(idOf(county, false));
  return new Map([...towns].map(([name, e]) => {
    const at = (list, time) => list.findLast((item) => item.time <= time) ?? list[0];
    return [name, {
      hours: e['溫度'].map(({ time, Temperature }, i) => ({
        time,
        temp: number(Temperature),
        feel: number(e['體感溫度'][i]?.ApparentTemperature),
        humidity: number(e['相對濕度'][i]?.RelativeHumidity),
        comfort: e['舒適度指數'][i]?.ComfortIndexDescription ?? '',
        rain: number(at(e['3小時降雨機率'], time).ProbabilityOfPrecipitation),
        text: at(e['天氣現象'], time).Weather,
        wind: `${at(e['風向'], time).WindDirection} ${at(e['風速'], time).BeaufortScale.replace(/<= ?/, '≤').replace(/>= ?/, '≥')} 級`,
      })),
      rains: e['3小時降雨機率'].map(({ time, end, ProbabilityOfPrecipitation }) => ({ time, end, value: number(ProbabilityOfPrecipitation) })),
    }];
  }));
}

// 跨縣市比較幾個鄉鎮的未來 3 天，一次最多 5 個地點
// places: [{ county, town }]；回傳同順序的 [{ county, town, days: [{ date, text, low, high, rain }] }]，查不到的地點 days 為空
export const MAX_PLACES = 5;
export async function fetchPlaces(places) {
  const unique = (list) => [...new Set(list)].join(',');
  const { Locations } = await fetchRecords('F-D0047-093', {
    locationId: unique(places.map((p) => idOf(p.county, false))),
    LocationName: unique(places.map((p) => p.town)),
    ElementName: '溫度,3小時降雨機率,天氣現象',
  });
  // 不同縣市可能有同名的鄉鎮，要連縣市一起比對
  const counties = new Map(Locations.map((l) => [normalize(l.LocationsName), readTowns(l.Location)]));
  return places.map(({ county, town }) => {
    const e = counties.get(county)?.get(town);
    const days = new Map();
    const add = (list, key, field) => {
      for (const item of list ?? []) {
        const date = item.start.slice(0, 10);
        if (!days.has(date)) days.set(date, { temps: [], rains: [], texts: [] });
        days.get(date)[field].push(item[key]);
      }
    };
    add(e?.['溫度'], 'Temperature', 'temps');
    add(e?.['3小時降雨機率'], 'ProbabilityOfPrecipitation', 'rains');
    add(e?.['天氣現象'], 'Weather', 'texts');
    return {
      county, town,
      days: [...days].map(([date, { temps, rains, texts }]) => {
        const [t, r] = [temps, rains].map((list) => list.map(number).filter((v) => v !== null));
        // 以當天出現最多次的天氣代表
        const text = texts.toSorted((a, b) => texts.filter((x) => x === b).length - texts.filter((x) => x === a).length)[0] ?? '';
        return { date, text, low: t.length ? Math.min(...t) : null, high: t.length ? Math.max(...t) : null, rain: r.length ? Math.max(...r) : null };
      }),
    };
  });
}

// 每 12 小時一段：{ start, night, text, low, high, rain, uv }
const WEEK_ELEMENTS = { ElementName: '天氣現象,最高溫度,最低溫度,12小時降雨機率,紫外線指數' };
const readPeriods = (e) => e['天氣現象'].map(({ start, Weather }, i) => {
  const hour = Number(start.slice(11, 13));
  const uv = e['紫外線指數']?.find((item) => item.start === start);
  return {
    start,
    night: hour >= 18 || hour < 6,
    text: Weather,
    low: number(e['最低溫度'][i].MinTemperature),
    high: number(e['最高溫度'][i].MaxTemperature),
    rain: number(e['12小時降雨機率'][i].ProbabilityOfPrecipitation),
    uv: uv ? `${uv.UVIndex} ${uv.UVExposureLevel}` : '',
  };
});

// 依日期分成白天與晚上：[{ date, periods }]
export function byDay(periods) {
  const days = new Map();
  for (const period of periods) {
    const date = period.start.slice(0, 10);
    if (!days.has(date)) days.set(date, { date, periods: [] });
    days.get(date).periods.push(period);
  }
  return [...days.values()];
}

// 一個縣市內各鄉鎮的未來 1 週
export async function fetchWeekly(county) {
  const towns = await fetchTowns(idOf(county, true), WEEK_ELEMENTS);
  return new Map([...towns].map(([name, e]) => [name, byDay(readPeriods(e))]));
}

// 22 縣市的未來 1 週：縣市名稱 → 各時段
export async function fetchNational() {
  const counties = await fetchTowns('F-D0047-091', WEEK_ELEMENTS);
  return new Map([...counties].map(([name, e]) => [name, readPeriods(e)]));
}

// 22 縣市的未來 3 天，每 3 小時一段：縣市名稱 → [{ start, night, text, temp, feel, low, high, rain }]
export async function fetchNationalHourly() {
  const counties = await fetchTowns('F-D0047-089', { ElementName: '溫度,體感溫度,3小時降雨機率,天氣現象' });
  return new Map([...counties].map(([name, e]) => [name, e['天氣現象'].map(({ start, time, end, Weather }) => {
    const hour = Number(start.slice(11, 13));
    const within = (list, key) => list.filter((t) => t.time >= time && t.time < end).map((t) => number(t[key])).filter((v) => v !== null);
    const temps = within(e['溫度'], 'Temperature');
    const rain = e['3小時降雨機率'].find((t) => t.time === time);
    return {
      start,
      night: hour >= 18 || hour < 6,
      text: Weather,
      temp: temps[0] ?? null,
      feel: within(e['體感溫度'], 'ApparentTemperature')[0] ?? null,
      low: temps.length ? Math.min(...temps) : null,
      high: temps.length ? Math.max(...temps) : null,
      rain: rain ? number(rain.ProbabilityOfPrecipitation) : null,
    };
  })]));
}

// 今天的日出日沒與月出月沒；月亮不一定每天都有升起或落下，沒有時為空字串
export async function fetchSky(county) {
  const read = async (id) => (await fetchRecords(id, { CountyName: county, Date: today() })).locations.location[0]?.time[0];
  const [sun, moon] = await Promise.all([read('A-B0062-001'), read('A-B0063-001')]);
  if (!sun || !moon) throw new Error('沒有今天的日月出沒資料');
  return { sunrise: sun.SunRiseTime, sunset: sun.SunSetTime, moonrise: moon.MoonRiseTime, moonset: moon.MoonSetTime };
}
