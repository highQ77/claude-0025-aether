// 臭氧總量：臺北站的每月平均，單位 DU
import { fetchRecords } from '/js/common.js';

const MONTHS = 24;
const number = (text) => (text !== '' && Number(text) > 0 ? Number(text) : null); // 「-」與「**」為沒有資料

// 最近 24 個月，由舊到新：[{ year, month, value, mean, low, high }]，mean、low、high 為該月份歷年的平均、最低與最高
export async function fetchOzone() {
  const { weatherElement } = (await fetchRecords('O-A0006-002')).location;
  const read = (name) => {
    const element = weatherElement.find((e) => e.elementName === `累年臭氧全量${name}`);
    if (!element) throw new Error(`臭氧資料沒有「${name}」`);
    return element.time.map((t) => [t.Date, number(t.Ozone)]);
  };
  const [mean, low, high] = ['累年月平均值', '累年月平均值最低', '累年月平均值最高'].map((name) => new Map(read(name)));
  const months = read('月平均值').sort(([a], [b]) => a.localeCompare(b));
  while (months.length && months.at(-1)[1] === null) months.pop(); // 還沒公布的月份
  if (!months.length) throw new Error('目前沒有臭氧資料');
  return months.slice(-MONTHS).map(([date, value]) => {
    const month = date.slice(5);
    return {
      year: Number(date.slice(0, 4)), month: Number(month), value,
      mean: mean.get(month) ?? null, low: low.get(month) ?? null, high: high.get(month) ?? null,
    };
  });
}
