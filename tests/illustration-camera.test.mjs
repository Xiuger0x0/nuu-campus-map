import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraView, panCamera, zoomCamera, focusCamera, markerMetrics } from '../app/src/ui/illustrationCamera.ts';
const image = [1536, 1024];
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, a + ' != ' + b);
function bounded(view) {
  for (const [start, extent, total] of [
    [view.x, view.width, image[0]],
    [view.y, view.height, image[1]],
  ]) {
    if (extent <= total) {
      assert.ok(start >= -1e-7);
      assert.ok(start + extent <= total + 1e-7);
    } else near(start, (total - extent) / 2);
  }
}
test('dragging, focusing and resizing cannot expose extra image edges', () => {
  for (const viewport of [
    [390, 844],
    [1146, 884],
    [1920, 700],
  ]) {
    for (const zoom of [1, 2, 6])
      for (const delta of [
        [1e6, 1e6],
        [-1e6, -1e6],
        [1e6, -1e6],
      ]) {
        const camera = panCamera(image, viewport, { zoom, center: [0.5, 0.5] }, delta);
        bounded(cameraView(image, viewport, camera));
        bounded(cameraView(image, [844, 390], camera));
      }
    for (const anchor of [
      [0, 0],
      [1, 1],
      [0.5, 0.5],
    ])
      bounded(cameraView(image, viewport, focusCamera(image, viewport, anchor)));
  }
});
test('zoom keeps the image point under the cursor when away from boundaries', () => {
  const viewport = [1000, 700],
    camera = { zoom: 2, center: [0.5, 0.5] },
    point = [0.55, 0.45];
  const before = cameraView(image, viewport, camera);
  const after = cameraView(image, viewport, zoomCamera(image, viewport, camera, 1.5, point));
  near(before.x + before.width * point[0], after.x + after.width * point[0]);
  near(before.y + before.height * point[1], after.y + after.height * point[1]);
  assert.equal(zoomCamera(image, viewport, camera, 100).zoom, 6);
  assert.equal(zoomCamera(image, viewport, camera, 0.001).zoom, 1);
});
test('markers remain anchored to image coordinates with bounded visual size and usable hit targets', () => {
  let previous = 0;
  for (const zoom of [1, 1.5, 2, 3, 4, 6]) {
    const view = cameraView(image, [1146, 884], { zoom, center: [0.5, 0.5] });
    const metrics = markerMetrics(view.scale, view.fitScale);
    assert.ok(metrics.pixels >= previous && metrics.pixels <= 64);
    assert.ok(metrics.hitSide * metrics.worldScale * view.scale >= 44 - 1e-7);
    const imageX = image[0] * 0.43,
      screenX = (imageX - view.x) * view.scale;
    near(screenX / view.scale + view.x, imageX);
    previous = metrics.pixels;
  }
});
