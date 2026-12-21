import type { AdminService, POI } from './types';

/**
 * 清單模式的瀏覽分組（不搜尋時），篩選依序為：
 * - admin 行政單位：行政類建築，一棟一張卡。
 * - teaching 系所・教室：一個系／所／院辦一張卡（使用者要找的是「什麼系」而不是「哪棟院館」），另加教學建築的教室卡；點選帶到所在建築。
 * - dining 餐飲・設施：餐飲商店、醫療保健、金融郵政，各自帶 subGroup 便於快速掃描。
 * - other 其他：宿舍與空間、運動場館、公車站牌、停車場、急救設備（AED），以 subGroup 清楚分層。
 * 卡片摘要是「這個地點能做什麼」的簡單示意，不條列樓層內容；只取名錄既有資料（業務搜尋詞、位置說明、公告時間），不另外撰寫。
 */
export type ListGroup = 'admin' | 'teaching' | 'dining' | 'other';
// label：卡片左上的小標（學系／研究所／學院／教室／餐廳……；沒有時用組名）
// subGroup：同分類下的細分區段（例如「餐飲與商店」「醫療保健」「公車站牌」「停車場」），讓長清單更易掃描
// meta：簡短的輔助定位資訊（如樓層或營業時段摘要），供卡片乾淨排版
// units：這張卡代表的單位（系辦、教室），點選後詳情要標示的樓層單位；整棟一張卡時不填
export type ListItem = {
  key: string;
  ref: string;
  group: ListGroup;
  subGroup?: [string, string];
  role?: 'college';
  label?: [string, string];
  title: string;
  code: string;
  floor?: string;
  summary: string;
  location?: string;
  meta?: string;
  units?: string[];
};

export const listGroups: { id: ListGroup; name: string; nameEn: string }[] = [
  { id: 'admin', name: '行政單位', nameEn: 'Offices' },
  { id: 'teaching', name: '系所・教室', nameEn: 'Departments & classrooms' },
  { id: 'dining', name: '餐飲・設施', nameEn: 'Food & facilities' },
  { id: 'other', name: '其他', nameEn: 'Other' },
];

const COLLEGES: { zh: string; en: string; depts: string[] }[] = [
  {
    zh: '理工學院',
    en: 'College of Engineering and Science',
    depts: ['能源工程學系', '土木與防災工程學系', '機械工程學系', '材料科學工程學系', '環境與安全衛生工程學系', '化學工程學系'],
  },
  {
    zh: '電機資訊學院',
    en: 'College of Electrical Engineering and Computer Science',
    depts: ['電機工程學系', '電子工程學系', '光電工程學系', '資訊工程學系'],
  },
  {
    zh: '客家研究學院',
    en: 'College of Hakka Studies',
    depts: ['文化觀光產業學系', '文化創意與數位行銷學系', '客家語言與傳播研究所'],
  },
  {
    zh: '人文與社會學院',
    en: 'College of Humanities and Social Sciences',
    depts: ['臺灣語文與傳播學系', '華語文學系'],
  },
  {
    zh: '管理學院',
    en: 'College of Management',
    depts: ['經營管理學系', '財務金融學系', '資訊管理學系'],
  },
  {
    zh: '設計學院',
    en: 'College of Design',
    depts: ['建築學系', '工業設計學系'],
  },
];

function resolveCollege(title: string, buildingName: string): { subGroup: [string, string]; order: number } {
  const idx = COLLEGES.findIndex(c => title === c.zh || c.depts.includes(title) || buildingName.includes(c.zh));
  if (idx >= 0) return { subGroup: [COLLEGES[idx].zh, COLLEGES[idx].en], order: idx };
  return { subGroup: ['其他系所', 'Other departments'], order: COLLEGES.length };
}

/** 計算清單實際呈現的卡片筆數（學院辦公室已整合在學院標題列，不重複計入卡片數）。 */
export const countBrowseItems = (items: ListItem[]) => items.filter(i => i.role !== 'college').length;

const FACILITY_ORDER = ['dining', 'cafe', 'store', 'bookstore', 'health', 'nursing', 'atm', 'mail'];
const OTHER_FACILITY_ORDER = ['sport', 'bus', 'bike', 'parking', 'aed'];
export const FACILITY_LABEL: Record<string, [string, string]> = {
  dining: ['餐廳', 'Dining'],
  cafe: ['咖啡廳', 'Café'],
  store: ['超商', 'Store'],
  parking: ['停車場', 'Parking'],
  bookstore: ['書局', 'Bookstore'],
  health: ['健康中心', 'Health'],
  nursing: ['哺乳室', 'Nursing room'],
  atm: ['ATM', 'ATM'],
  aed: ['AED', 'AED'],
  bus: ['站牌', 'Bus stop'],
  bike: ['YouBike', 'YouBike'],
  sport: ['運動場館', 'Sports'],
  mail: ['郵政・i郵箱', 'Postal / iBox'],
};
const CAT_LABEL: Record<string, [string, string]> = {
  dorm: ['學生宿舍', 'Dormitory'],
  culture: ['文化空間', 'Culture'],
  teaching: ['教學空間', 'Teaching'],
  admin: ['行政單位', 'Office'],
  research: ['研究單位', 'Research'],
  service: ['校園服務', 'Service'],
  dining: ['餐飲', 'Food'],
};

const DINING_SUBGROUP: Record<string, [string, string]> = {
  dining: ['餐飲與商店', 'Dining & stores'],
  cafe: ['餐飲與商店', 'Dining & stores'],
  store: ['餐飲與商店', 'Dining & stores'],
  bookstore: ['餐飲與商店', 'Dining & stores'],
  health: ['醫療保健', 'Health & care'],
  nursing: ['醫療保健', 'Health & care'],
  atm: ['金融與郵政', 'ATM & postal'],
  mail: ['金融與郵政', 'ATM & postal'],
};

const OTHER_FACILITY_SUBGROUP: Record<string, [string, string]> = {
  sport: ['運動場館', 'Sports & recreation'],
  bus: ['公車站牌', 'Bus stops'],
  bike: ['YouBike 站點', 'YouBike stations'],
  parking: ['停車場', 'Parking'],
  aed: ['急救設備（AED）', 'Emergency AED'],
};

const OFFICE = /（([系所院])辦）$/;
const CLASSROOM = /教室$/;
const OFFICE_LABEL: Record<string, [string, string]> = { 系: ['學系', 'Department'], 所: ['研究所', 'Graduate institute'], 院: ['學院', 'College'] };
const OFFICE_NAME: Record<string, string> = { 系: '系辦公室', 所: '研究所辦公室', 院: '學院辦公室' };
// 業務詞中口語的問句（「冷氣壞了」「網路不能用」）適合搜尋，不適合當摘要
const COLLOQUIAL = /了|不能|不見|要|壞|掉|忘記/;
const byCode = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });
const dedupe = (words: string[]) => words.filter((w, i) => !words.slice(0, i).some(prev => prev.includes(w) || w.includes(prev)));

/** 行政單位：由業務搜尋詞摘出「可以辦什麼」：先取每個業務的第一個詞，再補第二個詞（略過口語問句與意思重疊的詞）。 */
export const serviceSummary = (poi: POI, services: AdminService[], limit = 8) => {
  const lists = services.filter(s => s.ref === poi.ref || poi.childRefs.includes(s.ref)).map(s => s.keywords.filter(k => !COLLOQUIAL.test(k)));
  const words = dedupe([...lists.map(l => l[0]), ...lists.map(l => l[1])].filter(Boolean) as string[]);
  return words.length ? words.slice(0, limit).join('、') + (words.length > limit ? '等' : '') : '';
};
const officesOf = (poi: POI) => [...new Set(poi.floors.flatMap(f => f.units).filter(u => OFFICE.test(u)).map(u => u.replace(OFFICE, '')))];
// 位置說明只取第一句並過濾內部核對／示意註記（例如「名錄原寫…推定」「插畫在…」「參考圖在此…」「待確認」），避免對使用者造成雜訊
const AUDIT_NOTE = /插畫|參考圖|推測|推定|待確認|待核|位置圖|名錄原寫/;
export function cleanNearText(near?: string): string {
  if (!near) return '';
  const first = near
    .split('。')[0]
    .replace(/（[^）]*(?:圖面|年份|插畫|參考圖|推定|待確認|待核)[^）]*）/g, '')
    .replace(/[；;，,]\s*[^；;，,]*(?:待確認|待核|推定|推測)[^；;，,]*/g, '')
    .trim();
  if (!first || AUDIT_NOTE.test(first)) return '';
  return first;
}

/** 擷取簡潔的營業時間首段，避免在清單圖卡塞入過長括號註記。 */
function shortHours(hours?: string): string {
  if (!hours) return '';
  return hours.split('；')[0].replace(/（[^）]*公告[^）]*）/g, '').trim();
}

export const facilitySummary = (poi: POI) => {
  const near = cleanNearText(poi.near);
  if (near) return [near, poi.hours].filter(Boolean).join('・');
  if (poi.type === 'parking') {
    const permit = poi.near?.match(/停車證[^。]*/)?.[0]?.trim();
    return permit ? `校園停車區・${permit}` : '校園停車區';
  }
  return [poi.type ? FACILITY_LABEL[poi.type]?.[0] : '', poi.hours].filter(Boolean).join('・');
};

/** 任一地點的摘要（搜尋結果用）：行政看業務、教學看系所、設施看位置與時間；都沒有時才用類別說明。 */
export function summaryOf(poi: POI, services: AdminService[] = []) {
  if (poi.kind === 'facility') return facilitySummary(poi);
  const service = serviceSummary(poi, services);
  if (service) return service;
  const offices = officesOf(poi);
  if (offices.length) return offices.join('、');
  return CAT_LABEL[poi.cat]?.[0] ?? '';
}

function dormLabel(poi: POI): [string, string] {
  return /教職員/.test(poi.name) ? ['教職員宿舍', 'Staff housing'] : CAT_LABEL.dorm;
}

function dormSummary(poi: POI): string {
  const extras = [...new Set(poi.floors.flatMap(f => f.units).filter(u => !/宿舍/.test(u)))];
  if (extras.length) return extras.slice(0, 3).join('、');
  if (/教職員/.test(poi.name)) return '教職員工住宿區';
  return poi.campus === 'erping' ? '二坪山學生住宿區' : '八甲學生住宿區';
}

export function browseItems(pois: POI[], services: AdminService[] = []): ListItem[] {
  const buildings = pois.filter(p => p.kind === 'building');
  const admin = buildings.filter(p => p.cat === 'admin').sort((a, b) => byCode(a.code ?? '', b.code ?? ''))
    .map((p): ListItem => ({ key: p.ref, ref: p.ref, group: 'admin', title: p.name, code: p.code ?? '', summary: summaryOf(p, services) }));
  const seen = new Set<string>();
  const teachingRaw = buildings.flatMap(p => p.floors.flatMap(f => f.units.filter(u => OFFICE.test(u)).map(u => {
    const kind = u.match(OFFICE)![1];
    const title = u.replace(OFFICE, '');
    const buildingShort = p.name.split('／')[0];
    const { subGroup, order } = resolveCollege(title, buildingShort);
    // 已在學院分組內：若館名即為學院名（如電機資訊學院 B1–B4）改顯示棟別與樓層，避免重複學院名稱
    const buildingClean = buildingShort.replace(`（${subGroup[0]}）`, '');
    const meta = buildingClean === subGroup[0]
      ? (p.code ? `${p.code} 棟・${f.f}` : f.f)
      : `${buildingClean}・${f.f}`;
    const item: ListItem = {
      key: `${p.ref}/${u}`,
      ref: p.ref,
      group: 'teaching',
      subGroup,
      role: kind === '院' ? 'college' : undefined,
      label: OFFICE_LABEL[kind],
      title,
      code: p.code ?? '',
      floor: f.f,
      units: [u],
      summary: `${OFFICE_NAME[kind]}在${buildingShort} ${f.f}`,
      meta,
    };
    return { item, order };
  }))).filter(({ item }) => !seen.has(item.title) && seen.add(item.title))
    // 依學院分組，每院由院辦領銜，其下系所依棟別代碼與樓層排序
    .sort((a, b) =>
      a.order - b.order
      || Number(a.item.role !== 'college') - Number(b.item.role !== 'college')
      || byCode(a.item.code, b.item.code)
      || byCode(a.item.floor ?? '', b.item.floor ?? ''));
  const teaching = teachingRaw.map(x => x.item);
  // 教室：教學／行政建築中的教室各一張（排除宿舍內休閒室，避免宿舍從「其他」漏列）
  const classrooms = buildings
    .filter(p => p.cat !== 'dorm')
    .map(p => ({ p, rooms: [...new Set(p.floors.flatMap(f => f.units.filter(u => CLASSROOM.test(u))))] }))
    .filter(x => x.rooms.length)
    .sort((a, b) => byCode(a.p.code ?? '', b.p.code ?? ''))
    .map(({ p, rooms }): ListItem => {
      const buildingShort = p.name.split('／')[0];
      return {
        key: `${p.ref}/classroom`,
        ref: p.ref,
        group: 'teaching',
        subGroup: ['共同與專業教室', 'Classrooms'],
        label: ['教室', 'Classroom'],
        title: rooms.join('、'),
        code: p.code ?? '',
        units: rooms,
        summary: `位於${buildingShort}；課表上的教室代碼可直接搜尋`,
        meta: buildingShort,
      };
    });
  const dining = pois.filter(p => p.kind === 'facility' && FACILITY_ORDER.includes(p.type ?? ''))
    .sort((a, b) => FACILITY_ORDER.indexOf(a.type!) - FACILITY_ORDER.indexOf(b.type!))
    .map((p): ListItem => {
      const near = cleanNearText(p.near);
      const hours = shortHours(p.hours);
      return {
        key: p.ref,
        ref: p.ref,
        group: 'dining',
        subGroup: DINING_SUBGROUP[p.type!] ?? ['校園設施', 'Facilities'],
        label: FACILITY_LABEL[p.type!],
        title: p.name,
        code: '',
        summary: facilitySummary(p),
        location: near || undefined,
        meta: hours || undefined,
      };
    });
  // 其他：上面三類都沒有帶到的建築與設施（宿舍、場館、站牌、停車場、AED 分層排序）
  const used = new Set([...admin, ...teaching, ...classrooms, ...dining].map(i => i.ref));
  const other = pois.filter(p => p.kind !== 'building_section' && !used.has(p.ref))
    .sort((a, b) => {
      const aFac = Number(a.kind === 'facility');
      const bFac = Number(b.kind === 'facility');
      if (aFac !== bFac) return aFac - bFac;
      if (a.kind === 'facility' && b.kind === 'facility') {
        const ai = OTHER_FACILITY_ORDER.indexOf(a.type ?? '');
        const bi = OTHER_FACILITY_ORDER.indexOf(b.type ?? '');
        const aRank = ai === -1 ? 99 : ai;
        const bRank = bi === -1 ? 99 : bi;
        if (aRank !== bRank) return aRank - bRank;
      } else {
        // 建築先排一般空間（活動中心、文物館等），再排宿舍
        const aDorm = Number(a.cat === 'dorm');
        const bDorm = Number(b.cat === 'dorm');
        if (aDorm !== bDorm) return aDorm - bDorm;
      }
      return byCode(a.code ?? a.name, b.code ?? b.name);
    })
    .map((p): ListItem => ({
      key: p.ref,
      ref: p.ref,
      group: 'other',
      subGroup: p.kind === 'facility'
        ? OTHER_FACILITY_SUBGROUP[p.type!] ?? ['其他設施', 'Other facilities']
        : p.cat === 'dorm'
          ? ['宿舍', 'Dormitories']
          : ['校園空間與館舍', 'Campus buildings'],
      label: p.kind === 'facility' ? FACILITY_LABEL[p.type!] : p.cat === 'dorm' ? dormLabel(p) : CAT_LABEL[p.cat],
      title: p.name,
      code: p.code ?? '',
      summary: p.kind === 'facility'
        ? facilitySummary(p)
        : p.cat === 'dorm'
          ? dormSummary(p)
          : officesOf(p).join('、') || [...new Set(p.floors.flatMap(f => f.units))].slice(0, 3).join('、'),
    }));
  return [...admin, ...teaching, ...classrooms, ...dining, ...other];
}
