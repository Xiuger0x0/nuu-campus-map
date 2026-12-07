// 插畫取景：起始倍率 1 ＝「蓋滿畫面」（不出現插畫外圍），使用者可在有限範圍內縮放：
// - 最小縮到看得到全圖（fit），插畫外圍由地圖底下的延伸背景（同圖放大模糊）補上，不出現白邊；
// - 最大為蓋滿的 1.5 倍（桌機，原圖只有 1106px 寬，再放大會糊）或 2.2 倍（手機）。
// bounds 是插畫的可視範圍（排除紙張白邊，見 data/illustration.json），蓋滿、看全圖與捲動界線都以它為準；預設整張圖。
// center 是「放在可見區中央」的圖片比例座標（相對整張圖）；可見區＝畫面扣掉詳情面板（手機底部面板）。
// 有面板時允許捲到圖片邊緣再往外一點，讓靠邊的建築也能移到面板外；多出的空白落在面板底下。
export type Size = [number, number];
// top：手機半透明頂部列蓋住地圖上緣的高度（可省略＝0）
export type Inset = { right: number; bottom: number; top?: number };
export type Bounds = [number, number, number, number];
export const NO_INSET: Inset = { right: 0, bottom: 0 };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const area = (image: Size, bounds?: Bounds): Bounds => bounds ?? [0, 0, image[0], image[1]];

/** 倍率範圍（相對於蓋滿畫面的倍率）。 */
export function zoomLimits(image: Size, viewport: Size, bounds?: Bounds): { min: number; max: number } {
  const [x0, y0, x1, y1] = area(image, bounds),
    [vw, vh] = viewport;
  const bw = x1 - x0,
    bh = y1 - y0;
  const cover = Math.max(vw / bw, vh / bh),
    fit = Math.min(vw / bw, vh / bh);
  return { min: Math.min(1, fit / cover), max: vw > 720 ? 1.5 : 2.2 };
}

/**
 * reach：可以被移到可見區中央的範圍（通常是所有標記點的外框，圖片座標）。
 * 靠邊的建築也要能移到中央，所以捲動界線放寬到剛好容得下它們；超出插畫的部分由延伸背景補上。
 */
export function frameView(
  image: Size,
  viewport: Size,
  center: Size,
  inset: Inset = NO_INSET,
  zoom = 1,
  bounds?: Bounds,
  reach?: Bounds,
) {
  const [iw, ih] = image,
    [vw, vh] = viewport,
    [x0, y0, x1, y1] = area(image, bounds);
  const bw = x1 - x0,
    bh = y1 - y0;
  const cover = Math.max(vw / bw, vh / bh),
    fitScale = Math.min(vw / bw, vh / bh);
  const limits = zoomLimits(image, viewport, bounds);
  const scale = cover * clamp(zoom, limits.min, limits.max);
  const width = vw / scale,
    height = vh / scale;
  const top = inset.top ?? 0;
  const visW = Math.max(1, (vw - inset.right) / scale),
    visH = Math.max(1, (vh - inset.bottom - top) / scale);
  // 可見區比可視範圍大（縮小看全圖）時置中；否則限制在可視範圍內
  const cx = clamp(
    center[0] * iw,
    Math.min(x0 + Math.min(visW / 2, bw / 2), reach?.[0] ?? Infinity),
    Math.max(x1 - visW / 2, x0 + bw / 2, reach?.[2] ?? -Infinity),
  );
  const cy = clamp(
    center[1] * ih,
    Math.min(y0 + Math.min(visH / 2, bh / 2), reach?.[1] ?? Infinity),
    Math.max(y1 - visH / 2, y0 + bh / 2, reach?.[3] ?? -Infinity),
  );
  return {
    x: cx - visW / 2,
    y: cy - visH / 2 - top / scale,
    width,
    height,
    scale,
    fitScale,
    zoom: scale / cover,
    center: [cx / iw, cy / ih] as Size,
  };
}

/** 拖曳或滾輪位移（螢幕像素），回傳新的中心。 */
export function panFrame(
  image: Size,
  viewport: Size,
  center: Size,
  inset: Inset,
  [dx, dy]: Size,
  zoom = 1,
  bounds?: Bounds,
  reach?: Bounds,
): Size {
  const v = frameView(image, viewport, center, inset, zoom, bounds, reach);
  return frameView(
    image,
    viewport,
    [v.center[0] - dx / v.scale / image[0], v.center[1] - dy / v.scale / image[1]],
    inset,
    zoom,
    bounds,
    reach,
  ).center;
}

/** 以螢幕上某一點（相對地圖左上角的像素）為中心縮放：該點下方的插畫位置保持不動。 */
export function zoomFrame(
  image: Size,
  viewport: Size,
  center: Size,
  inset: Inset,
  zoom: number,
  nextZoom: number,
  [px, py]: Size,
  bounds?: Bounds,
  reach?: Bounds,
): { zoom: number; center: Size } {
  const [iw, ih] = image,
    [vw, vh] = viewport;
  const v = frameView(image, viewport, center, inset, zoom, bounds, reach);
  const ix = v.x + px / v.scale,
    iy = v.y + py / v.scale;
  const next = frameView(image, viewport, center, inset, nextZoom, bounds, reach);
  const top = inset.top ?? 0;
  const visW = Math.max(1, (vw - inset.right) / next.scale),
    visH = Math.max(1, (vh - inset.bottom - top) / next.scale);
  const target: Size = [
    (ix - px / next.scale + visW / 2) / iw,
    (iy - py / next.scale + visH / 2 + top / next.scale) / ih,
  ];
  const result = frameView(image, viewport, target, inset, next.zoom, bounds, reach);
  return { zoom: result.zoom, center: result.center };
}
