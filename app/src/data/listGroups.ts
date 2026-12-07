import type { AdminService, POI } from './types';

/**
 * 清單模式的瀏覽分組（不搜尋時），篩選依序為：
 * - admin 行政單位：行政類建築，一棟一張卡。
 * - teaching 系所・教室：一個系／所／院辦一張卡（使用者要找的是「什麼系」而不是「哪棟院館」），另加有教室的建築各一張；點選帶到所在建築。
 * - dining 餐飲・設施：餐廳、咖啡廳、超商、書局、健康中心、哺乳室、ATM。
 * - other 其他：上面三類以外的地點（宿舍、文物館、AED、站牌等）。
 * 卡片摘要是「這個地點能做什麼」的簡單示意，不條列樓層內容；只取名錄既有資料（業務搜尋詞、位置說明、公告時間），不另外撰寫。
 */
export type ListGroup = 'admin' | 'teaching' | 'dining' | 'other';
// label：卡片左上的小標（學系／研究所／學院／教室／餐廳……；沒有時用組名）
// units：這張卡代表的單位（系辦、教室），點選後詳情要標示的樓層單位；整棟一張卡時不填
export type ListItem = {
  key: string;
  ref: string;
  group: ListGroup;
  label?: [string, string];
  title: string;
  code: string;
  summary: string;
  units?: string[];
};

export const listGroups: { id: ListGroup; name: string; nameEn: string }[] = [
  { id: 'admin', name: '行政單位', nameEn: 'Offices' },
  { id: 'teaching', name: '系所・教室', nameEn: 'Departments & classrooms' },
  { id: 'dining', name: '餐飲・設施', nameEn: 'Food & facilities' },
  { id: 'other', name: '其他', nameEn: 'Other' },
];

const FACILITY_ORDER = ['dining', 'cafe', 'store', 'bookstore', 'health', 'nursing', 'atm'];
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
const OFFICE = /（([系所院])辦）$/;
const CLASSROOM = /教室$/;
const OFFICE_LABEL: Record<string, [string, string]> = {
  系: ['學系', 'Department'],
  所: ['研究所', 'Graduate institute'],
  院: ['學院', 'College'],
};
const OFFICE_NAME: Record<string, string> = { 系: '系辦公室', 所: '研究所辦公室', 院: '學院辦公室' };
// 業務詞中口語的問句（「冷氣壞了」「網路不能用」）適合搜尋，不適合當摘要
const COLLOQUIAL = /了|不能|不見|要/;
const byCode = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });
const dedupe = (words: string[]) =>
  words.filter((w, i) => !words.slice(0, i).some(prev => prev.includes(w) || w.includes(prev)));

/** 行政單位：由業務搜尋詞摘出「可以辦什麼」：先取每個業務的第一個詞，再補第二個詞（略過口語問句與意思重疊的詞）。 */
export const serviceSummary = (poi: POI, services: AdminService[], limit = 7) => {
  const lists = services
    .filter(s => s.ref === poi.ref || poi.childRefs.includes(s.ref))
    .map(s => s.keywords.filter(k => !COLLOQUIAL.test(k)));
  const words = dedupe([...lists.map(l => l[0]), ...lists.map(l => l[1])].filter(Boolean) as string[]);
  return words.length ? words.slice(0, limit).join('、') + (words.length > limit ? '等' : '') : '';
};
const officesOf = (poi: POI) => [
  ...new Set(
    poi.floors
      .flatMap(f => f.units)
      .filter(u => OFFICE.test(u))
      .map(u => u.replace(OFFICE, '')),
  ),
];
// 位置說明只取第一句：後面常是資料核對註記（例如「名錄原寫…推定」），對使用者是雜訊
export const facilitySummary = (poi: POI) =>
  [poi.type === 'bus' || poi.type === 'parking' ? poi.near?.split('。')[0] : poi.near, poi.hours]
    .filter(Boolean)
    .join('・');
/** 任一地點的摘要（搜尋結果用）：行政看業務、教學看系所、設施看位置與時間；都沒有時才用類別說明。 */
export function summaryOf(poi: POI, services: AdminService[] = []) {
  if (poi.kind === 'facility') return facilitySummary(poi);
  const service = serviceSummary(poi, services);
  if (service) return service;
  const offices = officesOf(poi);
  if (offices.length) return offices.join('、');
  return CAT_LABEL[poi.cat]?.[0] ?? '';
}

export function browseItems(pois: POI[], services: AdminService[] = []): ListItem[] {
  const buildings = pois.filter(p => p.kind === 'building');
  const admin = buildings
    .filter(p => p.cat === 'admin')
    .sort((a, b) => byCode(a.code ?? '', b.code ?? ''))
    .map((p): ListItem => ({
      key: p.ref,
      ref: p.ref,
      group: 'admin',
      title: p.name,
      code: p.code ?? '',
      summary: summaryOf(p, services),
    }));
  const seen = new Set<string>();
  const teaching = buildings
    .flatMap(p =>
      p.floors.flatMap(f =>
        f.units
          .filter(u => OFFICE.test(u))
          .map((u): ListItem => {
            const kind = u.match(OFFICE)![1];
            return {
              key: `${p.ref}/${u}`,
              ref: p.ref,
              group: 'teaching',
              label: OFFICE_LABEL[kind],
              title: u.replace(OFFICE, ''),
              code: p.code ?? '',
              units: [u],
              summary: `${OFFICE_NAME[kind]}在${p.name.split('／')[0]} ${f.f}`,
            };
          }),
      ),
    )
    .filter(item => !seen.has(item.title) && seen.add(item.title))
    // 院辦排在該院各系前面，其餘依棟別代碼
    .sort((a, b) => byCode(a.code, b.code) || Number(!a.title.endsWith('學院')) - Number(!b.title.endsWith('學院')));
  // 教室：有教室的建築各一張，標題為教室名稱
  const classrooms = buildings
    .map(p => ({ p, rooms: [...new Set(p.floors.flatMap(f => f.units.filter(u => CLASSROOM.test(u))))] }))
    .filter(x => x.rooms.length)
    .sort((a, b) => byCode(a.p.code ?? '', b.p.code ?? ''))
    .map(({ p, rooms }): ListItem => ({
      key: `${p.ref}/classroom`,
      ref: p.ref,
      group: 'teaching',
      label: ['教室', 'Classroom'],
      title: rooms.join('、'),
      code: p.code ?? '',
      units: rooms,
      summary: `位於${p.name.split('／')[0]}；課表上的教室代碼可直接搜尋`,
    }));
  const dining = pois
    .filter(p => p.kind === 'facility' && FACILITY_ORDER.includes(p.type ?? ''))
    .sort((a, b) => FACILITY_ORDER.indexOf(a.type!) - FACILITY_ORDER.indexOf(b.type!))
    .map((p): ListItem => ({
      key: p.ref,
      ref: p.ref,
      group: 'dining',
      label: FACILITY_LABEL[p.type!],
      title: p.name,
      code: '',
      summary: facilitySummary(p),
    }));
  // 其他：上面三類都沒有帶到的建築與設施
  const used = new Set([...admin, ...teaching, ...classrooms, ...dining].map(i => i.ref));
  const other = pois
    .filter(p => p.kind !== 'building_section' && !used.has(p.ref))
    .sort(
      (a, b) =>
        Number(a.kind === 'facility') - Number(b.kind === 'facility') ||
        byCode(a.code ?? a.type ?? '', b.code ?? b.type ?? ''),
    )
    .map((p): ListItem => ({
      key: p.ref,
      ref: p.ref,
      group: 'other',
      label: p.kind === 'facility' ? FACILITY_LABEL[p.type!] : CAT_LABEL[p.cat],
      title: p.name,
      code: p.code ?? '',
      summary:
        p.kind === 'facility'
          ? facilitySummary(p)
          : p.cat === 'dorm'
            ? '學生宿舍'
            : officesOf(p).join('、') || [...new Set(p.floors.flatMap(f => f.units))].slice(0, 3).join('、'),
    }));
  return [...admin, ...teaching, ...classrooms, ...dining, ...other];
}
