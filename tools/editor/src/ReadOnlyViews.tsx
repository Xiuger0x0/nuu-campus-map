import { useState } from 'react';
import type { ReactNode } from 'react';
import type { BuildingSection, Facility, Floor } from '../../../app/src/data/types';
import { label, isFacility, kindLabel, categories, facilityTypes } from './model';
import type { Bundle, Entry, Photo, TimetableFile } from './model';
import { gapsOf, gapNames, deptLabel } from './Health';

type Edit = (action: (copy: Bundle) => void) => void;
/**
 * 唯讀檢視（2026-11-23 起）：名錄、英文名稱、班車時刻、教室代碼、地標名稱都由 AI／資料流程更新，
 * 工作台只顯示目前內容與缺漏；人工可做的只剩實景照片上傳／更換（本檔）與插畫氣泡定位（IllustrationEditor）。
 */
const Row = ({ name, children }: { name: string; children: ReactNode }) =>
  children === null || children === undefined || children === '' ? null : (
    <div className="ro-row">
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  );
const ext = (href?: string) =>
  href ? (
    <a href={href} target="_blank" rel="noreferrer">
      {href.replace(/^https?:\/\//, '').slice(0, 60)}
      {href.length > 66 ? '…' : ''} ↗
    </a>
  ) : null;
// 樓層排序：高樓層在上，地下樓層在下
const floorRank = (f: string) => {
  const m = /^B(\d+)/i.exec(f);
  if (m) return -Number(m[1]);
  const n = parseInt(f, 10);
  return Number.isFinite(n) ? n : 0;
};

export function RecordView({
  entry,
  draft,
  changed,
  onSelect,
  onOpenMap,
  previewHref,
  upload,
}: {
  entry: Entry;
  draft: Bundle;
  changed: boolean;
  onSelect: (ref: string) => void;
  onOpenMap: (ref: string) => void;
  previewHref: string;
  upload: { edit: Edit; send: (ref: string, file: File) => Promise<string> };
}) {
  const d = draft.directory;
  const gaps = gapsOf(entry, draft);
  const en = draft.namesEn?.names.find(n => n.ref === entry.ref);
  const isSection = !isFacility(entry) && entry.kind === 'building_section';
  const parent = isSection ? d.buildings.find(b => b.ref === (entry as BuildingSection).buildingRef) : null;
  const sections = !isFacility(entry) && !isSection ? d.sections.filter(s => s.buildingRef === entry.ref) : [];
  const facilities = d.facilities.filter(
    f => f.location.buildingRef === entry.ref || f.location.sectionRef === entry.ref,
  );
  const art = entry.campus === 'erping' ? draft.illustrationErping : draft.illustration;
  const placed = !!art?.anchors.some(a => a.ref === entry.ref);
  // 整棟與各分區的樓層合併列出，標明分區
  const floors: { zone: string; floor: Floor }[] = isFacility(entry)
    ? []
    : [
        ...entry.floors.map(floor => ({
          zone: isSection ? `${(entry as BuildingSection).sectionCode} 區` : '',
          floor,
        })),
        ...sections.flatMap(s => s.floors.map(floor => ({ zone: `${s.sectionCode} 區`, floor }))),
      ].sort((a, b) => floorRank(b.floor.f) - floorRank(a.floor.f));
  const services = draft.services.services.filter(s => s.ref === entry.ref || sections.some(sec => sec.ref === s.ref));
  return (
    <>
      <div className="entry-heading">
        <div>
          <p className="eyebrow">
            {kindLabel(entry)} / {entry.campus === 'bajia' ? '八甲' : '二坪山'}
          </p>
          <h2>
            {label(entry, d)}
            {isSection && ` · ${(entry as BuildingSection).sectionCode} 區`}
            {deptLabel(entry, draft) && <span className="dept"> · {deptLabel(entry, draft)}</span>}
          </h2>
          <code>{entry.ref}</code>
        </div>
        <div className="head-actions">
          {changed && <span className="badge">照片已改（草稿）</span>}
          <a className="button" href={previewHref} target="_blank" rel="noreferrer">
            在導覽預覽看 ↗
          </a>
        </div>
      </div>
      {!!gaps.length && (
        <p className="gap-note">
          這筆{gaps.map(g => gapNames[g].long).join('、')}。
          {[
            gaps.some(g => g === 'en' || g === 'source') && '文字資料請由 AI 依校方來源補齊',
            gaps.includes('photo') && '照片可在下方上傳',
            gaps.includes('map') && '位置請到「插畫氣泡定位」放置',
          ]
            .filter(Boolean)
            .join('；')}
          {gaps.length ? '。' : ''}
        </p>
      )}
      <section className="panel">
        <h3>基本資訊</h3>
        <dl className="ro">
          <Row name="名稱">{label(entry, d)}</Row>
          <Row name="英文名稱">
            {en ? (
              <>
                {en.nameEn}
                <small>
                  （{en.basis === 'college' ? '所屬學院英文名' : '地點英文名'}・
                  {en.confidence === 'official' ? '官方' : '單一來源'}）
                </small>{' '}
                {ext(en.source)}
              </>
            ) : (
              <span className="muted">未收錄（英文介面沿用中文）</span>
            )}
          </Row>
          {!isFacility(entry) ? (
            <>
              <Row name="來源代碼">{entry.code}</Row>
              <Row name="分類">{categories[entry.cat]}</Row>
            </>
          ) : (
            <Row name="設施類型">{facilityTypes[entry.type]}</Row>
          )}
          {parent && (
            <Row name="所屬大樓">
              <button className="link" onClick={() => onSelect(parent.ref)}>
                {parent.name} · {parent.code}
              </button>
            </Row>
          )}
          <Row name="搜尋關鍵字">{entry.keywords.length ? entry.keywords.join('、') : null}</Row>
          {isFacility(entry) && <FacilityRows entry={entry} data={d} onSelect={onSelect} />}
        </dl>
      </section>
      {!isFacility(entry) && (
        <section className="panel">
          <h3>樓層與單位</h3>
          {floors.length ? (
            <table className="ro-floors">
              <tbody>
                {floors.map(({ zone, floor }, i) => (
                  <tr key={i}>
                    <th>
                      {floor.f}
                      {zone && <small>{zone}</small>}
                    </th>
                    <td>{floor.units.join('、')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted">尚無樓層資料。</p>
          )}
          {!!services.length && (
            <>
              <h4>業務搜尋詞</h4>
              <ul className="ro-list">
                {services.map((s, i) => (
                  <li key={i}>
                    <strong>{s.unit}</strong>（{s.floor}）：{s.keywords.join('、')}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
      {!isSection && <PhotoPanel refId={entry.ref} draft={draft} upload={upload} />}
      <section className="panel">
        <h3>關聯</h3>
        <div className="chips">
          {!isSection && art && (
            <button onClick={() => onOpenMap(entry.ref)}>{placed ? '在插畫上定位 ↗' : '尚未定位，到插畫放置 ↗'}</button>
          )}
          {sections.map(s => (
            <button key={s.ref} onClick={() => onSelect(s.ref)}>
              {s.sectionCode} 區 · {s.code}
            </button>
          ))}
          {facilities.map(f => (
            <button key={f.ref} onClick={() => onSelect(f.ref)}>
              {f.name}
              {f.location.floor ? ` · ${f.location.floor}` : ''}
            </button>
          ))}
        </div>
      </section>
    </>
  );
}

function FacilityRows({
  entry,
  data,
  onSelect,
}: {
  entry: Facility;
  data: Bundle['directory'];
  onSelect: (ref: string) => void;
}) {
  const loc = entry.location;
  const building = data.buildings.find(b => b.ref === loc.buildingRef);
  const section = data.sections.find(s => s.ref === loc.sectionRef);
  return (
    <>
      <Row name="室內／室外">
        {loc.environment === 'indoor' ? '室內' : loc.environment === 'outdoor' ? '室外' : '尚未確認'}
      </Row>
      <Row name="所屬大樓">
        {building ? (
          <button className="link" onClick={() => onSelect(building.ref)}>
            {building.name} · {building.code}
            {section ? ` · ${section.sectionCode} 區` : ''}
          </button>
        ) : null}
      </Row>
      <Row name="樓層／房間">{[loc.floor, loc.roomCode].filter(Boolean).join('・') || null}</Row>
      <Row name="位置說明">{entry.near || null}</Row>
      <Row name="營業／開放時間">{entry.hours || <span className="muted">未收錄</span>}</Row>
      <Row name="資料來源">{ext(entry.source) ?? <span className="muted">未收錄</span>}</Row>
    </>
  );
}

/**
 * 實景照片：人工可做的少數操作之一。選檔即上傳到 app/public/assets/photos/（檔名＝代碼＋時間，不覆蓋舊檔），
 * 再把登記寫進草稿；出處、授權等仍須填寫，按「檢查並儲存」才寫入 data/photos.json。
 */
function PhotoPanel({
  refId,
  draft,
  upload,
}: {
  refId: string;
  draft: Bundle;
  upload: { edit: Edit; send: (ref: string, file: File) => Promise<string> };
}) {
  const photo = draft.photos?.photos.find(p => p.ref === refId);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  if (!draft.photos) return null;
  const set = (patch: Partial<Photo>) =>
    upload.edit(copy => {
      const list = copy.photos!.photos,
        row = list.find(p => p.ref === refId);
      if (row) Object.assign(row, patch);
      else list.push({ ref: refId, image: '', alt: '', credit: '', source: '', license: '', ...patch });
    });
  const pick = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      set({ image: await upload.send(refId, file) });
    } catch (e) {
      setError(e instanceof Error ? e.message : '上傳失敗');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel photo-panel">
      <div className="section-head">
        <div>
          <h3>實景照片</h3>
          <p>地點詳情頂部的照片。只放實際拍攝或取得授權的照片；建議 WebP 或 JPG、寬 800px 以內、4 MB 以下。</p>
        </div>
      </div>
      <div className="photo-body">
        <div className="photo-frame">
          {photo?.image ? (
            <img src={`/__editor/photo?path=${encodeURIComponent(photo.image)}`} alt={photo.alt || '照片預覽'} />
          ) : (
            <span>
              尚無照片
              <br />
              <small>前台以插畫裁切示意</small>
            </span>
          )}
        </div>
        <div className="photo-fields">
          <label className="file-button">
            {busy ? '上傳中…' : photo?.image ? '更換圖片' : '選擇圖片上傳'}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={busy}
              onChange={event => {
                void pick(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {photo && (
            <div className="fields">
              <label className="wide">
                替代文字<small>描述照片內容，給看不到圖的人</small>
                <input value={photo.alt} onChange={event => set({ alt: event.target.value })} />
              </label>
              <label>
                拍攝者／出處
                <input
                  value={photo.credit}
                  onChange={event => set({ credit: event.target.value })}
                  placeholder="例如 王小明（2026）"
                />
              </label>
              <label>
                授權
                <input
                  value={photo.license}
                  onChange={event => set({ license: event.target.value })}
                  placeholder="例如 本校授權、CC BY 4.0"
                />
              </label>
              <label className="wide">
                來源網址
                <input
                  value={photo.source}
                  onChange={event => set({ source: event.target.value })}
                  placeholder="原始照片頁面或本校網頁"
                />
              </label>
            </div>
          )}
          {photo && (
            <button
              className="danger"
              onClick={() =>
                upload.edit(copy => {
                  copy.photos!.photos = copy.photos!.photos.filter(p => p.ref !== refId);
                })
              }
            >
              移除這張照片的登記
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

/** 班車時刻（唯讀）：依公告版本、核對日與班次列表呈現；更新交給 AI 依事務組公告轉錄 */
export function TimetableView({ draft }: { draft: Bundle }) {
  const [campus, setCampus] = useState<'bajia' | 'erping'>('bajia');
  const t = (campus === 'erping' ? draft.timetableErping : draft.timetable) as TimetableFile | undefined;
  const stopName = (ref: string) => draft.directory.facilities.find(f => f.ref === ref)?.name ?? ref;
  if (!t)
    return (
      <div className="layout single">
        <main className="editor">
          <section className="panel">
            <p>找不到這個校區的時刻表。</p>
          </section>
        </main>
      </div>
    );
  return (
    <div className="layout single">
      <main className="editor">
        <div className="entry-heading">
          <div>
            <p className="eyebrow">班車時刻 / {campus === 'bajia' ? '八甲' : '二坪山'}・唯讀</p>
            <h2>{t.title}</h2>
            <code>{campus === 'bajia' ? 'data/bus-timetable.json' : 'data/bus-timetable-erping.json'}</code>
          </div>
          <label className="inline">
            校區
            <select value={campus} onChange={event => setCampus(event.target.value as 'bajia' | 'erping')}>
              <option value="bajia">八甲校區</option>
              <option value="erping">二坪山校區</option>
            </select>
          </label>
        </div>
        <section className="panel">
          <h3>公告版本與核對</h3>
          <dl className="ro">
            <Row name="學期">{t.term}</Row>
            <Row name="公告版本">{t.version}</Row>
            <Row name="公告更新日">{t.sourceUpdated}</Row>
            <Row name="轉錄／核對日期">{t.transcribed}</Row>
            <Row name="公告">{ext(t.source)}</Row>
            <Row name="公告檔">{t.sourceFile}</Row>
            <Row name="班別與停靠站">
              {Object.values(t.kinds)
                .map(
                  k => `${k.name}（${k.schoolDaysOnly ? '限上課日' : '每日'}）停 ${k.stops.map(stopName).join('、')}`,
                )
                .join('；')}
            </Row>
            {t.alightOnly && <Row name="只能下車">{Object.keys(t.alightOnly).map(stopName).join('、')}</Row>}
          </dl>
          {!!t.notes.length && (
            <ul className="ro-list">
              {t.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
          <p className="muted">
            換學期或公告更新時，請 AI 依新公告重新轉錄 data/bus-timetable*.json 並更新版本與核對日期，再執行 pnpm run
            check。
          </p>
        </section>
        <section className="panel">
          <h3>
            班次（{t.departures.length} 班，{stopName(t.baseStop)}發車）
          </h3>
          <table className="timetable ro-table">
            <thead>
              <tr>
                <th>時間</th>
                <th>班別</th>
                <th>目的地</th>
                <th>經由</th>
                <th>備註</th>
              </tr>
            </thead>
            <tbody>
              {t.departures.map((d, i) => (
                <tr key={i}>
                  <td>{d.time}</td>
                  <td>{t.kinds[d.kind]?.name ?? d.kind}</td>
                  <td>{d.to}</td>
                  <td>{d.via}</td>
                  <td>{d.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </main>
    </div>
  );
}

/** 教室代碼與插畫地標名稱（唯讀） */
export function MoreDataView({ draft }: { draft: Bundle }) {
  const c = draft.classrooms;
  const marks = [
    ['illustration', '八甲'],
    ['illustrationErping', '二坪山'],
  ] as const;
  return (
    <div className="layout single">
      <main className="editor">
        {c && (
          <section className="panel">
            <h3>教室代碼（八甲）・唯讀</h3>
            <dl className="ro">
              <Row name="開課表">
                {c.courseList.semester}（列印 {c.courseList.printed}） {ext(c.courseList.source)}
              </Row>
            </dl>
            <table className="ro-floors">
              <tbody>
                {Object.entries(c.rooms).map(([code, rooms]) => (
                  <tr key={code}>
                    <th>
                      {code}
                      <small>{rooms.length} 間</small>
                    </th>
                    <td>{rooms.join(' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted">新學期請 AI 依開課課程一覽表更新 data/classrooms.json。</p>
          </section>
        )}
        <section className="panel">
          <h3>插畫地標・唯讀</h3>
          {marks.map(([key, name]) => {
            const list = draft[key]?.landmarks ?? [];
            return (
              <div key={key}>
                <h4>{name}校區</h4>
                {list.length ? (
                  <ul className="ro-list">
                    {list.map(m => (
                      <li key={m.id}>
                        <strong>{m.name}</strong>
                        {m.nameEn && `（${m.nameEn}）`}
                        <small> {m.id}</small>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">此校區插畫尚無地標。</p>
                )}
              </div>
            );
          })}
          <p className="muted">地標位置在「插畫氣泡定位」拖曳；名稱與來源由資料流程維護。</p>
        </section>
      </main>
    </div>
  );
}
