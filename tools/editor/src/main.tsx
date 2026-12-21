import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { entries, label, kindLabel, formatValue, fieldNames, stableEqual, mergeHistoryIllustration } from './model';
import type { Entry, Bundle, Snapshot, Change } from './model';
import './style.css';
import { IllustrationEditor } from './IllustrationEditor';
import { RecordView, TimetableView, MoreDataView } from './ReadOnlyViews';
import { CreateFacilityDialog } from './FacilityEditor';
import { gapsOf, gapNames, deptLabel, HealthSummary } from './Health';
import type { Gap } from './Health';

/**
 * 校園資料工作台（本機維護）。
 * 支援：設施（停車場等服務設施）新增／編修／刪除、插畫氣泡與地標定位、實景照片上傳／更換；
 * 建築、分區、業務詞、英文名稱、班車時刻、教室代碼仍由資料流程直接更新 data/*.json 並跑驗證。
 * 所有變更皆先進草稿，按「檢查並儲存」看差異、填原因、留備份才寫入。
 */
const draftKey = 'nuu-local-directory-draft-v1';
const getBundle = (snapshot: Snapshot): Bundle => ({ directory: snapshot.directory, services: snapshot.services, bindings: snapshot.bindings, illustration: snapshot.illustration, illustrationErping: snapshot.illustrationErping,
  namesEn: snapshot.namesEn, photos: snapshot.photos, timetable: snapshot.timetable, timetableErping: snapshot.timetableErping, classrooms: snapshot.classrooms });
// 地點所屬校區（八甲 BJ-、二坪山 EP-）與該校區的插畫
const campusOf = (ref: string) => ref.startsWith('EP-') ? 'erping' : 'bajia';
const artOf = (bundle: Bundle | Snapshot, campus: string) => campus === 'erping' ? bundle.illustrationErping : bundle.illustration;
const isMountedAdmin = location.pathname === '/admin' || location.pathname.startsWith('/admin/');
const initialCampus = new URLSearchParams(location.search).get('campus') === 'erping' ? 'erping' : 'bajia';
const previewOf = (campus: string, ref?: string) => {
  const query = `campus=${campus}&view=map${ref ? `&poi=${encodeURIComponent(ref)}` : ''}`;
  return isMountedAdmin ? `/?${query}` : `http://127.0.0.1:4517/?${query}`;
};

function summarizeChanges(changes: Change[]): string {
  if (!changes.length) return '';
  const hasLandmark = changes.some(c => c.field.includes('地標'));
  const hasAnchor = changes.some(c => c.field.includes('氣泡定位'));
  const hasFacility = changes.some(c => c.field === '新增記錄' || c.field === '移除記錄' || !c.field.includes('插畫') && c.field !== '實景照片');
  const hasPhoto = changes.some(c => c.field === '實景照片');
  const parts = [
    hasFacility && '更新設施資料',
    hasLandmark && hasAnchor ? '調整插畫氣泡與地標定位' : hasLandmark ? '調整插畫地標定位' : hasAnchor ? '調整插畫氣泡定位' : '',
    hasPhoto && '更新實景照片',
  ].filter(Boolean);
  return `${parts.length ? parts.join('、') : '更新校園資料'}（${changes.length} 項）`;
}

function App() {
  const [base, setBase] = useState<Snapshot | null>(null), [draft, setDraft] = useState<Bundle | null>(null);
  const [savedDraft, setSavedDraft] = useState<{ revision: string; draft: Bundle } | null>(null);
  const [undo, setUndo] = useState<Bundle[]>([]), [selected, setSelected] = useState(initialCampus === 'erping' ? 'EP-C1' : 'BJ-A1');
  const [query, setQuery] = useState(''), [campus, setCampus] = useState(initialCampus);
  const [gapFilter, setGapFilter] = useState<Gap | ''>('');
  const [message, setMessage] = useState(''), [messageKind, setMessageKind] = useState<'info' | 'error'>('info'), [busy, setBusy] = useState(false);
  const [review, setReview] = useState<{ errors: string[]; changes: Change[] } | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false), [historyOpen, setHistoryOpen] = useState(false), [createOpen, setCreateOpen] = useState(false), [note, setNote] = useState('');
  const [mode, setMode] = useState<'directory' | 'illustration' | 'timetable' | 'more'>('directory');
  // 名錄 ↔ 插畫定位互相跳轉時要選取的標記（a:<ref>）
  const [focusKey, setFocusKey] = useState('');
  const openOnMap = (ref: string) => { setFocusKey('a:' + ref); setCampus(campusOf(ref)); setMode('illustration'); };
  const openRecord = (ref: string) => { setSelected(ref); setQuery(''); setCampus(campusOf(ref)); setMode('directory'); };
  const dirty = !!base && !!draft && !stableEqual(getBundle(base), draft);
  const modalOpen = reviewOpen && !!review || historyOpen || createOpen;
  useEffect(() => {
    if (!modalOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const focusable = () => [...dialog?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]') ?? []];
    focusable()[0]?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const nodes = focusable(), first = nodes[0], last = nodes[nodes.length - 1];
      if (!nodes.length) { event.preventDefault(); return; }
      if (event.shiftKey && (document.activeElement === first || !dialog?.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !dialog?.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', trap);
    return () => { document.removeEventListener('keydown', trap); if (previous?.isConnected) previous.focus(); };
  }, [modalOpen]);
  async function request(path: string, body?: unknown, tokenOverride?: string): Promise<unknown> {
    const token = tokenOverride ?? base?.token ?? '';
    const response = await fetch(`/__editor/${path}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Editor-Token': token }, body: JSON.stringify(body) });
    const value = await response.json().catch(() => ({ error: `伺服器回應異常（HTTP ${response.status}）` }));
    // 開發伺服器重啟會換發新工作階段 token：若正本版本未變，自動刷新 token 重試一次，避免無故失敗
    if (!response.ok && response.status === 403 && body !== undefined && tokenOverride === undefined && base && String(value.error || '').includes('工作階段失效')) {
      const freshResp = await fetch('/__editor/snapshot');
      if (freshResp.ok) {
        const fresh = await freshResp.json() as Snapshot;
        if (fresh.token && fresh.token !== token) {
          setBase(prev => prev ? { ...prev, token: fresh.token } : fresh);
          if (fresh.revision === base.revision) {
            return request(path, body, fresh.token);
          }
          throw new Error('正本已被其他操作修改（且工作階段已重整）。請先「匯出目前草稿」，再重新載入正本比對。');
        }
      }
    }
    if (!response.ok) throw new Error(value.error || '操作失敗');
    return value;
  }
  async function run(action: () => Promise<void>) {
    setBusy(true); setMessage(''); setMessageKind('info');
    try { await action(); } catch (error) { setMessage(error instanceof Error ? error.message : '操作失敗'); setMessageKind('error'); }
    finally { setBusy(false); }
  }
  useEffect(() => { void run(async () => {
    const snapshot = await request('snapshot') as Snapshot;
    setBase(snapshot); setDraft(getBundle(snapshot));
    const initialList = entries(snapshot.directory).filter(row => row.campus === initialCampus);
    if (initialList.length && !initialList.some(row => row.ref === selected)) setSelected(initialList[0].ref);
    try {
      const cached = JSON.parse(localStorage.getItem(draftKey) || 'null');
      if (cached?.draft) {
        if (cached.revision === snapshot.revision && stableEqual(cached.draft, getBundle(snapshot))) {
          localStorage.removeItem(draftKey);
        } else {
          setSavedDraft(cached);
        }
      }
    } catch { /* 正本不受損壞草稿影響 */ }
  }); }, []);
  useEffect(() => {
    if (!base || !draft || savedDraft) return;
    try { if (dirty) localStorage.setItem(draftKey, JSON.stringify({ revision: base.revision, draft })); else localStorage.removeItem(draftKey); } catch { setMessage('瀏覽器草稿備份無法使用；請匯出草稿後再關閉頁面。'); setMessageKind('error'); }
  }, [draft, dirty, base, savedDraft]);
  useEffect(() => {
    if (!dirty) return;
    const prevent = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', prevent);
    return () => window.removeEventListener('beforeunload', prevent);
  }, [dirty]);
  function edit(action: (copy: Bundle) => void) {
    if (!draft) return;
    const copy = structuredClone(draft);
    try { action(copy); } catch (error) { setMessage((error as Error).message); setMessageKind('error'); return; }
    if (stableEqual(copy, draft)) return;
    setUndo(history => [...history.slice(-39), draft]); setDraft(copy); setReview(null); setMessage('');
  }
  // 照片上傳：在瀏覽器端自動縮至寬 800px 以內並轉 WebP（減少手機原圖體積），存進 app/public/assets/photos/
  const sendPhoto = async (ref: string, file: File) => {
    const readRaw = () => new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('讀取圖檔失敗'));
      reader.readAsDataURL(file);
    });
    const optimizeImage = async (): Promise<string> => {
      const url = URL.createObjectURL(file);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('無法解析圖片內容'));
          el.src = url;
        });
        const maxWidth = 800;
        const scale = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
        const width = Math.max(1, Math.round(img.naturalWidth * scale));
        const height = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return readRaw();
        ctx.drawImage(img, 0, 0, width, height);
        const webp = canvas.toDataURL('image/webp', 0.84);
        if (webp.startsWith('data:image/webp;base64,')) return webp;
        return canvas.toDataURL('image/jpeg', 0.86);
      } catch {
        return readRaw();
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    const dataUrl = await optimizeImage();
    return (await request('photo-upload', { ref, dataUrl }) as { image: string }).image;
  };
  function exportDraft(value = draft, revision = base?.revision) {
    if (!value) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify({ revision, draft: value }, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'nuu-directory-draft.json'; link.click(); URL.revokeObjectURL(url);
  }
  const submitSave = () => {
    if (!base || !draft || !review || busy || review.errors.length || !note.trim() || !review.changes.length) return;
    void run(async () => {
      const result = await request('save', { ...draft, revision: base.revision, note }) as Snapshot;
      setBase(prev => ({ ...result, token: result.token ?? prev?.token }));
      setDraft(getBundle(result));
      setUndo([]);
      setReviewOpen(false);
      setReview(null);
      setNote('');
      setSavedDraft(null);
      try { localStorage.removeItem(draftKey); } catch { /* ignore */ }
      setMessage(result.message ?? '已儲存');
      setMessageKind('info');
    });
  };
  if (!base || !draft) return <main className="loading"><h1>校園資料工作台</h1><p role="status">{message || '讀取本機正本…'}</p><button onClick={() => location.reload()}>重新載入</button></main>;
  const all = entries(draft.directory);
  const entry = all.find(row => row.ref === selected);
  const q = query.normalize('NFKC').toLowerCase().trim();
  const matches = (row: Entry) => row.campus === campus && (!q || `${row.ref} ${label(row, draft.directory)} ${JSON.stringify(row)}`.normalize('NFKC').toLowerCase().includes(q)) && (!gapFilter || gapsOf(row, draft).includes(gapFilter));
  const buildings = draft.directory.buildings.filter(row => row.campus === campus);
  const photoChanged = new Set([
    ...(draft.photos?.photos ?? []).filter(p => !stableEqual(p, base.photos?.photos.find(b => b.ref === p.ref))).map(p => p.ref),
    ...(base.photos?.photos ?? []).filter(p => !draft.photos?.photos.some(d => d.ref === p.ref)).map(p => p.ref),
  ]);
  const facilityChanged = new Set([
    ...draft.directory.facilities.filter(f => !stableEqual(f, base.directory.facilities.find(b => b.ref === f.ref))).map(f => f.ref),
    ...base.directory.facilities.filter(f => !draft.directory.facilities.some(d => d.ref === f.ref)).map(f => f.ref),
  ]);
  function rowButton(row: Entry, child = false) {
    const isDraft = photoChanged.has(row.ref) || facilityChanged.has(row.ref);
    return <button key={row.ref} className={`record ${selected === row.ref ? 'active' : ''} ${child ? 'child' : ''}`} onClick={() => setSelected(row.ref)}><span className="record-title">{child && '↳ '}{label(row, draft!.directory)}{'sectionCode' in row && ` · ${row.sectionCode} 區`}{deptLabel(row, draft!) && <span className="dept"> · {deptLabel(row, draft!)}</span>}</span><small>{row.ref}<span className="row-tags">{gapsOf(row, draft!).map(gap => <span key={gap} className={`gap gap-${gap}`} title={gapNames[gap].long}>{gapNames[gap].short}</span>)}<span>{isDraft ? '● 草稿' : kindLabel(row)}</span></span></small></button>;
  }
  return <>
    <header className="top"><div><span className="brand">NUU<span> / DATA</span></span><h1>校園資料工作台</h1><span className="local">僅本機 · 設施與定位維護</span></div>{isMountedAdmin ? <a href={previewOf(campus)}>← 返回校園地圖</a> : <a href={previewOf(campus)} target="_blank" rel="noreferrer">開啟導覽預覽 ↗</a>}</header>
    <div className="toolbar"><p><strong>{dirty ? '有尚未儲存的變更' : '已與正本同步'}</strong><span>{savedDraft ? '上方有上次未儲存的舊草稿待處理；處理後或直接按「檢查並儲存」可儲存目前變更' : ' 這裡可新增／編修設施（如停車場）、調整插畫定位與上傳實景照片；建築與課表由資料流程更新'}</span></p><div><button disabled={busy || !undo.length} onClick={() => { setDraft(undo[undo.length - 1]); setUndo(undo.slice(0, -1)); setReview(null); }}>復原上一步</button><button disabled={busy} onClick={() => setHistoryOpen(true)}>儲存紀錄</button><button className="primary" disabled={busy || !dirty} onClick={() => void run(async () => {
      const result = await request('review', { ...draft, revision: base.revision }) as { errors: string[]; changes: Change[] };
      setReview(result);
      if (!result.errors.length && result.changes.length && !note.trim()) {
        setNote(summarizeChanges(result.changes));
      }
      setReviewOpen(true);
    })}>{busy ? '處理中…' : '檢查並儲存'}</button></div></div>
    {message && <div className={`notice notice-sticky${messageKind === 'error' ? ' is-error' : ''}`} role={messageKind === 'error' ? 'alert' : 'status'}><span>{message}</span><div className="notice-actions">{message.includes('正本已被') && <><button type="button" onClick={() => exportDraft()}>匯出目前草稿</button><button type="button" onClick={() => location.reload()}>重新載入正本</button></>}<button type="button" onClick={() => setMessage('')}>關閉</button></div></div>}
    {savedDraft && <div className="notice"><span><strong>找到上次未儲存的草稿。{savedDraft.revision !== base.revision && '正本已變更，請先匯出草稿比對。'}</strong></span><div className="notice-actions"><button disabled={savedDraft.revision !== base.revision} onClick={() => { setDraft(savedDraft.draft); setSavedDraft(null); }}>繼續編輯舊草稿</button><button onClick={() => exportDraft(savedDraft.draft, savedDraft.revision)}>匯出舊草稿</button><button onClick={() => { setSavedDraft(null); localStorage.removeItem(draftKey); }}>忽略舊草稿</button></div></div>}
    <nav className="modes" aria-label="檢視模式"><button className={mode === 'directory' ? 'active' : ''} aria-pressed={mode === 'directory'} onClick={() => setMode('directory')}>名錄總覽</button><button aria-pressed={mode === 'illustration'} className={mode === 'illustration' ? 'active' : ''} onClick={() => { setFocusKey(''); setMode('illustration'); }}>插畫氣泡定位</button>{(draft.timetable || draft.timetableErping) && <button aria-pressed={mode === 'timetable'} className={mode === 'timetable' ? 'active' : ''} onClick={() => setMode('timetable')}>班車時刻</button>}<button aria-pressed={mode === 'more'} className={mode === 'more' ? 'active' : ''} onClick={() => setMode('more')}>教室代碼・地標</button></nav>
    {mode === 'directory' && <div className="layout">
      <aside className="sidebar"><div className="sidebar-controls"><label>校區<select value={campus} onChange={event => { setCampus(event.target.value); setSelected(all.find(row => row.campus === event.target.value)?.ref ?? ''); }}><option value="bajia">八甲校區</option><option value="erping">二坪山校區</option></select></label><label className="search-label">找地點或單位<input placeholder="名稱、代碼、單位、關鍵字" value={query} onChange={event => setQuery(event.target.value)} /></label><button type="button" className="primary add" onClick={() => setCreateOpen(true)}>＋ 新增設施（停車場等）</button><HealthSummary draft={draft} campus={campus} rows={all.filter(row => row.campus === campus)} filter={gapFilter} setFilter={setGapFilter} /></div>
        <nav aria-label="名錄"><h2>建築與分區</h2>{buildings.map(building => {
          const children = draft.directory.sections.filter(section => section.buildingRef === building.ref);
          if (!matches(building) && !children.some(matches)) return null;
          return <React.Fragment key={building.ref}>{rowButton(building)}{children.filter(child => !q || matches(child) || matches(building)).map(child => rowButton(child, true))}</React.Fragment>;
        })}<h2>設施與設備</h2>{draft.directory.facilities.filter(matches).map(row => rowButton(row))}</nav></aside>
      <main className="editor">{entry ? <RecordView entry={entry} draft={draft} changed={photoChanged.has(entry.ref)} facilityChanged={facilityChanged.has(entry.ref)} onSelect={setSelected} onOpenMap={openOnMap} onDeleted={() => { const next = all.find(r => r.campus === campus && r.ref !== entry.ref); setSelected(next?.ref ?? ''); }} previewHref={previewOf(entry.campus, entry.ref)} sameTab={isMountedAdmin} upload={{ edit, send: sendPhoto }} />
        : <section className="panel"><h2>選擇要檢視的地點</h2><p>從左側尋找建築、分區、單位或設施，或按「＋ 新增設施（停車場等）」建立新停車場與服務點。</p></section>}</main>
    </div>}
    {mode === 'illustration' && artOf(draft, campus) && <IllustrationEditor key={`${campus}:${focusKey}`} campus={campus as 'bajia' | 'erping'} onCampus={value => { setFocusKey(''); setCampus(value); }} bundle={draft} base={artOf(base, campus)} edit={edit} initialKey={focusKey} onOpenRecord={openRecord} onAddFacility={() => setCreateOpen(true)} />}
    {mode === 'timetable' && <TimetableView draft={draft} />}
    {mode === 'more' && <MoreDataView draft={draft} />}
    {createOpen && <CreateFacilityDialog draft={draft} defaultCampus={campus as 'bajia' | 'erping'} edit={edit} onClose={() => setCreateOpen(false)} onCreated={(ref, goMap) => { setCreateOpen(false); setCampus(campusOf(ref)); setSelected(ref); if (goMap) { setFocusKey('a:' + ref); setMode('illustration'); } else { setMode('directory'); } }} />}
    {reviewOpen && review && <div className="overlay"><section className="dialog large" role="dialog" aria-modal="true" aria-label="變更檢查">{message && <p className="form-error" role="alert">{message}</p>}<h2>{review.errors.length ? '需要修正後才能儲存' : `${review.changes.length} 項變更待確認`}</h2>{review.errors.length ? <ul className="errors">{review.errors.map((error, index) => <li key={index}>{error}</li>)}</ul> : <><p>以下內容將寫入本機正本並建立備份，公開網站尚未部署。</p>{review.changes.map((change, index) => <div className="change" key={index}><h3>{change.ref} · {fieldNames[change.field] || change.field}</h3><div><section><small>原本</small><pre>{formatValue(change.before)}</pre></section><section><small>修改後</small><pre>{formatValue(change.after)}</pre></section></div></div>)}<label>變更原因／資料來源（必填）<input value={note} onChange={event => setNote(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); submitSave(); } }} placeholder="例如：新增八甲停車場並完成插畫定位" />{!note.trim() && <small className="danger">請先填寫簡短原因才能啟用儲存按鈕</small>}</label></>}
      <div className="dialog-actions"><button disabled={busy} onClick={() => setReviewOpen(false)}>返回編輯</button><button className="primary" disabled={busy || !!review.errors.length || !note.trim() || !review.changes.length} onClick={submitSave}>{busy ? '儲存中…' : '確認儲存正本'}</button></div></section></div>}
    {historyOpen && <div className="overlay"><section className="dialog" role="dialog" aria-modal="true" aria-label="儲存紀錄"><h2>儲存紀錄與還原</h2>{message && <p className="form-error" role="alert">{message}</p>}<p>載入某次儲存之前的設施資料、插畫定位與照片清單作為草稿，仍須檢查差異才會覆寫正本。{dirty && '目前草稿會保留在「復原上一步」。'}</p>{!base.history.length && <p>第一次儲存後，這裡會出現紀錄。</p>}{base.history.map(item => <article className="history" key={item.id}><strong>{item.note}</strong><small>{new Date(item.date).toLocaleString('zh-TW')} · {item.count} 項變更 · {item.status === 'saved' ? '已儲存' : item.status === 'rolled-back' ? '寫入失敗，已還原' : '中斷或狀態未確認'}</small><button disabled={busy} onClick={() => void run(async () => {
      const result = await request('history', { id: item.id }) as Snapshot;
      if (result.revision !== base.revision) throw new Error('正本已有外部變更，請匯出草稿後重新載入工具。');
      // 還原工作台可寫範圍（設施清單、插畫定位與地標座標、照片清單）；保留目前地標定義與建築名錄
      const baseBundle = getBundle(base);
      const restoredFacilities = result.directory.facilities;
      const validRefs = new Set([...baseBundle.directory.buildings, ...baseBundle.directory.sections, ...restoredFacilities].map(r => r.ref));
      const restored = {
        ...baseBundle,
        directory: { ...baseBundle.directory, facilities: restoredFacilities },
        illustration: mergeHistoryIllustration(baseBundle.illustration, result.illustration, validRefs),
        illustrationErping: mergeHistoryIllustration(baseBundle.illustrationErping, result.illustrationErping, validRefs),
        photos: result.photos ? { ...result.photos, photos: result.photos.photos.filter(p => validRefs.has(p.ref)) } : baseBundle.photos,
        ...(baseBundle.namesEn ? { namesEn: { ...baseBundle.namesEn, names: baseBundle.namesEn.names.filter(n => validRefs.has(n.ref)) } } : {}),
        ...(baseBundle.bindings ? { bindings: { ...baseBundle.bindings, points: (baseBundle.bindings.points ?? []).filter(p => validRefs.has(p.ref)) } } : {}),
      };
      setUndo([...undo, draft]); setDraft(restored); setReview(null); setNote(`還原：${item.note}`); setHistoryOpen(false); setMessage('已載入還原草稿，請檢查並儲存。'); setMessageKind('info');
    })}>載入這次儲存前的資料</button></article>)}<div className="dialog-actions"><button onClick={() => exportDraft()}>匯出目前草稿（JSON）</button><button onClick={() => setHistoryOpen(false)}>關閉</button></div></section></div>}
  </>;
}
createRoot(document.getElementById('root')!).render(<App />);
