// 雙語支援工具：提供英文服務關鍵字索引、營業時段／位置／公車時刻英文在地化與無官譯館舍輔助說明。
// 不改動名錄正本與校方官譯原則（names-en.json），僅作為英文介面的搜尋輔助與閱讀友善層。
import type { AdminService, POI } from './types';

export type AppLanguage = 'zh-Hant' | 'en';

/** 各行政與校園服務的英文搜尋詞與精簡摘要（鍵值對應 data/admin-services.json 的 unit）。 */
export const SERVICE_EN_KEYWORDS: Record<string, readonly string[]> = {
  '營繕組': ['maintenance', 'repair', 'air conditioning', 'plumbing', 'fix', 'facility repair'],
  '生活輔導暨校園安全組': ['leave of absence', 'lost and found', 'student loan', 'tuition waiver', 'off-campus housing', 'campus safety'],
  '課外活動指導組（獎助學金業務）': ['scholarship', 'financial aid', 'emergency aid', 'work-study', 'grants'],
  '出納組': ['tuition', 'payment', 'fee', 'refund', 'receipt', 'cashier'],
  '事務組': ['purchasing', 'official vehicle', 'cleaning', 'shuttle administration'],
  '圖書館讀者服務組': ['library', 'borrow books', 'return books', 'study room', 'printing', 'photocopy', 'scan'],
  '八甲收發室': ['mail room', 'mail', 'package', 'parcel', 'registered mail'],
  '註冊組': ['transcript', 'enrollment certificate', 'graduation', 'diploma', 'student ID', 'transfer', 'suspension', 'double major', 'minor', 'credit transfer', 'registration'],
  '課務組': ['course registration', 'add drop', 'courses', 'timetable', 'curriculum', 'final exam', 'withdraw'],
  '網路服務組': ['wifi', 'wi-fi', 'internet', 'network', 'dorm network', 'campus email', 'vpn'],
  '資產經營管理組': ['parking permit', 'parking pass', 'venue rental', 'scooter permit'],
  '人事室': ['personnel', 'hr', 'human resources', 'payroll', 'attendance'],
  '主計室': ['accounting', 'reimbursement', 'budget', 'expense'],
  '場器組': ['court booking', 'sports venue', 'gymnasium booking', 'badminton court'],
  '綜合業務組': ['admissions', 'admission', 'transfer exam', 'entrance'],
  '生涯發展與諮商輔導中心': ['counseling', 'mental health', 'career', 'therapy', 'stress', 'psychologist'],
  '體適能中心': ['gym', 'fitness', 'workout', 'treadmill', 'weight room'],
  '校務資訊組': ['campus portal', 'student portal', 'course system', 'grades', 'sso'],
  '健康中心': ['health center', 'clinic', 'nurse', 'sick', 'fever', 'medical', 'first aid'],
  '體育器材室': ['sports equipment', 'basketball', 'badminton', 'volleyball', 'borrow ball'],
  '產學與推廣教育中心（產學合作，L1-716）': ['industry collaboration', 'tech transfer', 'patent'],
  '課外活動指導組': ['student clubs', 'clubs', 'student union', 'activities', 'scholarship'],
  '衛保組': ['health check', 'physical exam', 'student insurance', 'health insurance'],
  '收發室': ['mail room', 'mail', 'package', 'parcel', 'registered mail'],
  '住宿服務中心': ['housing', 'dorm', 'dormitory', 'dorm application', 'bed', 'move in'],
  '資源教室': ['resource room', 'disability support', 'special education', 'accessibility'],
  '原住民族學生資源中心': ['indigenous students', 'indigenous', 'indigenous scholarship'],
  '校安中心': ['campus security', 'emergency', 'safety', 'lost and found', 'accident'],
  '進修教育組': ['continuing education', 'evening program', 'night classes', 'extension'],
  '國際及兩岸事務組（H1-309）': ['exchange', 'exchange student', 'international student', 'study abroad', 'oia', 'visa', 'arc'],
  '產學與推廣教育中心（推廣教育，H1-502）': ['continuing education', 'extension courses', 'credit courses'],
  '創新育成中心（H1-507）': ['incubator', 'startup', 'innovation'],
  '語文中心': ['toeic', 'english test', 'english proficiency', 'graduation threshold', 'language center', 'ielts'],
  '圖書館分館（立德書軒）': ['library', 'borrow books', 'return books', 'study room', 'reading room'],
  'i郵箱（大廳內左側）': ['ibox', 'post box', 'parcel locker', 'package', 'mail'],
};

/** 設施類型的英文常用搜尋詞（讓英文使用者搜 food、coffee、pool、bus、clinic 等都能命中）。 */
const FACILITY_TYPE_EN_KEYWORDS: Record<string, readonly string[]> = {
  dining: ['dining', 'food', 'cafeteria', 'restaurant', 'lunch', 'meal'],
  cafe: ['cafe', 'coffee', 'louisa', 'drinks', 'restaurant'],
  store: ['convenience store', '7-eleven', '7-11', 'store', 'snacks'],
  bookstore: ['bookstore', 'books', 'stationery', 'textbooks'],
  health: ['health center', 'clinic', 'nurse', 'medical', 'sick', 'first aid'],
  nursing: ['lactation room', 'nursing room', 'breastfeeding'],
  atm: ['atm', 'cash', 'bank', 'withdraw'],
  mail: ['ibox', 'post', 'mail', 'parcel', 'package'],
  bus: ['bus', 'bus stop', 'shuttle', '5815', 'transit', 'timetable'],
  bike: ['youbike', 'ubike', 'bike', 'bicycle', 'cycling', 'bike share', 'rental'],
  parking: ['parking', 'car park', 'scooter parking', 'motorcycle'],
  aed: ['aed', 'defibrillator', 'emergency', 'first aid'],
  sport: ['sports', 'athletic', 'field', 'track', 'court', 'gym'],
};

const FACILITY_REF_EN_KEYWORDS: Record<string, readonly string[]> = {
  'BJ-SPORT-TRACK': ['track', 'running', 'athletic field', 'playground'],
  'BJ-SPORT-COURT': ['basketball', 'volleyball', 'covered court', 'rainy day'],
  'EP-SPORT-TRACK': ['track', 'running', 'basketball', 'volleyball', 'athletic field'],
  'EP-SPORT-POOL': ['swimming pool', 'pool', 'swim', 'indoor pool', 'heated pool'],
  'EP-SPORT-TENNIS': ['tennis', 'tennis court'],
  'BJ-ATM-YT': ['post office', 'ibox', 'parcel', 'atm'],
};

export function serviceKeywordsEn(unit: string): readonly string[] {
  return SERVICE_EN_KEYWORDS[unit] ?? [];
}

export function facilityKeywordsEn(poi: Pick<POI, 'ref' | 'kind' | 'type' | 'cat' | 'name'>): readonly string[] {
  if (poi.kind === 'facility') {
    const byType = poi.type ? FACILITY_TYPE_EN_KEYWORDS[poi.type] ?? [] : [];
    const byRef = FACILITY_REF_EN_KEYWORDS[poi.ref] ?? [];
    return [...byType, ...byRef];
  }
  if (poi.cat === 'dorm') {
    return /教職員/.test(poi.name)
      ? ['faculty housing', 'staff dormitory', 'dorm']
      : ['dorm', 'dormitory', 'student housing'];
  }
  return [];
}

/** 行政大樓卡片在英文模式下的精簡業務摘要（從該棟承辦服務首詞摘取）。 */
export function enServiceSummary(poi: Pick<POI, 'ref' | 'childRefs'>, services: AdminService[], limit = 5): string {
  const words: string[] = [];
  const seen = new Set<string>();
  for (const s of services) {
    if (s.ref !== poi.ref && !poi.childRefs.includes(s.ref)) continue;
    const first = SERVICE_EN_KEYWORDS[s.unit]?.[0];
    if (!first) continue;
    const norm = first.toLowerCase();
    if (seen.has(norm)) continue;
    seen.add(norm);
    words.push(first.charAt(0).toUpperCase() + first.slice(1));
    if (words.length >= limit) break;
  }
  return words.join(' · ');
}

/** 尚未有官網統一英文館名的五棟八甲建築，在英文介面提供純粹依據樓層官方單位彙整的輔助副標。 */
const BUILDING_EN_HINT: Record<string, string> = {
  'BJ-G1': 'Common Classrooms',
  'BJ-G2': 'General Education · Physical Education · Gymnasium',
  'BJ-G3': 'Multifunctional Classrooms',
  'BJ-I1': 'General Affairs · Information Technology',
  'BJ-L1': 'Library · Academic & Student Affairs · Administration',
};

export function enBuildingHint(ref: string): string {
  return BUILDING_EN_HINT[ref] ?? '';
}

/**
 * 英文地圖氣泡精簡標籤：
 * 1) 學院各館（basis=college）與中文版一致，改標代表學系／館別短稱而非退化成純代碼；
 * 2) 無官網統一英文館名的五棟八甲建築提供對應英文標籤；
 * 3) 英文全名過長的二坪館舍改為精簡一～兩行，避免地圖氣泡過度推擠。
 */
const MAP_BUBBLE_EN: Record<string, string> = {
  'BJ-A1': 'Engineering 1',
  'BJ-A2': 'Engineering 2',
  'BJ-B1': 'Electrical Eng.',
  'BJ-B2': 'Electronic Eng.',
  'BJ-B3': 'Electro-Optical',
  'BJ-B4': 'Computer Science',
  'BJ-D1': 'Cultural Tourism',
  'BJ-D2': 'Culture &\nMarketing',
  'BJ-E1': 'Humanities',
  'BJ-E2': 'Taiwan Lang.\n& Comm.',
  'BJ-E3': 'Chinese Lit.',
  'BJ-G1': 'Common\nClassrooms',
  'BJ-G2': 'General Ed.\nPE & Gym',
  'BJ-G3': 'Multifunction\nClassrooms',
  'BJ-I1': 'General Affairs\nIT Office',
  'BJ-L1': 'Library\nAdmin Center',
  'BJ-Q1': 'Hakka Museum',
  'EP-C1': 'Li-teh Bldg.',
  'EP-F1': 'Architecture 1',
  'EP-F2': 'Architecture 2',
  'EP-F3': 'Industrial Design',
  'EP-H1': 'Innovation &\nExtension',
  'EP-K2': 'Teaching Bldg. 1',
  'EP-K3': 'Teaching Bldg. 2',
  'EP-P1': 'Faculty Dorm',
};

export function enMapBubbleLabel(ref: string): string {
  return MAP_BUBBLE_EN[ref] ?? '';
}

/** 8 筆非官方行政名銜的空間／教室描述，在英文介面提供自然呈現而不偽造官譯。 */
const UNIT_EN_FALLBACK: Record<string, string> = {
  '職涯發展輔導室（B4-103）': 'Career Guidance Room (B4-103)',
  '賈桃樂主題學習館': 'JobTaole Career Learning Center',
  '墊上教室': 'Mat Exercise Classroom',
  '薪（新）二代基地': 'New-Gen Multicultural Hub',
  '校安中心': 'Campus Safety Center',
  '活動中心（社團 / 集會 / 表演）': 'Activity Center (Clubs / Events)',
  '101–309 教室': 'Rooms 101–309',
  '201–405 教室': 'Rooms 201–405',
};

export function formatUnitLabel(unit: string, unitNamesEn: Record<string, string>, language: AppLanguage): string {
  if (language !== 'en') return unit;
  return unitNamesEn[unit] ?? UNIT_EN_FALLBACK[unit] ?? unit;
}

/** 設施營業時間英文翻譯（涵蓋兩校區所有公告時段）。 */
const HOURS_EN: Record<string, string> = {
  '07:00–20:00，假日及連續假日不營業': '07:00–20:00 (closed weekends & holidays)',
  '學期中週一至週五 08:30–17:00（八甲午休 12:30–13:00）；寒暑假週一至週四 08:30–16:30':
    'Semester: Mon–Fri 08:30–17:00 (lunch 12:30–13:00); Breaks: Mon–Thu 08:30–16:30',
  '週一至週四 08:30–17:30，週五 08:30–17:00': 'Mon–Thu 08:30–17:30, Fri 08:30–17:00',
  '各店不同：早餐平日 06:30–14:00；自助餐 10:30–13:30、16:30–20:00；冷飲 09:30–19:30（115 年 8 月公告）':
    'Varies by vendor: Breakfast Mon–Fri 06:30–14:00; Buffet 10:30–13:30, 16:30–20:00; Drinks 09:30–19:30',
  '各店不同：平日 11:00–18:00（連假通常不排班，依當期輪值表）':
    'Varies by vendor: Mon–Fri 11:00–18:00 (closed most long holidays)',
  '07:00–23:00；假日正常營業，連續假日中間的營業日 08:00–17:00':
    '07:00–23:00 daily (08:00–17:00 during long holidays)',
  '學期中週一至週五 08:30–17:00（二坪午休 12:00–12:30）；寒暑假週一至週四 08:30–16:30':
    'Semester: Mon–Fri 08:30–17:00 (lunch 12:00–12:30); Breaks: Mon–Thu 08:30–16:30',
  '各店不同：早餐平日 06:30–13:00、假日 07:00–10:30；自助餐 11:00–13:00、16:30–18:50；假日採輪值':
    'Varies by vendor: Breakfast Mon–Fri 06:30–13:00, weekends 07:00–10:30; Buffet 11:00–13:00, 16:30–18:50',
  '各店不同：約 11:00–19:30（1F 麻辣 11:00–19:00；假日依學校輪值表）':
    'Varies by vendor: approx. 11:00–19:30 (weekend schedule rotates)',
};

const SHORT_HOURS_EN: Record<string, string> = {
  '07:00–20:00，假日及連續假日不營業': '07:00–20:00 · Closed weekends',
  '學期中週一至週五 08:30–17:00（八甲午休 12:30–13:00）；寒暑假週一至週四 08:30–16:30': 'Mon–Fri 08:30–17:00',
  '週一至週四 08:30–17:30，週五 08:30–17:00': 'Mon–Thu 08:30–17:30 · Fri till 17:00',
  '各店不同：早餐平日 06:30–14:00；自助餐 10:30–13:30、16:30–20:00；冷飲 09:30–19:30（115 年 8 月公告）': '06:30–20:00 (varies by stall)',
  '各店不同：平日 11:00–18:00（連假通常不排班，依當期輪值表）': 'Mon–Fri 11:00–18:00',
  '07:00–23:00；假日正常營業，連續假日中間的營業日 08:00–17:00': '07:00–23:00 daily',
  '學期中週一至週五 08:30–17:00（二坪午休 12:00–12:30）；寒暑假週一至週四 08:30–16:30': 'Mon–Fri 08:30–17:00',
  '各店不同：早餐平日 06:30–13:00、假日 07:00–10:30；自助餐 11:00–13:00、16:30–18:50；假日採輪值': '06:30–18:50 (varies by stall)',
  '各店不同：約 11:00–19:30（1F 麻辣 11:00–19:00；假日依學校輪值表）': 'Approx. 11:00–19:30',
};

export function enHours(hours?: string, short = false): string {
  if (!hours) return '';
  if (short && SHORT_HOURS_EN[hours]) return SHORT_HOURS_EN[hours];
  if (HOURS_EN[hours]) return HOURS_EN[hours];
  return hours
    .replace(/學期中/g, 'Semester: ')
    .replace(/寒暑假/g, 'Breaks: ')
    .replace(/週一至週五/g, 'Mon–Fri')
    .replace(/週一至週四/g, 'Mon–Thu')
    .replace(/週五/g, 'Fri')
    .replace(/平日/g, 'Weekdays')
    .replace(/假日/g, 'Weekends');
}

/** 戶外與無所屬大樓之設施英文位置說明。 */
const OUTDOOR_NEAR_EN: Record<string, string> = {
  'BJ-AED-1': 'North Gate Security Booth (indoor)',
  'BJ-ATM-YT': 'Round Dining Hall (Post ATM outside; iBox along outer corridor)',
  'BJ-DINE-YT': 'Next to Dorm 6 & Dorm 10/11; 1F breakfast/buffet/drinks, 2F eateries',
  'BJ-DINE-JG': 'View Restaurant 1F (Louisa Coffee)',
  'BJ-BUS-1': 'Main Bajia shuttle & Bus 5815 departure stop',
  'BJ-BUS-2': 'Campus shuttle stop near Library & General Affairs (L1/I1)',
  'BJ-BUS-3': 'Campus shuttle stop beside Engineering Bldg. 2 (A2)',
  'BJ-BUS-4': 'Campus shuttle stop beside Engineering Bldg. 1 (drop-off only from Erping)',
  'BJ-BUS-5': 'Campus shuttle stop beside EECS College (drop-off only from Erping)',
  'BJ-BUS-6': 'Campus shuttle flag stop beside Dorm 10 & 11',
  'EP-AED-1': 'Erping Main Gate Security Booth (indoor)',
  'EP-AED-2': 'Lotus Indoor Swimming Pool (stairs beside Dorm 3)',
  'EP-DINE-JG': 'Near Dorm 1, behind Teaching Bldg. (2); 1F hotpot/meals, 2F noodles',
  'EP-BUS-1': 'Erping Main Gate stop (Bajia shuttle at gate side; train station & Wanwa across the street)',
  'BJ-SPORT-TRACK': 'East side of Bajia Campus; 400m track, volleyball courts & night lighting',
  'BJ-SPORT-COURT': 'East of Bajia Lake; covered basketball & volleyball courts',
  'EP-SPORT-TRACK': 'East of Activity Center; outdoor track, basketball & volleyball courts',
  'EP-SPORT-POOL': 'Beside Dorm 3 (downstairs); solar-heated indoor swimming pool',
  'EP-SPORT-TENNIS': 'South of Faculty & Staff Dormitory (P1); outdoor tennis courts',
  'BJ-BIKE-1': 'Beside Bajia Roundabout (YouBike 2.0 / 2.0E, 24h)',
  'BJ-BIKE-2': 'Between Engineering Bldgs. 1 & 2 (YouBike 2.0 / 2.0E, 24h)',
  'BJ-BIKE-3': 'Between Humanities & Hakka Colleges, near Mandarin Teaching Center (YouBike 2.0 / 2.0E, 24h)',
  'BJ-BIKE-4': 'Beside Bajia View Restaurant (YouBike 2.0 / 2.0E, 24h)',
  'EP-BIKE-1': 'Near Erping Basketball Court & Architecture Bldg. 2 entrance (YouBike 2.0 / 2.0E, 24h)',
};

export function enFacilityLocation(
  poi: Pick<POI, 'ref' | 'type' | 'location'>,
  parentNameEn?: string,
): string {
  if (OUTDOOR_NEAR_EN[poi.ref]) return OUTDOOR_NEAR_EN[poi.ref];
  if (parentNameEn) {
    return poi.location?.floor ? `${parentNameEn} · ${poi.location.floor}` : parentNameEn;
  }
  if (poi.type === 'parking') return 'Campus parking area';
  return '';
}

export function enParkingPermitNote(near?: string): string {
  if (!near || !near.includes('停車證')) return '';
  return near.includes('I1-103')
    ? 'Parking permits: Section of Property Management (I1-103)'
    : 'Parking permits: Section of Property Management, Office of General Affairs';
}

/** 公車時刻表目的地、經由、備註與僅限下車說明的英文在地化。 */
const BUS_TEXT_EN: Record<string, string> = {
  '二坪山校區': 'Erping Campus',
  '八甲校區': 'Bajia Campus',
  '苗栗火車站': 'Miaoli Station',
  '苗栗高鐵站': 'THSR Miaoli Station',
  '彎瓦': 'Wanwa',
  '二坪山校門口對面站牌→地方法院→南苗站': 'Erping Gate (opposite) → District Court → Nanmiao',
  '經二坪山校區校門口對面站牌': 'Via Erping Gate (opposite stop)',
  '不經二坪山校區，可在南苗下車': 'Skips Erping Campus; alight at Nanmiao',
  '接火車站': 'Connects to Miaoli Station',
  '經地方法院、南苗站': 'Via District Court & Nanmiao',
  '不經八甲校區': 'Skips Bajia Campus',
  '經八甲校區': 'Via Bajia Campus',
  '理工站另有一輛專車同時發車': 'Extra shuttle departs from Engineering stop at the same time',
  '請至二坪山大門對面站牌搭乘': 'Board at the stop across from Erping Main Gate',
  '二坪山往八甲方向只能下車': 'Drop-off only on the Erping → Bajia direction',
  '專車及延長專車限上課日行駛；假日、國定假日請搭 5815 公車。':
    'Shuttles and extended shuttles run on school days only; take Bus 5815 on weekends and holidays.',
  '國定假日及寒、暑假之最後一日增開 18:00、19:00、20:10、21:25 等 4 班。':
    'Extra buses at 18:00, 19:00, 20:10, and 21:25 on the final day of national holidays and winter/summer breaks.',
  '延長專車由苗栗火車站發車至兩校區，方便師生返校搭乘。':
    'Extended shuttles run from Miaoli Station to both campuses.',
  '往彎瓦的 5815 與往苗栗火車站的延長專車，請至二坪山大門對面站牌搭乘。':
    'For Bus 5815 to Wanwa and extended shuttles to Miaoli Station, board across from Erping Main Gate.',
  '5815 公車行駛動態可用 iBus 公路客運 APP 查詢。':
    'Live Bus 5815 tracking is also available on the iBus app.',
};

export function localizeBusText(text: string, language: AppLanguage): string {
  if (language !== 'en') return text;
  return BUS_TEXT_EN[text] ?? text;
}
