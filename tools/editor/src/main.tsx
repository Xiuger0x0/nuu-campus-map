import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { entries, label, kindLabel, formatValue, fieldNames } from './model';
import type { Entry, Bundle, Snapshot, Change } from './model';
import './style.css';
import { IllustrationEditor } from './IllustrationEditor';
import { RecordView, TimetableView, MoreDataView } from './ReadOnlyViews';
import { gapsOf, gapNames, deptLabel, HealthSummary } from './Health';
import type { Gap } from './Health';

/**
 * 校園資料工作台（2026-11-23 起以唯讀檢視為主）。
 * 名錄、業務詞、英文名稱、班車時刻、教室代碼等由 AI／資料流程直接更新 data/*.json 並跑驗證；
 * 這裡只供檢視與找缺漏，人工可做的只有：插畫氣泡定位（底圖更新後重新定位）、實景照片上傳／更換。
 * 兩者都先進草稿，按「檢查並儲存」看差異、填原因、留備份才寫入（伺服器端同樣只放行這兩類檔案）。
 */
const draftKey = 'nuu-local-directory-draft-v1';
const getBundle = (snapshot: Snapshot): Bundle => ({
  directory: snapshot.directory,
  services: snapshot.services,
  bindings: snapshot.bindings,
  illustration: snapshot.illustration,
  illustrationErping: snapshot.illustrationErping,
  namesEn: snapshot.namesEn,
  photos: snapshot.photos,
  timetable: snapshot.timetable,
  timetableErping: snapshot.timetableErping,
  classrooms: snapshot.classrooms,
});
// 地點所屬校區（八甲 BJ-、二坪山 EP-）與該校區的插畫
const campusOf = (ref: string) => (ref.startsWith('EP-') ? 'erping' : 'bajia');
const artOf = (bundle: Bundle | Snapshot, campus: string) =>
  campus === 'erping' ? bundle.illustrationErping : bundle.illustration;
const previewOf = (campus: string, ref?: string) =>
  `http://127.0.0.1:4517/?campus=${campus}&view=map${ref ? `&poi=${encodeURIComponent(ref)}` : ''}`;

function App() {
  const [base, setBase] = useState<Snapshot | null>(null),
    [draft, setDraft] = useState<Bundle | null>(null);
  const [savedDraft, setSavedDraft] = useState<{ revision: string; draft: Bundle } | null>(null);
  const [undo, setUndo] = useState<Bundle[]>([]),
    [selected, setSelected] = useState('BJ-A1');
  const [query, setQuery] = useState(''),
    [campus, setCampus] = useState('bajia');
  const [gapFilter, setGapFilter] = useState<Gap | ''>('');
  const [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  const [review, setReview] = useState<{ errors: string[]; changes: Change[] } | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false),
    [historyOpen, setHistoryOpen] = useState(false),
    [note, setNote] = useState('');
  const [mode, setMode] = useState<'directory' | 'illustration' | 'timetable' | 'more'>('directory');
  // 名錄 ↔ 插畫定位互相跳轉時要選取的標記（a:<ref>）
  const [focusKey, setFocusKey] = useState('');
  const openOnMap = (ref: string) => {
    setFocusKey('a:' + ref);
    setCampus(campusOf(ref));
    setMode('illustration');
  };
  const openRecord = (ref: string) => {
    setSelected(ref);
    setQuery('');
    setCampus(campusOf(ref));
    setMode('directory');
  };
  const dirty = !!base && !!draft && JSON.stringify(getBundle(base)) !== JSON.stringify(draft);
  const modalOpen = (reviewOpen && !!review) || historyOpen;
  useEffect(() => {
    if (!modalOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const focusable = () => [
      ...(dialog?.querySelectorAll<HTMLElement>(
        'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]',
      ) ?? []),
    ];
    focusable()[0]?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const nodes = focusable(),
        first = nodes[0],
        last = nodes[nodes.length - 1];
      if (!nodes.length) {
        event.preventDefault();
        return;
      }
      if (event.shiftKey && (document.activeElement === first || !dialog?.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog?.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', trap);
    return () => {
      document.removeEventListener('keydown', trap);
      if (previous?.isConnected) previous.focus();
    };
  }, [modalOpen]);
  async function request(path: string, body?: unknown) {
    const response = await fetch(
      `/__editor/${path}`,
      body === undefined
        ? {}
        : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Editor-Token': base?.token ?? '' },
            body: JSON.stringify(body),
          },
    );
    const value = await response.json();
    if (!response.ok) throw new Error(value.error || '操作失敗');
    return value;
  }
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '操作失敗');
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void run(async () => {
      const snapshot = (await request('snapshot')) as Snapshot;
      setBase(snapshot);
      setDraft(getBundle(snapshot));
      try {
        const cached = JSON.parse(localStorage.getItem(draftKey) || 'null');
        if (cached) setSavedDraft(cached);
      } catch {
        /* 正本不受損壞草稿影響 */
      }
    });
  }, []);
  useEffect(() => {
    if (!base || !draft || savedDraft) return;
    try {
      if (dirty) localStorage.setItem(draftKey, JSON.stringify({ revision: base.revision, draft }));
      else localStorage.removeItem(draftKey);
    } catch {
      setMessage('瀏覽器草稿備份無法使用；請匯出草稿後再關閉頁面。');
    }
  }, [draft, dirty, base, savedDraft]);
  useEffect(() => {
    if (!dirty) return;
    const prevent = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', prevent);
    return () => window.removeEventListener('beforeunload', prevent);
  }, [dirty]);
  function edit(action: (copy: Bundle) => void) {
    if (!draft) return;
    const copy = structuredClone(draft);
    try {
      action(copy);
    } catch (error) {
      setMessage((error as Error).message);
      return;
    }
    if (JSON.stringify(copy) === JSON.stringify(draft)) return;
    setUndo(history => [...history.slice(-39), draft]);
    setDraft(copy);
    setReview(null);
    setMessage('');
  }
  // 照片上傳：圖檔先存進 app/public/assets/photos/，回傳路徑後由照片區塊寫入草稿
  const sendPhoto = async (ref: string, file: File) => {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('讀取圖檔失敗'));
      reader.readAsDataURL(file);
    });
    return ((await request('photo-upload', { ref, dataUrl })) as { image: string }).image;
  };
  function exportDraft(value = draft, revision = base?.revision) {
    if (!value) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify({ revision, draft: value }, null, 2)], { type: 'application/json' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = 'nuu-directory-draft.json';
    link.click();
    URL.revokeObjectURL(url);
  }
  if (!base || !draft)
    return (
      <main className="loading">
        <h1>校園資料工作台</h1>
        <p role="status">{message || '讀取本機正本…'}</p>
        <button onClick={() => location.reload()}>重新載入</button>
      </main>
    );
  const all = entries(draft.directory);
  const entry = all.find(row => row.ref === selected);
  const q = query.normalize('NFKC').toLowerCase().trim();
  const matches = (row: Entry) =>
    row.campus === campus &&
    (!q ||
      `${row.ref} ${label(row, draft.directory)} ${JSON.stringify(row)}`.normalize('NFKC').toLowerCase().includes(q)) &&
    (!gapFilter || gapsOf(row, draft).includes(gapFilter));
  const buildings = draft.directory.buildings.filter(row => row.campus === campus);
  const photoChanged = new Set([
    ...(draft.photos?.photos ?? [])
      .filter(p => JSON.stringify(p) !== JSON.stringify(base.photos?.photos.find(b => b.ref === p.ref)))
      .map(p => p.ref),
    ...(base.photos?.photos ?? []).filter(p => !draft.photos?.photos.some(d => d.ref === p.ref)).map(p => p.ref),
  ]);
  function rowButton(row: Entry, child = false) {
    return (
      <button
        key={row.ref}
        className={`record ${selected === row.ref ? 'active' : ''} ${child ? 'child' : ''}`}
        onClick={() => setSelected(row.ref)}
      >
        <span className="record-title">
          {child && '↳ '}
          {label(row, draft!.directory)}
          {'sectionCode' in row && ` · ${row.sectionCode} 區`}
          {deptLabel(row, draft!) && <span className="dept"> · {deptLabel(row, draft!)}</span>}
        </span>
        <small>
          {row.ref}
          <span className="row-tags">
            {gapsOf(row, draft!).map(gap => (
              <span key={gap} className={`gap gap-${gap}`} title={gapNames[gap].long}>
                {gapNames[gap].short}
              </span>
            ))}
            <span>{photoChanged.has(row.ref) ? '● 草稿' : kindLabel(row)}</span>
          </span>
        </small>
      </button>
    );
  }
  return (
    <>
      <header className="top">
        <div>
          <span className="brand">
            NUU<span> / DATA</span>
          </span>
          <h1>校園資料工作台</h1>
          <span className="local">僅本機 · 檢視為主</span>
        </div>
        <a href={previewOf(campus)} target="_blank" rel="noreferrer">
          開啟導覽預覽 ↗
        </a>
      </header>
      <div className="toolbar">
        <p>
          <strong>{dirty ? '有尚未儲存的變更' : '已與正本同步'}</strong>
          <span> 資料由 AI 依來源更新；這裡可調整的只有插畫定位與實景照片</span>
        </p>
        <div>
          <button
            disabled={busy || !undo.length}
            onClick={() => {
              setDraft(undo[undo.length - 1]);
              setUndo(undo.slice(0, -1));
              setReview(null);
            }}
          >
            復原上一步
          </button>
          <button disabled={busy} onClick={() => setHistoryOpen(true)}>
            儲存紀錄
          </button>
          <button
            className="primary"
            disabled={busy || !dirty || !!savedDraft}
            onClick={() =>
              void run(async () => {
                setReview(await request('review', { ...draft, revision: base.revision }));
                setReviewOpen(true);
              })
            }
          >
            {busy ? '處理中…' : '檢查並儲存'}
          </button>
        </div>
      </div>
      <nav className="modes" aria-label="檢視模式">
        <button
          className={mode === 'directory' ? 'active' : ''}
          aria-pressed={mode === 'directory'}
          onClick={() => setMode('directory')}
        >
          名錄總覽
        </button>
        <button
          aria-pressed={mode === 'illustration'}
          className={mode === 'illustration' ? 'active' : ''}
          onClick={() => {
            setFocusKey('');
            setMode('illustration');
          }}
        >
          插畫氣泡定位
        </button>
        {(draft.timetable || draft.timetableErping) && (
          <button
            aria-pressed={mode === 'timetable'}
            className={mode === 'timetable' ? 'active' : ''}
            onClick={() => setMode('timetable')}
          >
            班車時刻
          </button>
        )}
        <button
          aria-pressed={mode === 'more'}
          className={mode === 'more' ? 'active' : ''}
          onClick={() => setMode('more')}
        >
          教室代碼・地標
        </button>
      </nav>
      {message && (
        <div className="notice" role="status">
          {message}
        </div>
      )}
      {savedDraft && (
        <div className="notice">
          <strong>
            找到上次未儲存的草稿。{savedDraft.revision !== base.revision && '正本已變更，請先匯出草稿比對。'}
          </strong>
          <button
            disabled={savedDraft.revision !== base.revision}
            onClick={() => {
              setDraft(savedDraft.draft);
              setSavedDraft(null);
            }}
          >
            繼續編輯
          </button>
          <button onClick={() => exportDraft(savedDraft.draft, savedDraft.revision)}>匯出舊草稿</button>
          <button
            onClick={() => {
              setSavedDraft(null);
              localStorage.removeItem(draftKey);
            }}
          >
            使用目前正本
          </button>
        </div>
      )}
      {mode === 'directory' && (
        <div className="layout">
          <aside className="sidebar">
            <div className="sidebar-controls">
              <label>
                校區
                <select
                  value={campus}
                  onChange={event => {
                    setCampus(event.target.value);
                    setSelected(all.find(row => row.campus === event.target.value)?.ref ?? '');
                  }}
                >
                  <option value="bajia">八甲校區</option>
                  <option value="erping">二坪山校區</option>
                </select>
              </label>
              <label className="search-label">
                找地點或單位
                <input
                  placeholder="名稱、代碼、單位、關鍵字"
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                />
              </label>
              <HealthSummary
                draft={draft}
                campus={campus}
                rows={all.filter(row => row.campus === campus)}
                filter={gapFilter}
                setFilter={setGapFilter}
              />
            </div>
            <nav aria-label="名錄">
              <h2>建築與分區</h2>
              {buildings.map(building => {
                const children = draft.directory.sections.filter(section => section.buildingRef === building.ref);
                if (!matches(building) && !children.some(matches)) return null;
                return (
                  <React.Fragment key={building.ref}>
                    {rowButton(building)}
                    {children
                      .filter(child => !q || matches(child) || matches(building))
                      .map(child => rowButton(child, true))}
                  </React.Fragment>
                );
              })}
              <h2>設施與設備</h2>
              {draft.directory.facilities.filter(matches).map(row => rowButton(row))}
            </nav>
          </aside>
          <main className="editor">
            {entry ? (
              <RecordView
                entry={entry}
                draft={draft}
                changed={photoChanged.has(entry.ref)}
                onSelect={setSelected}
                onOpenMap={openOnMap}
                previewHref={previewOf(entry.campus, entry.ref)}
                upload={{ edit, send: sendPhoto }}
              />
            ) : (
              <section className="panel">
                <h2>選擇要檢視的地點</h2>
                <p>從左側尋找建築、分區、單位或設施。</p>
              </section>
            )}
          </main>
        </div>
      )}
      {mode === 'illustration' && artOf(draft, campus) && (
        <IllustrationEditor
          key={`${campus}:${focusKey}`}
          campus={campus as 'bajia' | 'erping'}
          onCampus={value => {
            setFocusKey('');
            setCampus(value);
          }}
          bundle={draft}
          base={artOf(base, campus)}
          edit={edit}
          initialKey={focusKey}
          onOpenRecord={openRecord}
        />
      )}
      {mode === 'timetable' && <TimetableView draft={draft} />}
      {mode === 'more' && <MoreDataView draft={draft} />}
      {reviewOpen && review && (
        <div className="overlay">
          <section className="dialog large" role="dialog" aria-modal="true" aria-label="變更檢查">
            {message && (
              <p className="form-error" role="alert">
                {message}
              </p>
            )}
            <h2>{review.errors.length ? '需要修正後才能儲存' : `${review.changes.length} 項變更待確認`}</h2>
            {review.errors.length ? (
              <ul className="errors">
                {review.errors.map((error, index) => (
                  <li key={index}>{error}</li>
                ))}
              </ul>
            ) : (
              <>
                <p>以下內容將寫入本機正本並建立備份，公開網站尚未部署。</p>
                {review.changes.map((change, index) => (
                  <div className="change" key={index}>
                    <h3>
                      {change.ref} · {fieldNames[change.field] || change.field}
                    </h3>
                    <div>
                      <section>
                        <small>原本</small>
                        <pre>{formatValue(change.before)}</pre>
                      </section>
                      <section>
                        <small>修改後</small>
                        <pre>{formatValue(change.after)}</pre>
                      </section>
                    </div>
                  </div>
                ))}
                <label>
                  變更原因／資料來源
                  <input
                    value={note}
                    onChange={event => setNote(event.target.value)}
                    placeholder="例如：換新底圖後重新定位；新增圖書館實景照片"
                  />
                </label>
              </>
            )}
            <div className="dialog-actions">
              <button disabled={busy} onClick={() => setReviewOpen(false)}>
                返回編輯
              </button>
              <button
                className="primary"
                disabled={busy || !!review.errors.length || !note.trim() || !review.changes.length}
                onClick={() =>
                  void run(async () => {
                    const result = (await request('save', { ...draft, revision: base.revision, note })) as Snapshot;
                    setBase({ ...result, token: base.token });
                    setDraft(getBundle(result));
                    setUndo([]);
                    setReviewOpen(false);
                    setReview(null);
                    setNote('');
                    setMessage(result.message ?? '已儲存');
                  })
                }
              >
                {busy ? '儲存中…' : '確認儲存正本'}
              </button>
            </div>
          </section>
        </div>
      )}
      {historyOpen && (
        <div className="overlay">
          <section className="dialog" role="dialog" aria-modal="true" aria-label="儲存紀錄">
            <h2>儲存紀錄與還原</h2>
            {message && (
              <p className="form-error" role="alert">
                {message}
              </p>
            )}
            <p>
              載入某次儲存之前的插畫定位與照片清單作為草稿，仍須檢查差異才會覆寫正本。
              {dirty && '目前草稿會保留在「復原上一步」。'}
            </p>
            {!base.history.length && <p>第一次儲存後，這裡會出現紀錄。</p>}
            {base.history.map(item => (
              <article className="history" key={item.id}>
                <strong>{item.note}</strong>
                <small>
                  {new Date(item.date).toLocaleString('zh-TW')} · {item.count} 項變更 ·{' '}
                  {item.status === 'saved'
                    ? '已儲存'
                    : item.status === 'rolled-back'
                      ? '寫入失敗，已還原'
                      : '中斷或狀態未確認'}
                </small>
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const result = (await request('history', { id: item.id })) as Snapshot;
                      if (result.revision !== base.revision)
                        throw new Error('正本已有外部變更，請匯出草稿後重新載入工具。');
                      // 只還原工作台能改的兩類（插畫定位、照片清單）；其他資料以目前正本為準
                      const restored = {
                        ...getBundle(base),
                        illustration: result.illustration,
                        illustrationErping: result.illustrationErping,
                        photos: result.photos,
                      };
                      setUndo([...undo, draft]);
                      setDraft(restored);
                      setReview(null);
                      setNote(`還原：${item.note}`);
                      setHistoryOpen(false);
                      setMessage('已載入還原草稿，請檢查並儲存。');
                    })
                  }
                >
                  載入這次儲存前的資料
                </button>
              </article>
            ))}
            <div className="dialog-actions">
              <button onClick={() => exportDraft()}>匯出目前草稿（JSON）</button>
              <button onClick={() => setHistoryOpen(false)}>關閉</button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
