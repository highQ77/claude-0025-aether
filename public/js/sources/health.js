// 健康氣象：冷傷害、溫差提醒與熱傷害的鄉鎮預報
import { DAY, HOUR, dateOf, dayStart, fetchRecords, normalize, shortDate } from '/js/common.js';

export const LEVELS = [
  { name: '無警示', bg: '#c3d3e0', ink: '#08294f' },
  { name: '注意', bg: '#f7d154', ink: '#08294f' },
  { name: '警戒', bg: '#f28c38', ink: '#08294f' },
  { name: '危險', bg: '#e5484d', ink: '#fff' },
  { name: '高危險', bg: '#a672e0', ink: '#08294f' },
];
const rankOf = (text) => {
  if (!text) return 0;
  const rank = LEVELS.findIndex((level) => level.name === text);
  return rank > 0 ? rank : LEVELS.length - 1; // 熱傷害的最高級是「極危險」，未知的等級也從嚴認定
};

export const INDEXES = {
  cold: {
    name: '冷傷害', id: 'F-A0085-002', trend: 'F-A0085-003', trendValue: 'ColdInjuryIndex', trendName: '冷傷害指數', warning: 'ColdInjuryWarning',
    describe: (e) => `冷傷害指數 ${e.ColdInjuryIndex}`, lower: true, value: (e) => Number(e.ColdInjuryIndex),
    advice: '指數越低越冷。外出注意頭頸與手腳保暖，心血管疾病患者與長輩避免清晨外出。',
  },
  range: {
    name: '溫差', id: 'F-A0085-004', trend: 'F-A0085-005', trendValue: 'TemperatureDifferenceIndex', trendName: '溫差提醒指數', warning: 'TemperatureDifferenceWarning',
    describe: (e) => `${e.MinTemperature}–${e.MaxTemperature}°C，溫差 ${e.MaxTemperature - e.MinTemperature}°C`,
    value: (e) => e.MaxTemperature - e.MinTemperature,
    advice: '溫差越大越要注意。採洋蔥式穿搭，早晚多帶一件外套。',
  },
  heat: {
    name: '熱傷害', id: 'M-A0085-001', trend: 'M-A0085-001', trendValue: 'HeatInjuryIndex', trendName: '熱傷害指數', warning: 'HeatInjuryWarning',
    describe: (e) => `熱傷害指數 ${e.HeatInjuryIndex}`, value: (e) => Number(e.HeatInjuryIndex),
    advice: '指數越高越熱。多補充水分，避免中午前後在戶外久待。',
  },
};

// 冬半年預設看冷傷害，夏半年預設看熱傷害
export const seasonal = () => {
  const month = Number(dateOf(Date.now()).slice(5, 7));
  return month >= 5 && month <= 10 ? 'heat' : 'cold';
};

// county：只撈一個縣市
// 回傳 { periods: [{ key, label }], towns: [{ id, name, area, latLng, byPeriod }] }
export async function fetchHealth(key, county) {
  const index = INDEXES[key];
  const { Locations } = await fetchRecords(index.id, county ? { CountyName: county } : {});
  const periods = new Map();
  const towns = Locations.flatMap(({ CountyName, Location }) => Location.map((town) => {
    const byPeriod = new Map();
    for (const { StartTime, EndTime, IssueTime, WeatherElements: e } of town.Time) {
      const start = (StartTime ?? IssueTime).replace('T', ' ').slice(0, 16);
      const end = EndTime?.replace('T', ' ').slice(0, 16);
      // 熱傷害每 3 小時一筆，取當天最高的一筆
      const period = end ? start : start.slice(0, 10);
      const item = { rank: rankOf(e[index.warning]), warning: e[index.warning] || LEVELS[0].name, value: index.value(e), text: index.describe(e) };
      const before = byPeriod.get(period);
      if (!before || item.value > before.value) byPeriod.set(period, { ...item, text: end ? item.text : `${item.text}（${start.slice(11)}）` });
      periods.set(period, { start, end });
    }
    return {
      id: town.Geocode, name: town.TownName, area: normalize(CountyName), byPeriod,
      latLng: [Number(town.Latitude), Number(town.Longitude)],
    };
  }));
  const label = ({ start, end }) => {
    const date = start.slice(0, 10);
    if (!end) return shortDate(date);
    if (Number(start.slice(11, 13)) >= 18) return `${shortDate(date)} 晚上`;
    // 由清晨到隔天清晨的一整天
    return shortDate(dateOf(dayStart(date) + (Number(start.slice(11, 13)) < 12 ? 0 : DAY)));
  };
  return {
    towns,
    periods: [...periods].sort(([a], [b]) => a.localeCompare(b)).map(([id, range]) => ({ id, label: label(range), ...range })),
  };
}

// 一個縣市各鄉鎮未來 72 小時的逐 3 小時預報：鄉鎮代碼 → [{ time, value, rank, warning }]
export async function fetchTrend(key, county) {
  const index = INDEXES[key];
  const { Locations } = await fetchRecords(index.trend, { CountyName: county });
  const now = Date.now();
  return new Map(Locations.flatMap(({ Location }) => Location).map((town) => [
    town.Geocode,
    town.Time.map(({ IssueTime, WeatherElements: e }) => ({
      time: Date.parse(`${IssueTime.slice(0, 19).replace(' ', 'T')}+08:00`),
      value: Number(e[index.trendValue]),
      rank: rankOf(e[index.warning]),
      warning: e[index.warning] || LEVELS[0].name,
    }))
      .filter((p) => p.time + 3 * HOUR > now && p.time < now + 3 * DAY) // 略過已經過去的時段
      .sort((a, b) => a.time - b.time), // 原始資料沒有依時間排列
  ]));
}
