import React, { useEffect, useMemo, useRef, useState } from 'react';
import { entries, label, isFacility, kindLabel } from './model';
import type { Bundle, Entry } from './model';
import { createDataProvider } from '../../../app/src/data/dataProvider';
import { MapMarkers } from '../../../app/src/ui/MapMarkers';
import { markerMetrics } from '../../../app/src/ui/illustrationCamera';
import { frameView, zoomLimits } from '../../../app/src/ui/illustrationFrame';
import type { CampusIllustration } from '../../../app/src/data/types';

type Key = string; // a:<ref> 為建築或設施、l:<id> 為地標
type Drag = { key: Key; pointer: number; x: number; y: number; moved: boolean; offset: [number, number] };
const clamp = (v: number) => Math.min(1, Math.max(0, Number(v.toFixed(4))));
// 確認日期用本地日期（YYYY-MM-DD）
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
type Point = { x: number; y: number; status: 'draft' | 'confirmed'; confirmedAt?: string };
// 位置一變就回到草稿：確認的是「這個位置對應到正確的建築」，移動後要重新確認
const unconfirm = (p: Point) => {
  p.status = 'draft';
  delete p.confirmedAt;
};
// 預覽裝置：前台標記大小依視窗比例而變（markerMetrics），工作台以同樣的算法模擬，讓這裡看到的大小與重疊結果和用戶一致。
// 視窗高度已扣掉前台頂部工具列（桌面 64px、手機 108px）。
const DEVICES = {
  desktop: { label: '桌面 1440×900', viewport: [1440, 836] as [number, number] },
  mobile: { label: '手機 390×844', viewport: [390, 736] as [number, number] },
};
const LAYERS = ['dining', 'teaching', 'admin', 'service'] as const;

/**
 * 插畫氣泡定位：底圖上的標記由前台同一個元件（MapMarkers）繪製——建築白框、地標深色框、設施小圖示。
 * 兩種模式：
 * - 拖曳（預設）：每棟、每個設施都畫在原位，可拖曳；方向鍵微調 1 像素（Shift 10 像素）；未定位的地點先在左側選取，再點底圖放置。
 * - 前台樣貌：依預覽裝置與縮放倍率，畫出前台實際排版（學院收合、小幅移位、代碼小圖釘、次級設施收起），只看不拖曳。
 * 儲存沿用工作台的「檢查並儲存」：列出差異、填寫原因、留備份並重產網站資料。
 */
export function IllustrationEditor({
  bundle,
  base,
  edit,
  initialKey = '',
  onOpenRecord,
  campus = 'bajia',
  onCampus,
}: {
  bundle: Bundle;
  base?: Bundle['illustration'];
  edit: (action: (copy: Bundle) => void) => void;
  initialKey?: Key;
  onOpenRecord?: (ref: string) => void;
  campus?: 'bajia' | 'erping';
  onCampus?: (campus: 'bajia' | 'erping') => void;
}) {
  // 八甲 illustration、二坪山 illustrationErping（ADR-043）
  const artKey = campus === 'erping' ? 'illustrationErping' : 'illustration';
  const art = bundle[artKey]!;
  const [selected, setSelected] = useState<Key>(initialKey);
  // 從名錄跳過來時，把選取的標記捲到畫面中央
  useEffect(() => {
    if (!initialKey) return;
    document
      .querySelector(`.ie-map [data-key="${CSS.escape(initialKey)}"]`)
      ?.scrollIntoView({ block: 'center', inline: 'center' });
  }, [initialKey]);
  const [query, setQuery] = useState('');
  const [drag, setDrag] = useState<Drag | null>(null);
  const [zoom, setZoom] = useState(1);
  const [device, setDevice] = useState<keyof typeof DEVICES>('desktop');
  // 前台樣貌：看前台實際排版（只看不拖曳）；倍率相對前台開場（蓋滿畫面＝1）
  const [preview, setPreview] = useState(false);
  const [previewZoom, setPreviewZoom] = useState<'min' | '1' | '1.25' | 'max'>('1');
  const svg = useRef<SVGSVGElement>(null);
  // 按下標記後指標由底圖接管，接著的 click 會落在底圖上；用這個旗標略過那一次，避免剛選的標記被取消
  const grabbed = useRef(false);
  const rows = entries(bundle.directory).filter(row => row.campus === campus);
  const rowOf = (ref: string) => rows.find(row => row.ref === ref);
  // 與前台同樣的名錄結果（含設施分類、英文名以外的所有欄位）
  const results = useMemo(
    () => createDataProvider(bundle.directory, null, bundle.services.services, null, campus).search(''),
    [bundle.directory, bundle.services, campus],
  );
  const nameCount = new Map<string, number>();
  for (const a of art.anchors) {
    const r = rowOf(a.ref);
    if (r && !isFacility(r))
      nameCount.set(label(r, bundle.directory), (nameCount.get(label(r, bundle.directory)) ?? 0) + 1);
  }
  const codeOf = (row: Entry) => (isFacility(row) ? '' : row.code);
  const nameFor = (ref: string) => {
    const r = rowOf(ref);
    if (!r) return ref;
    if (isFacility(r)) return r.name;
    const n = label(r, bundle.directory);
    return (nameCount.get(n) ?? 0) > 1 && codeOf(r) ? `${n} ${codeOf(r)}` : n;
  };
  const landmarks = art.landmarks ?? [];
  const pointOf = (key: Key) =>
    key.startsWith('a:') ? art.anchors.find(a => a.ref === key.slice(2)) : landmarks.find(l => l.id === key.slice(2));
  const baseOf = (key: Key) =>
    key.startsWith('a:')
      ? base?.anchors.find(a => a.ref === key.slice(2))
      : base?.landmarks?.find(l => l.id === key.slice(2));
  const changed = (key: Key) => {
    const p = pointOf(key),
      b = baseOf(key);
    return !!p !== !!b || (!!p && !!b && (p.x !== b.x || p.y !== b.y || p.status !== b.status));
  };
  const isConfirmed = (key: Key) => pointOf(key)?.status === 'confirmed';
  function setConfirmed(key: Key, confirmed: boolean) {
    edit(copy => {
      const ill = copy[artKey]!;
      const p: Point | undefined = key.startsWith('a:')
        ? ill.anchors.find(a => a.ref === key.slice(2))
        : ill.landmarks?.find(l => l.id === key.slice(2));
      if (!p) return;
      if (confirmed) {
        p.status = 'confirmed';
        p.confirmedAt = today();
      } else unconfirm(p);
    });
  }

  function move(key: Key, x: number, y: number) {
    if (![x, y].every(v => Number.isFinite(v))) return;
    const nx = clamp(x),
      ny = clamp(y);
    edit(copy => {
      const ill = copy[artKey]!;
      if (key.startsWith('l:')) {
        const mark = ill.landmarks?.find(l => l.id === key.slice(2));
        if (mark && (mark.x !== nx || mark.y !== ny)) {
          mark.x = nx;
          mark.y = ny;
          unconfirm(mark);
        }
        return;
      }
      const ref = key.slice(2);
      const index = ill.anchors.findIndex(a => a.ref === ref);
      if (index === -1) ill.anchors.push({ ref, x: nx, y: ny, status: 'draft', source: 'illustration-layout' });
      else {
        // 保留既有欄位；自動排的初始位置一經手動調整，就拿掉「待調整」說明
        const { note, ...rest } = ill.anchors[index];
        if (ill.anchors[index].x === nx && ill.anchors[index].y === ny) return;
        const next = { ...(note?.startsWith('初始位置') ? rest : ill.anchors[index]), x: nx, y: ny };
        unconfirm(next);
        ill.anchors[index] = next;
      }
    });
  }
  // 螢幕座標 → 圖片比例座標（經 SVG 的轉換矩陣，縮放與捲動都正確）
  const toRatio = (event: { clientX: number; clientY: number }): [number, number] => {
    const el = svg.current!,
      m = el.getScreenCTM()!.inverse();
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(m);
    return [p.x / art.width, p.y / art.height];
  };
  const step = (event: React.KeyboardEvent, key: Key) => {
    const p = pointOf(key);
    const d = (
      { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>
    )[event.key];
    if (!p || !d) return;
    event.preventDefault();
    const px = event.shiftKey ? 10 : 1;
    move(key, p.x + (d[0] * px) / art.width, p.y + (d[1] * px) / art.height);
  };

  // 拖曳中的位置先套在顯示用的副本上，放開才寫入草稿
  const shownArt: CampusIllustration = useMemo(() => {
    if (!drag?.moved) return art;
    const copy = structuredClone(art);
    const p = drag.key.startsWith('a:')
      ? copy.anchors.find(a => a.ref === drag.key.slice(2))
      : copy.landmarks?.find(l => l.id === drag.key.slice(2));
    if (p) {
      p.x = drag.x;
      p.y = drag.y;
    }
    return copy;
  }, [art, drag]);

  // 前台同樣的標記尺寸：依預覽裝置的視窗算 markerScale
  const limits = zoomLimits([art.width, art.height], DEVICES[device].viewport, art.bounds);
  const frontZoom = !preview
    ? 1
    : previewZoom === 'min'
      ? limits.min
      : previewZoom === 'max'
        ? limits.max
        : Number(previewZoom);
  const view = frameView(
    [art.width, art.height],
    DEVICES[device].viewport,
    [0.5, 0.5],
    undefined,
    frontZoom,
    art.bounds,
  );
  const { worldScale: markerScale, hitSide } = markerMetrics(view.scale, view.fitScale);
  // 與前台同一條門檻：放大 1.25 倍以上才畫次級設施與代碼角標
  const detailed = view.zoom >= 1.25;

  const q = query.normalize('NFKC').toLowerCase().trim();
  const match = (text: string) => !q || text.normalize('NFKC').toLowerCase().includes(q);
  const placed = rows.filter(row => !isFacility(row) && art.anchors.some(a => a.ref === row.ref));
  const placedFacilities = rows.filter(row => isFacility(row) && art.anchors.some(a => a.ref === row.ref));
  const unplaced = rows.filter(
    row => !art.anchors.some(a => a.ref === row.ref) && (isFacility(row) || row.kind !== 'building_section'),
  );
  const active = selected ? pointOf(selected) : undefined;
  const pin = selected ? (drag?.key === selected && drag.moved ? drag : active) : undefined;
  const activeName = selected.startsWith('l:')
    ? landmarks.find(l => l.id === selected.slice(2))?.name
    : selected
      ? nameFor(selected.slice(2))
      : '';
  const listItem = (key: Key, title: string, sub: string) => (
    <button
      key={key}
      type="button"
      className={`record ${selected === key ? 'active' : ''}`}
      onClick={() => setSelected(key)}
    >
      <span className="record-title">{title}</span>
      <small>
        {sub}
        {pointOf(key) && (isConfirmed(key) ? <span className="ie-ok"> ✓ 已確認</span> : <span> · 待確認</span>)}
        {changed(key) && <span className="ie-dot"> ● 已變更</span>}
      </small>
    </button>
  );

  return (
    <div className="layout illustration-layout">
      <aside className="sidebar">
        <div className="sidebar-controls">
          {onCampus && (
            <label>
              插畫校區
              <select value={campus} onChange={event => onCampus(event.target.value as 'bajia' | 'erping')}>
                <option value="bajia">八甲校區</option>
                <option value="erping">二坪山校區（暫用草稿）</option>
              </select>
            </label>
          )}
          <label className="search-label">
            找地點
            <input value={query} onChange={event => setQuery(event.target.value)} placeholder="名稱或代碼" />
          </label>
          <p className="muted">
            {preview
              ? '前台樣貌：依預覽裝置與倍率畫出用戶實際看到的排版——同學院放不下時收成一個氣泡、擠的氣泡小幅移位並以短線連回原點、仍放不下的縮成代碼小圖釘；沒放大時 ATM、停車場等次級設施先不畫。這個模式只看不拖曳。'
              : '拖曳模式：每棟、每個設施都畫在原位（不收合、不移位），大小依預覽裝置。拖曳調整位置；選取後方向鍵微調 1 像素，Shift＋方向鍵 10 像素。想確認手機上會不會擠，開啟上方「前台樣貌」。'}
          </p>
        </div>
        <p className="ie-progress">
          位置已確認 {[...art.anchors, ...landmarks].filter(p => p.status === 'confirmed').length}／
          {art.anchors.length + landmarks.length}
          {art.status === 'final' ? '・底圖為定稿' : '・底圖仍為概念稿'}
        </p>
        <nav aria-label="插畫定位清單">
          <h2>建築氣泡（{placed.length}）</h2>
          {placed
            .filter(row => match(`${row.ref} ${label(row, bundle.directory)}`))
            .map(row => listItem('a:' + row.ref, nameFor(row.ref), `${row.ref} · ${kindLabel(row)}`))}
          <h2>設施點（{placedFacilities.length}）</h2>
          {placedFacilities
            .filter(row => match(`${row.ref} ${nameFor(row.ref)}`))
            .map(row =>
              listItem(
                'a:' + row.ref,
                nameFor(row.ref),
                `${row.ref} · ${art.anchors.find(a => a.ref === row.ref)?.note?.startsWith('初始位置') ? '初始位置，待調整' : '已手動定位'}`,
              ),
            )}
          <h2>地標（{landmarks.length}）</h2>
          {landmarks.filter(l => match(`${l.id} ${l.name}`)).map(l => listItem('l:' + l.id, l.name, '只能調整位置'))}
          <h2>尚未定位（{unplaced.length}）</h2>
          {unplaced
            .filter(row => match(`${row.ref} ${nameFor(row.ref)}`))
            .map(row => listItem('a:' + row.ref, nameFor(row.ref), `${row.ref} · ${kindLabel(row)}`))}
        </nav>
      </aside>
      <main className="editor ie-main">
        <div className="ie-toolbar">
          <div className="ie-current">
            {selected ? (
              <>
                <strong>{activeName}</strong>
                {active ? (
                  <span>
                    水平 {active.x}・垂直 {active.y}
                  </span>
                ) : (
                  <span className="ie-hint">點底圖放置這個標記</span>
                )}
                {active && (
                  <button
                    type="button"
                    aria-pressed={isConfirmed(selected)}
                    title="確認插畫上這個位置對應到正確的建築或設施（不是導航定位）；之後再移動會自動取消確認"
                    onClick={() => setConfirmed(selected, !isConfirmed(selected))}
                  >
                    {isConfirmed(selected) ? '✓ 已確認位置（點此取消）' : '確認位置正確'}
                  </button>
                )}
                {active && selected.startsWith('a:') && (
                  <button
                    type="button"
                    className="danger"
                    onClick={() => {
                      const ref = selected.slice(2);
                      edit(copy => {
                        copy[artKey]!.anchors = copy[artKey]!.anchors.filter(a => a.ref !== ref);
                      });
                    }}
                  >
                    移除定位
                  </button>
                )}
                {changed(selected) && baseOf(selected) && (
                  <button
                    type="button"
                    onClick={() => {
                      // 位置與確認狀態一起還原成正本
                      const b = structuredClone(baseOf(selected)!);
                      edit(copy => {
                        const ill = copy[artKey]!;
                        if (selected.startsWith('a:')) {
                          const i = ill.anchors.findIndex(a => a.ref === selected.slice(2));
                          if (i !== -1) ill.anchors[i] = b as (typeof ill.anchors)[number];
                        } else if (ill.landmarks) {
                          const i = ill.landmarks.findIndex(l => l.id === selected.slice(2));
                          if (i !== -1) ill.landmarks[i] = b as (typeof ill.landmarks)[number];
                        }
                      });
                    }}
                  >
                    還原
                  </button>
                )}
                {onOpenRecord && selected.startsWith('a:') && rowOf(selected.slice(2)) && (
                  <button type="button" onClick={() => onOpenRecord(selected.slice(2))}>
                    編輯名錄資料 ↗
                  </button>
                )}
              </>
            ) : (
              <span className="ie-hint">選取標記，或從左側選尚未定位的地點</span>
            )}
          </div>
          <div className="ie-options">
            <label className="ie-zoom">
              預覽裝置
              <select value={device} onChange={event => setDevice(event.target.value as keyof typeof DEVICES)}>
                {Object.entries(DEVICES).map(([k, d]) => (
                  <option key={k} value={k}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="ie-toggle">
              <input
                type="checkbox"
                checked={preview}
                onChange={event => {
                  setPreview(event.target.checked);
                  setDrag(null);
                }}
              />
              前台樣貌
            </label>
            {preview && (
              <label className="ie-zoom">
                前台倍率
                <select
                  value={previewZoom}
                  onChange={event => setPreviewZoom(event.target.value as typeof previewZoom)}
                >
                  <option value="min">看全圖</option>
                  <option value="1">開場（1 倍）</option>
                  <option value="1.25">放大 1.25 倍</option>
                  <option value="max">放到最大</option>
                </select>
              </label>
            )}
            <label className="ie-zoom">
              顯示比例
              <select value={zoom} onChange={event => setZoom(Number(event.target.value))}>
                <option value={1}>符合寬度</option>
                <option value={1.5}>150%</option>
                <option value={2}>200%</option>
              </select>
            </label>
          </div>
        </div>
        <div className="ie-scroll">
          <svg
            ref={svg}
            className={`ie-map ${selected && !active && !preview ? 'placing' : ''}${preview ? ' is-preview' : ''}`}
            viewBox={`0 0 ${art.width} ${art.height}`}
            style={{ width: `${zoom * 100}%` }}
            role="group"
            aria-label={`${campus === 'erping' ? '二坪山' : '八甲'}校區插畫與標記`}
            onClick={event => {
              if (grabbed.current) {
                grabbed.current = false;
                return;
              }
              if (preview) return;
              if (selected && !active) {
                const [x, y] = toRatio(event);
                move(selected, x, y);
              } else if (!(event.target as Element).closest('[data-key]')) setSelected('');
            }}
            onPointerMove={event => {
              if (!drag || drag.pointer !== event.pointerId) return;
              const [x, y] = toRatio(event);
              setDrag({ ...drag, x: clamp(x - drag.offset[0]), y: clamp(y - drag.offset[1]), moved: true });
            }}
            onPointerUp={event => {
              if (drag?.moved && drag.pointer === event.pointerId) move(drag.key, drag.x, drag.y);
              setDrag(null);
            }}
            onPointerCancel={() => setDrag(null)}
          >
            <image
              href={`/__editor/illustration-image?campus=${campus}`}
              width={art.width}
              height={art.height}
              pointerEvents="none"
            />
            {preview ? (
              <MapMarkers
                illustration={art}
                results={results}
                layers={[...LAYERS]}
                focusRef={null}
                selectedRef={null}
                markerScale={markerScale}
                hitSide={hitSide}
                minorFacilities={detailed}
                showCodes={detailed}
                onSelect={ref => setSelected('a:' + ref)}
              />
            ) : (
              <MapMarkers
                illustration={shownArt}
                results={results}
                layers={[...LAYERS]}
                focusRef={null}
                selectedRef={null}
                markerScale={markerScale}
                hitSide={hitSide}
                editing={{
                  selectedKey: selected,
                  onGrab: (key, event) => {
                    const p = pointOf(key);
                    if (!p || event.button !== 0) return;
                    event.stopPropagation();
                    event.preventDefault();
                    grabbed.current = true;
                    svg.current!.setPointerCapture(event.pointerId);
                    setSelected(key);
                    (event.currentTarget as SVGGElement).focus({ preventScroll: true });
                    const [x, y] = toRatio(event);
                    setDrag({
                      key,
                      pointer: event.pointerId,
                      x: p.x,
                      y: p.y,
                      moved: false,
                      offset: [x - p.x, y - p.y],
                    });
                  },
                  onKey: (key, event) => step(event, key),
                }}
              />
            )}
            {pin && (
              <circle
                className="ie-pin"
                cx={pin.x * art.width}
                cy={pin.y * art.height}
                r={4.5 * markerScale}
                pointerEvents="none"
              />
            )}
          </svg>
        </div>
        <p className="muted">
          標記中心＝前台的標記中心。修改只進草稿，按上方「檢查並儲存」確認差異、填寫原因後才寫入 data/
          {campus === 'erping' ? 'illustration-erping' : 'illustration'}
          .json，並自動重產網站資料；重新整理導覽頁即可看到。
        </p>
      </main>
    </div>
  );
}
