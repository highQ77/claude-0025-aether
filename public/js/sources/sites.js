// 氣象測站基本資料：位置、海拔與觀測起訖日期
import { fetchRecords, normalize } from '/js/common.js';

async function fetchSites(id, kind) {
  const { station } = (await fetchRecords(id)).data.stationStatus;
  return station.map((s) => ({
    id: s.StationID, name: s.StationName, kind,
    county: normalize(s.CountyName), address: s.Location,
    altitude: s.StationAltitude === '' ? null : Number(s.StationAltitude),
    latLng: [Number(s.StationLatitude), Number(s.StationLongitude)],
    start: s.StationStartDate, end: s.StationEndDate,
    closed: s.status === '已撤銷',
    notes: s.Notes,
  }));
}

export const fetchManned = () => fetchSites('C-B0074-001', '有人');

// 有人與無人測站，依編號排列
export async function fetchAllSites() {
  const lists = await Promise.all([fetchManned(), fetchSites('C-B0074-002', '無人')]);
  return lists.flat().sort((a, b) => a.id.localeCompare(b.id));
}
