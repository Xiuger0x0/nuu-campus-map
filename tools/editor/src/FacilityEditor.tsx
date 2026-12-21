import { useMemo, useState } from 'react';
import type { Facility } from '../../../app/src/data/types';
import {
  DEFAULT_FACILITY_KEYWORDS,
  OUTDOOR_FACILITY_TYPES,
  entries,
  facilityTypes,
  nextFacilityRef,
  removeFacilityCascade,
  replaceEntry,
} from './model';
import type { Bundle } from './model';

type Edit = (action: (copy: Bundle) => void) => void;
const SAFE_REF = /^(BJ|EP)-[A-Za-z0-9-]+$/;

const parseKeywords = (raw: string) =>
  [...new Set(raw.split(/[、,，\n]/).map(s => s.trim()).filter(Boolean))];

const formatKeywords = (list: string[]) => list.join('、');

const isHttpUrl = (value: string) => {
  if (!value.trim()) return true;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

function sanitizeFacility(draft: Facility): Facility {
  const next: Facility = {
    ref: draft.ref.trim(),
    campus: draft.campus,
    type: draft.type,
    name: draft.name.trim(),
    near: draft.near.trim(),
    keywords: draft.keywords,
    location: { environment: draft.location.environment },
  };
  if (draft.hours?.trim()) next.hours = draft.hours.trim();
  if (draft.source?.trim()) next.source = draft.source.trim();
  if (draft.location.environment !== 'outdoor') {
    if (draft.location.buildingRef) next.location.buildingRef = draft.location.buildingRef;
    if (draft.location.sectionRef) next.location.sectionRef = draft.location.sectionRef;
    if (draft.location.floor?.trim()) next.location.floor = draft.location.floor.trim();
    if (draft.location.roomCode?.trim()) next.location.roomCode = draft.location.roomCode.trim();
  }
  return next;
}

/**
 * 設施 inline 編輯表單（停車場與各類服務設施）。
 * 所有變更先進草稿，按頂部「檢查並儲存」經伺服器驗證、留備份後才寫入 data/floors.json。
 */
export function FacilityEditPanel({
  entry,
  draft,
  edit,
  onSelect,
  onDeleted,
}: {
  entry: Facility;
  draft: Bundle;
  edit: Edit;
  onSelect: (ref: string) => void;
  onDeleted: () => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [keywordsText, setKeywordsText] = useState(() => formatKeywords(entry.keywords));
  const [trackedRef, setTrackedRef] = useState(entry.ref);
  const [trackedKeywords, setTrackedKeywords] = useState(() => formatKeywords(entry.keywords));
  const canonicalKeywords = formatKeywords(entry.keywords);
  if (trackedRef !== entry.ref) {
    setTrackedRef(entry.ref);
    setTrackedKeywords(canonicalKeywords);
    setKeywordsText(canonicalKeywords);
    setConfirmDelete(false);
  } else if (trackedKeywords !== canonicalKeywords) {
    setTrackedKeywords(canonicalKeywords);
    if (formatKeywords(parseKeywords(keywordsText)) !== canonicalKeywords) {
      setKeywordsText(canonicalKeywords);
    }
  }

  const campusBuildings = useMemo(
    () => draft.directory.buildings.filter(b => b.campus === entry.campus),
    [draft.directory.buildings, entry.campus],
  );
  const building = campusBuildings.find(b => b.ref === entry.location.buildingRef);
  const sections = useMemo(
    () => draft.directory.sections.filter(s => s.buildingRef === entry.location.buildingRef),
    [draft.directory.sections, entry.location.buildingRef],
  );
  const section = sections.find(s => s.ref === entry.location.sectionRef);
  const availableFloors = useMemo(() => {
    if (!building) return [];
    const list = section
      ? section.floors
      : [...building.floors, ...sections.flatMap(s => s.floors)];
    return [...new Set(list.map(f => f.f))];
  }, [building, section, sections]);

  const update = (mutator: (fac: Facility) => void) => {
    edit(copy => {
      const target = copy.directory.facilities.find(f => f.ref === entry.ref);
      if (!target) return;
      mutator(target);
      if (target.location.environment === 'outdoor') {
        delete target.location.buildingRef;
        delete target.location.sectionRef;
        delete target.location.floor;
        delete target.location.roomCode;
      }
      if (!target.hours?.trim()) delete target.hours;
      if (!target.source?.trim()) delete target.source;
    });
  };

  const en = draft.namesEn?.names.find(n => n.ref === entry.ref);
  const nameInvalid = !entry.name.trim();
  const nearInvalid = !entry.near.trim();
  const sourceInvalid = !!entry.source && !isHttpUrl(entry.source);
  const usedByTimetable = useMemo(() => {
    const tables = [draft.timetable, draft.timetableErping].filter(Boolean);
    return tables.some(tb =>
      tb!.baseStop === entry.ref ||
      Object.values(tb!.kinds).some(k => k.stops.includes(entry.ref)) ||
      !!tb!.alightOnly?.[entry.ref],
    );
  }, [draft.timetable, draft.timetableErping, entry.ref]);

  return (
    <section className="panel">
      <div className="section-head">
        <div>
          <h3>設施資料（可編輯）</h3>
          <p>修改會先存進草稿，按上方「檢查並儲存」確認差異後寫入正本並重建導覽資料。</p>
        </div>
        {usedByTimetable ? (
          <span className="badge" title="此公車站仍被班車時刻表參照，需由資料流程一併調整時刻表">時刻表參照中（不可刪除）</span>
        ) : !confirmDelete ? (
          <button type="button" className="danger" onClick={() => setConfirmDelete(true)}>
            刪除此設施
          </button>
        ) : (
          <div className="head-actions">
            <button
              type="button"
              className="danger"
              onClick={() => {
                edit(copy => removeFacilityCascade(copy, entry.ref));
                setConfirmDelete(false);
                onDeleted();
              }}
            >
              確定刪除（含插畫定位）
            </button>
            <button type="button" onClick={() => setConfirmDelete(false)}>
              取消
            </button>
          </div>
        )}
      </div>

      <div className="fields">
        <label>
          設施名稱
          <input
            value={entry.name}
            onChange={e => update(f => { f.name = e.target.value; })}
            placeholder="例如：機車停車場（北大門・景觀餐廳旁）"
          />
          {nameInvalid && <small className="danger">請填寫設施名稱，不可空白</small>}
        </label>

        <label>
          設施類型
          <select
            value={entry.type}
            onChange={e => update(f => { f.type = e.target.value as Facility['type']; })}
          >
            {Object.entries(facilityTypes).map(([key, text]) => (
              <option key={key} value={key}>{text}</option>
            ))}
          </select>
        </label>

        <label>
          室內／室外
          <select
            value={entry.location.environment}
            onChange={e => {
              const env = e.target.value as Facility['location']['environment'];
              update(f => { f.location.environment = env; });
            }}
          >
            <option value="outdoor">室外（如停車場、球場、站點）</option>
            <option value="indoor">室內（歸屬某棟建築）</option>
            <option value="unknown">尚未確認</option>
          </select>
        </label>

        <label>
          開放／營業時間（選填）
          <input
            value={entry.hours ?? ''}
            onChange={e => update(f => { f.hours = e.target.value; })}
            placeholder="例如：24 小時開放，未確認可留空"
          />
        </label>

        {entry.location.environment !== 'outdoor' && (
          <>
            <label>
              所屬大樓（室內設施）
              <select
                value={entry.location.buildingRef ?? ''}
                onChange={e => {
                  const nextRef = e.target.value || undefined;
                  update(f => {
                    if (nextRef) f.location.buildingRef = nextRef;
                    else delete f.location.buildingRef;
                    delete f.location.sectionRef;
                    delete f.location.floor;
                    delete f.location.roomCode;
                  });
                }}
              >
                <option value="">（未指定）</option>
                {campusBuildings.map(b => (
                  <option key={b.ref} value={b.ref}>{b.name} · {b.code}</option>
                ))}
              </select>
            </label>

            {sections.length > 0 && (
              <label>
                所屬分區（選填）
                <select
                  value={entry.location.sectionRef ?? ''}
                  onChange={e => {
                    const secRef = e.target.value || undefined;
                    update(f => {
                      if (secRef) f.location.sectionRef = secRef;
                      else delete f.location.sectionRef;
                      delete f.location.floor;
                    });
                  }}
                >
                  <option value="">（整棟／不指定分區）</option>
                  {sections.map(s => (
                    <option key={s.ref} value={s.ref}>{s.sectionCode} 區 · {s.code}</option>
                  ))}
                </select>
              </label>
            )}

            {building && (
              <label>
                樓層（選填）
                <select
                  value={entry.location.floor ?? ''}
                  onChange={e => {
                    const fl = e.target.value || undefined;
                    update(f => {
                      if (fl) f.location.floor = fl;
                      else delete f.location.floor;
                    });
                  }}
                >
                  <option value="">（未指定）</option>
                  {availableFloors.map(fl => (
                    <option key={fl} value={fl}>{fl}</option>
                  ))}
                </select>
              </label>
            )}

            {building && (
              <label>
                房間代碼（選填）
                <input
                  value={entry.location.roomCode ?? ''}
                  onChange={e => {
                    const rc = e.target.value.trim();
                    update(f => {
                      if (rc) f.location.roomCode = rc;
                      else delete f.location.roomCode;
                    });
                  }}
                  placeholder="例如：A1-301"
                />
              </label>
            )}
          </>
        )}

        <label className="wide">
          位置說明
          <small>顯示在詳情頁的位置提示（必填；停車場建議寫明鄰近建築、汽機車別與停車證洽詢處）</small>
          <textarea
            rows={2}
            value={entry.near}
            onChange={e => update(f => { f.near = e.target.value; })}
            placeholder="例如：理工二館與資訊大樓之間專屬停車場；停車證洽總務處資產經營管理組（I1-103）"
          />
          {nearInvalid && <small className="danger">請填寫位置說明，空白會阻擋儲存</small>}
        </label>

        <label className="wide">
          搜尋關鍵字
          <small>以頓號「、」或逗號分隔，供前台搜尋比對</small>
          <input
            value={keywordsText}
            onChange={e => {
              const raw = e.target.value;
              setKeywordsText(raw);
              update(f => { f.keywords = parseKeywords(raw); });
            }}
            placeholder="停車、停車場、機車、汽車、parking"
          />
        </label>

        <label className="wide">
          資料來源網址（選填，限 http:// 或 https://）
          <input
            value={entry.source ?? ''}
            onChange={e => update(f => { f.source = e.target.value; })}
            placeholder="https://em.nuu.edu.tw/"
          />
          {sourceInvalid && <small className="danger">來源須為 http:// 或 https:// 開頭的有效網址</small>}
        </label>
      </div>

      {building && (
        <p className="block muted">
          所屬建築：
          <button type="button" className="link" onClick={() => onSelect(building.ref)}>
            {building.name} · {building.code}
          </button>
        </p>
      )}
      {en && (
        <p className="block muted">
          英文名稱（唯讀）：{en.nameEn}
        </p>
      )}
    </section>
  );
}

/**
 * 新增設施對話框（預設為停車場，可立即建立並前往插畫定位拖曳放點）。
 */
export function CreateFacilityDialog({
  draft,
  defaultCampus,
  defaultType = 'parking',
  edit,
  onClose,
  onCreated,
}: {
  draft: Bundle;
  defaultCampus: 'bajia' | 'erping';
  defaultType?: Facility['type'];
  edit: Edit;
  onClose: () => void;
  onCreated: (ref: string, goMap: boolean) => void;
}) {
  const [campus, setCampus] = useState<'bajia' | 'erping'>(defaultCampus);
  const [type, setType] = useState<Facility['type']>(defaultType);
  const [ref, setRef] = useState(() => nextFacilityRef(draft.directory, defaultCampus, defaultType));
  const [refTouched, setRefTouched] = useState(false);
  const [name, setName] = useState('');
  const [environment, setEnvironment] = useState<Facility['location']['environment']>(
    OUTDOOR_FACILITY_TYPES.has(defaultType) ? 'outdoor' : 'indoor',
  );
  const [buildingRef, setBuildingRef] = useState('');
  const [floor, setFloor] = useState('');
  const [near, setNear] = useState(
    defaultType === 'parking' ? '專屬停車場；停車證洽總務處資產經營管理組（I1-103）' : '',
  );
  const [hours, setHours] = useState('');
  const [keywordsText, setKeywordsText] = useState(() => formatKeywords(DEFAULT_FACILITY_KEYWORDS[defaultType]));
  const [source, setSource] = useState(defaultType === 'parking' ? 'https://em.nuu.edu.tw/' : '');
  const [error, setError] = useState('');

  const campusBuildings = useMemo(
    () => draft.directory.buildings.filter(b => b.campus === campus),
    [draft.directory.buildings, campus],
  );
  const selectedBuilding = campusBuildings.find(b => b.ref === buildingRef);
  const availableFloors = useMemo(() => {
    if (!selectedBuilding) return [];
    const secs = draft.directory.sections.filter(s => s.buildingRef === selectedBuilding.ref);
    return [...new Set([...selectedBuilding.floors, ...secs.flatMap(s => s.floors)].map(f => f.f))];
  }, [selectedBuilding, draft.directory.sections]);

  const handleCampusChange = (nextCampus: 'bajia' | 'erping') => {
    setCampus(nextCampus);
    setBuildingRef('');
    setFloor('');
    if (!refTouched) setRef(nextFacilityRef(draft.directory, nextCampus, type));
  };

  const handleTypeChange = (nextType: Facility['type']) => {
    setType(nextType);
    if (!refTouched) setRef(nextFacilityRef(draft.directory, campus, nextType));
    setEnvironment(OUTDOOR_FACILITY_TYPES.has(nextType) ? 'outdoor' : 'indoor');
    setKeywordsText(formatKeywords(DEFAULT_FACILITY_KEYWORDS[nextType]));
    if (nextType === 'parking' && !near.trim()) {
      setNear('專屬停車場；停車證洽總務處資產經營管理組（I1-103）');
    }
    if (nextType === 'parking' && !source.trim()) {
      setSource('https://em.nuu.edu.tw/');
    }
  };

  const submit = (goMap: boolean) => {
    const trimmedRef = ref.trim();
    const expectedPrefix = campus === 'erping' ? 'EP-' : 'BJ-';
    if (!trimmedRef.startsWith(expectedPrefix) || !SAFE_REF.test(trimmedRef)) {
      setError(`識別碼須以 ${expectedPrefix} 開頭，且僅含英數字與連字號（例如 ${nextFacilityRef(draft.directory, campus, type)}）。`);
      return;
    }
    if (entries(draft.directory).some(row => row.ref === trimmedRef)) {
      setError(`識別碼 ${trimmedRef} 已存在，請改用其他編號。`);
      return;
    }
    if (!name.trim()) {
      setError('請填寫設施名稱（例如：停車場（圖書館南側））。');
      return;
    }
    if (!near.trim()) {
      setError('請填寫位置說明。');
      return;
    }
    if (source.trim() && !isHttpUrl(source)) {
      setError('資料來源須為 http:// 或 https:// 開頭的有效網址，或留空。');
      return;
    }

    const facility = sanitizeFacility({
      ref: trimmedRef,
      campus,
      type,
      name,
      near,
      hours: hours || undefined,
      keywords: parseKeywords(keywordsText),
      location: environment === 'outdoor'
        ? { environment: 'outdoor' }
        : {
            environment,
            ...(buildingRef ? { buildingRef } : {}),
            ...(buildingRef && floor ? { floor } : {}),
          },
      source: source || undefined,
    });

    edit(copy => replaceEntry(copy, facility));
    onCreated(facility.ref, goMap);
  };

  return (
    <div className="overlay">
      <section className="dialog" role="dialog" aria-modal="true" aria-label="新增校園設施">
        <h2>新增校園設施（停車場等）</h2>
        <p className="muted">建立後會加入草稿；選擇「建立並前往插畫定位」即可直接在地圖上點選放置氣泡位置，最後按頂部「檢查並儲存」寫入正本。</p>
        {error && <p className="form-error" role="alert">{error}</p>}

        <div className="fields">
          <label>
            校區
            <select value={campus} onChange={e => handleCampusChange(e.target.value as 'bajia' | 'erping')}>
              <option value="bajia">八甲校區</option>
              <option value="erping">二坪山校區</option>
            </select>
          </label>

          <label>
            設施類型
            <select value={type} onChange={e => handleTypeChange(e.target.value as Facility['type'])}>
              {Object.entries(facilityTypes).map(([key, text]) => (
                <option key={key} value={key}>{text}</option>
              ))}
            </select>
          </label>

          <label>
            穩定識別碼（自動產生）
            <input
              value={ref}
              onChange={e => { setRef(e.target.value); setRefTouched(true); setError(''); }}
              placeholder="BJ-PARK-8"
            />
          </label>

          <label>
            室內／室外
            <select
              value={environment}
              onChange={e => setEnvironment(e.target.value as Facility['location']['environment'])}
            >
              <option value="outdoor">室外（如停車場、球場、站點）</option>
              <option value="indoor">室內（歸屬某棟建築）</option>
              <option value="unknown">尚未確認</option>
            </select>
          </label>

          <label className="wide">
            設施名稱
            <input
              value={name}
              onChange={e => { setName(e.target.value); setError(''); }}
              placeholder={type === 'parking' ? '例如：機車停車場（南大門東側）' : '請輸入名稱'}
            />
          </label>

          {environment !== 'outdoor' && (
            <>
              <label>
                所屬大樓（選填）
                <select value={buildingRef} onChange={e => { setBuildingRef(e.target.value); setFloor(''); }}>
                  <option value="">（未指定）</option>
                  {campusBuildings.map(b => (
                    <option key={b.ref} value={b.ref}>{b.name} · {b.code}</option>
                  ))}
                </select>
              </label>

              {selectedBuilding && (
                <label>
                  樓層（選填）
                  <select value={floor} onChange={e => setFloor(e.target.value)}>
                    <option value="">（未指定）</option>
                    {availableFloors.map(fl => (
                      <option key={fl} value={fl}>{fl}</option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}

          <label className="wide">
            位置說明（必填）
            <textarea
              rows={2}
              value={near}
              onChange={e => { setNear(e.target.value); setError(''); }}
              placeholder="例如：南大門東側專屬停車場；停車證洽總務處資產經營管理組（I1-103）"
            />
          </label>

          <label className="wide">
            搜尋關鍵字
            <input
              value={keywordsText}
              onChange={e => setKeywordsText(e.target.value)}
              placeholder="停車、停車場、機車、汽車、parking"
            />
          </label>

          <label>
            開放／營業時間（選填）
            <input
              value={hours}
              onChange={e => setHours(e.target.value)}
              placeholder="例如：24 小時開放"
            />
          </label>

          <label>
            資料來源網址（選填）
            <input
              value={source}
              onChange={e => { setSource(e.target.value); setError(''); }}
              placeholder="https://em.nuu.edu.tw/"
            />
          </label>
        </div>

        <div className="dialog-actions">
          <button type="button" onClick={onClose}>取消</button>
          <button type="button" onClick={() => submit(false)}>建立並檢視資料</button>
          <button type="button" className="primary" onClick={() => submit(true)}>建立並前往插畫定位 ↗</button>
        </div>
      </section>
    </div>
  );
}
