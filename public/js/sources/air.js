// 空氣品質指標（AQI）的等級，顏色依環境部的規定
export const LEVELS = [
  { max: 50, name: '良好', bg: '#00e800', advice: '可以正常戶外活動。' },
  { max: 100, name: '普通', bg: '#ffff00', advice: '可以正常戶外活動，特別敏感的人請留意咳嗽或呼吸急促。' },
  { max: 150, name: '對敏感族群不健康', bg: '#ff7e00', advice: '有心臟、呼吸道疾病的人、孩童與長者，請減少戶外劇烈活動。' },
  { max: 200, name: '對所有族群不健康', bg: '#ff0000', advice: '請減少戶外活動，敏感族群盡量留在室內。' },
  { max: 300, name: '非常不健康', bg: '#8f3f97', advice: '請避免戶外活動，敏感族群留在室內。' },
  { max: Infinity, name: '危害', bg: '#7e0023', advice: '請留在室內並關閉門窗。' },
];
export const levelOf = (aqi) => LEVELS.find(({ max }) => aqi <= max);
