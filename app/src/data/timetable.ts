// 站牌表定時刻（data/bus-timetable.json）：只呈現校方公告的發車時間，不推算、不冒充即時動態。
export type DepartureKind = { name: string; nameEn: string; schoolDaysOnly: boolean; stops: string[] };
export type Departure = { time: string; kind: string; to: string; via?: string; note?: string };
export type Timetable = {
  schemaVersion: 1; title: string; term: string; version: string; source: string; sourceFile: string; sourceUpdated: string;
  baseStop: string; alightOnly?: Record<string, string>; kinds: Record<string, DepartureKind>; departures: Departure[]; notes: string[];
};

const minutesOf = (time: string) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };

/** 這個站牌會出現的班次（依各班別的停靠站） */
export function departuresAt(tt: Timetable, stopRef: string): Departure[] {
  return tt.departures.filter(d => tt.kinds[d.kind]?.stops.includes(stopRef));
}

/** 週六、週日一定不是上課日；平日是否上課（考試週、國定假日、寒暑假）網站無從得知，只能提醒 */
export const isWeekend = (now: Date) => now.getDay() === 0 || now.getDay() === 6;

/**
 * 接下來的表定班次（含正在這一分鐘發車的）。週末略過只在上課日行駛的班別。
 * 今天已無班次時回傳空陣列，由畫面說明「今日表定班次已結束」。
 */
export function upcomingDepartures(tt: Timetable, stopRef: string, now: Date, limit = 3): Departure[] {
  const current = now.getHours() * 60 + now.getMinutes();
  const weekend = isWeekend(now);
  return departuresAt(tt, stopRef)
    .filter(d => minutesOf(d.time) >= current && !(weekend && tt.kinds[d.kind].schoolDaysOnly))
    .slice(0, limit);
}

/** 距離發車幾分鐘（表定） */
export const minutesUntil = (d: Departure, now: Date) => minutesOf(d.time) - (now.getHours() * 60 + now.getMinutes());
