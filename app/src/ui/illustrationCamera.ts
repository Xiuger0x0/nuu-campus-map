export type Camera = { zoom: number; center: [number, number] };
export type Size = [number, number];
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 6;

// 圖片空間是唯一幾何座標；螢幕尺寸、縮放、拖曳、聚焦都經此換算。
export function cameraView(image: Size, viewport: Size, camera: Camera) {
  const [iw, ih] = image,
    [vw, vh] = viewport;
  const fitScale = Math.min(vw / iw, vh / ih);
  const zoom = clamp(camera.zoom, MIN_ZOOM, MAX_ZOOM);
  const scale = fitScale * zoom;
  const width = vw / scale,
    height = vh / scale;
  const x = width >= iw ? iw / 2 : clamp(camera.center[0] * iw, width / 2, iw - width / 2);
  const y = height >= ih ? ih / 2 : clamp(camera.center[1] * ih, height / 2, ih - height / 2);
  return {
    zoom,
    scale,
    fitScale,
    width,
    height,
    x: x - width / 2,
    y: y - height / 2,
    center: [x / iw, y / ih] as Size,
  };
}
export function constrainCamera(image: Size, viewport: Size, camera: Camera): Camera {
  const view = cameraView(image, viewport, camera);
  return { zoom: view.zoom, center: view.center };
}
export function panCamera(image: Size, viewport: Size, origin: Camera, delta: Size): Camera {
  const view = cameraView(image, viewport, origin);
  return constrainCamera(image, viewport, {
    zoom: view.zoom,
    center: [view.center[0] - delta[0] / view.scale / image[0], view.center[1] - delta[1] / view.scale / image[1]],
  });
}
export function zoomCamera(
  image: Size,
  viewport: Size,
  camera: Camera,
  factor: number,
  point: Size = [0.5, 0.5],
): Camera {
  const before = cameraView(image, viewport, camera);
  const zoom = clamp(before.zoom * factor, MIN_ZOOM, MAX_ZOOM);
  const after = cameraView(image, viewport, { ...camera, zoom });
  const px = before.x + before.width * point[0],
    py = before.y + before.height * point[1];
  return constrainCamera(image, viewport, {
    zoom,
    center: [(px + after.width * (0.5 - point[0])) / image[0], (py + after.height * (0.5 - point[1])) / image[1]],
  });
}
export function focusCamera(image: Size, viewport: Size, anchor: Size): Camera {
  const cover = Math.max(viewport[0] / image[0], viewport[1] / image[1]);
  const fit = Math.min(viewport[0] / image[0], viewport[1] / image[1]);
  const zoom = clamp(Math.max(1.8, cover / fit), MIN_ZOOM, MAX_ZOOM);
  const view = cameraView(image, viewport, { zoom, center: anchor });
  const target: Size = viewport[0] > 720 ? [0.4, 0.5] : [0.5, 0.38];
  return constrainCamera(image, viewport, {
    zoom,
    center: [
      anchor[0] + (view.width * (0.5 - target[0])) / image[0],
      anchor[1] + (view.height * (0.5 - target[1])) / image[1],
    ],
  });
}
export function markerMetrics(scale: number, fitScale: number) {
  // 圖案隨倍率長大，但不會縮成難辨識的小點或蓋過整棟；熱區至少 44 CSS px。
  const pixels = clamp(36 * Math.sqrt(scale / fitScale), 24, 64);
  const worldScale = pixels / (44 * scale);
  return { worldScale, hitSide: Math.max(44, 44 / (scale * worldScale)), pixels };
}
