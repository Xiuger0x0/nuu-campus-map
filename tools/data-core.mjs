import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import proj4 from 'proj4';

export const projectRoot = fileURLToPath(new URL('../', import.meta.url));
export const array = value => (value === undefined ? [] : Array.isArray(value) ? value : [value]);
export const readJson = async path => JSON.parse(await readFile(new URL(`../${path}`, import.meta.url), 'utf8'));
export const tags = element => Object.fromEntries(array(element.tag).map(t => [t.k, t.v]));

export function validateDirectory(data) {
  const errors = [];
  if (data.schemaVersion !== 2) errors.push('名錄 schemaVersion 必須為 2');
  const refs = new Set();
  for (const [kind, entries] of [
    ['building', data.buildings],
    ['building_section', data.sections],
    ['facility', data.facilities],
  ]) {
    if (!Array.isArray(entries)) {
      errors.push(`${kind} 清單缺漏`);
      continue;
    }
    for (const item of entries) {
      const expected = item.campus === 'bajia' ? 'BJ-' : item.campus === 'erping' ? 'EP-' : null;
      if (!expected || typeof item.ref !== 'string' || !item.ref.startsWith(expected))
        errors.push(`校區/ref 不符：${item.ref}`);
      if (refs.has(item.ref)) errors.push(`重複 ref：${item.ref}`);
      refs.add(item.ref);
      const validName =
        (kind === 'building_section' && item.name === null) ||
        (typeof item.name === 'string' && item.name.trim().length > 0);
      if (!validName || !Array.isArray(item.keywords) || item.keywords.some(k => typeof k !== 'string'))
        errors.push(`名稱/關鍵字錯誤：${item.ref}`);
      if (kind !== 'facility') {
        if (item.kind !== kind) errors.push(`物件類型錯誤：${item.ref}`);
        if (typeof item.name === 'string' && (item.name === item.code || item.name.endsWith(` ${item.code}`)))
          errors.push(`名稱不應包含代碼：${item.ref}`);
        if (!['teaching', 'admin', 'dining', 'dorm', 'service', 'research', 'culture'].includes(item.cat))
          errors.push(`分類錯誤：${item.ref}`);
        if (!item.code || !Array.isArray(item.floors)) errors.push(`建物樓層缺漏：${item.ref}`);
        const floorNames = new Set();
        for (const floor of item.floors ?? []) {
          if (
            !floor.f ||
            floorNames.has(floor.f) ||
            !Array.isArray(floor.units) ||
            floor.units.some(u => typeof u !== 'string' || !u)
          )
            errors.push(`樓層格式錯誤：${item.ref}`);
          // 樓層使用屬性選填；有填就必須是合法分類，未填＝繼承整棟主分類。
          if (
            floor.cat !== undefined &&
            !['teaching', 'admin', 'dining', 'dorm', 'service', 'research', 'culture'].includes(floor.cat)
          )
            errors.push(`樓層分類錯誤：${item.ref}/${floor.f}`);
          floorNames.add(floor.f);
        }
      } else if (
        !['aed', 'store', 'health', 'nursing', 'atm', 'dining', 'cafe', 'bus', 'bookstore', 'parking'].includes(
          item.type,
        ) ||
        !item.near
      )
        errors.push(`服務設施格式錯誤：${item.ref}`);
    }
  }
  const buildings = new Map((data.buildings ?? []).map(b => [b.ref, b]));
  const sections = new Map((data.sections ?? []).map(s => [s.ref, s]));
  const sectionCodes = new Set();
  for (const section of sections.values()) {
    const parent = buildings.get(section.buildingRef);
    if (!parent || parent.campus !== section.campus || section.buildingRef === section.ref)
      errors.push(`分區父建築不存在或不同校區：${section.ref}`);
    const key = `${section.buildingRef}/${section.sectionCode}`;
    if (typeof section.sectionCode !== 'string' || !section.sectionCode.trim() || sectionCodes.has(key))
      errors.push(`分區代碼缺漏或同棟重複：${section.ref}`);
    sectionCodes.add(key);
  }
  for (const facility of data.facilities ?? []) {
    const location = facility.location;
    if (!location || !['indoor', 'outdoor', 'unknown'].includes(location.environment)) {
      errors.push(`設施室內外狀態不合法：${facility.ref}`);
      continue;
    }
    const building = buildings.get(location.buildingRef);
    const section = sections.get(location.sectionRef);
    if (location.buildingRef !== undefined && (!building || building.campus !== facility.campus))
      errors.push(`設施建築歸屬不合法：${facility.ref}`);
    if (
      location.sectionRef !== undefined &&
      (!section || section.buildingRef !== location.buildingRef || section.campus !== facility.campus)
    )
      errors.push(`設施分區歸屬不合法：${facility.ref}`);
    if (
      location.environment === 'outdoor' &&
      ['buildingRef', 'sectionRef', 'floor', 'roomCode'].some(key => location[key] !== undefined)
    )
      errors.push(`室外設施不可填室內歸屬：${facility.ref}`);
    for (const key of ['floor', 'roomCode']) {
      if (location[key] !== undefined && (typeof location[key] !== 'string' || !location[key].trim() || !building))
        errors.push(`設施 ${key} 必須有有效建築歸屬：${facility.ref}`);
    }
    if (location.floor && building) {
      const floorRecords = section
        ? section.floors
        : [
            ...building.floors,
            ...(data.sections ?? []).filter(s => s.buildingRef === building.ref).flatMap(s => s.floors),
          ];
      if (!floorRecords.some(f => f.f === location.floor)) errors.push(`設施樓層未收錄：${facility.ref}`);
    }
  }
  return errors;
}

export function createProjection(crs) {
  if (crs.projectCRS !== 'EPSG:3826' || crs.sceneUnit !== 'meter') throw new Error('座標契約不符');
  proj4.defs(
    'EPSG:3826',
    '+proj=tmerc +lat_0=0 +lon_0=121 +k=0.9999 +x_0=250000 +y_0=0 +ellps=GRS80 +units=m +no_defs',
  );
  const origin = crs.campuses.bajia.anchorWGS84;
  const [east0, north0] = proj4('EPSG:4326', crs.projectCRS, [origin.lng, origin.lat]);
  return (lng, lat) => {
    const [east, north] = proj4('EPSG:4326', crs.projectCRS, [lng, lat]);
    return [Math.round((east - east0) * 100) / 100, Math.round((north0 - north) * 100) / 100];
  };
}

export function validateServices(data, services) {
  if (!Array.isArray(services.services)) return ['缺少 services 清單'];
  return services.services.flatMap(service => {
    const building = [...data.buildings, ...data.sections].find(b => b.ref === service.ref);
    const floor = building?.floors.find(f => f.f === service.floor);
    return !floor?.units.includes(service.unit) ||
      !Array.isArray(service.keywords) ||
      service.keywords.some(k => typeof k !== 'string' || !k)
      ? [`業務單位/樓層/ref 不存在或關鍵字錯誤：${service.ref}/${service.unit}`]
      : [];
  });
}

// 幾何綁定與座標疊加正本的結構驗證；不改 OSM、不由名稱/房號推算，值一律由維護者輸入。
// provisional＝本地暫定（僅供預覽），confirmed＝人工核實（計入 cutover，須填來源與總樓層）。
export function validateBindings(data, bindings, crs) {
  if (!bindings || bindings.schemaVersion !== 1) return ['綁定 schemaVersion 必須為 1'];
  if (!Array.isArray(bindings.bindings) || !Array.isArray(bindings.points ?? [])) return ['綁定資料結構不完整'];
  const errors = [];
  const spatial = new Set([...data.buildings, ...data.sections].filter(p => p.campus === 'bajia').map(p => p.ref));
  const known = new Set([...spatial, ...data.facilities.filter(p => p.campus === 'bajia').map(p => p.ref)]);
  const bbox = crs?.campuses?.bajia?.bboxWGS84;
  const osmIds = new Set(),
    refs = new Set();
  for (const b of bindings.bindings) {
    if (typeof b.osmId !== 'string' || !/^way\/\d+$/.test(b.osmId)) {
      errors.push(`綁定 osmId 格式錯誤：${b.osmId}`);
      continue;
    }
    if (osmIds.has(b.osmId)) errors.push(`綁定 osmId 重複：${b.osmId}`);
    osmIds.add(b.osmId);
    if (typeof b.ref !== 'string' || !spatial.has(b.ref)) errors.push(`綁定 ref 不在八甲建築/分區名錄：${b.ref}`);
    else {
      if (refs.has(b.ref)) errors.push(`綁定 ref 重複對應多個輪廓：${b.ref}`);
      refs.add(b.ref);
    }
    if (!['provisional', 'confirmed'].includes(b.status)) errors.push(`綁定狀態不合法：${b.osmId}`);
    if (b.levels !== undefined && b.levels !== null && !(Number.isInteger(b.levels) && b.levels > 0 && b.levels <= 100))
      errors.push(`綁定樓層須為 1–100 整數：${b.osmId}`);
    if (typeof b.source !== 'string' || (b.status === 'confirmed' && !b.source.trim()))
      errors.push(`已核實綁定必須填來源：${b.osmId}`);
    if (b.status === 'confirmed' && !(Number.isInteger(b.levels) && b.levels > 0))
      errors.push(`已核實綁定必須含總樓層：${b.osmId}`);
  }
  for (const p of bindings.points ?? []) {
    if (typeof p.ref !== 'string' || !known.has(p.ref)) errors.push(`座標 ref 不存在：${p.ref}`);
    if (!['entrance', 'service'].includes(p.purpose)) errors.push(`座標用途不合法：${p.ref}`);
    if (!Number.isFinite(p.lng) || !Number.isFinite(p.lat) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180)
      errors.push(`座標數值不合法：${p.ref}`);
    else if (bbox && (p.lat < bbox.minLat || p.lat > bbox.maxLat || p.lng < bbox.minLng || p.lng > bbox.maxLng))
      errors.push(`座標超出八甲校區範圍：${p.ref}`);
    if (!['provisional', 'confirmed'].includes(p.status)) errors.push(`座標狀態不合法：${p.ref}`);
    if (typeof p.source !== 'string' || (p.status === 'confirmed' && !p.source.trim()))
      errors.push(`已核實座標必須填來源：${p.ref}`);
  }
  return errors;
}

// 唯讀、決定性 bootstrap 轉換；不改 OSM，不以名稱推算綁定，不產生假樓高。
// bindings 疊加正本提供 ref:nuu／總樓層／座標；provisional 進預覽、confirmed 才計入 cutover。
export async function inspectBootstrap(data, crs, bindings = { schemaVersion: 1, bindings: [], points: [] }) {
  const xml = await readFile(new URL('../data/bootstrap/map.osm', import.meta.url), 'utf8');
  if (XMLValidator.validate(xml) !== true) throw new Error('OSM XML 破損');
  const osm = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '' }).parse(xml).osm;
  const nodes = new Map(
    array(osm.node).map(n => {
      const lng = Number(n.lon),
        lat = Number(n.lat);
      if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90)
        throw new Error(`OSM node ${n.id} 座標不合法`);
      return [String(n.id), [lng, lat]];
    }),
  );
  const project = createProjection(crs);
  const spatialKnown = new Set([...data.buildings, ...data.sections].filter(p => p.campus === 'bajia').map(p => p.ref));
  const facilityKnown = new Set(data.facilities.filter(p => p.campus === 'bajia').map(p => p.ref));
  const known = new Set([...spatialKnown, ...facilityKnown]);
  const bindingByOsm = new Map(array(bindings.bindings).map(b => [b.osmId, b]));
  const usedRefs = new Set(); // 任何狀態的輪廓綁定（供 display 與未綁定盤點）
  const confirmedRefs = new Set(); // 已核實 ref（OSM tag 或 confirmed 綁定）
  const confirmedLevelRefs = new Set(); // 已核實總樓層
  const features = [];
  const review = [];
  const errors = [];
  for (const way of array(osm.way)) {
    const t = tags(way);
    const refs = array(way.nd).map(n => String(n.ref));
    const missing = refs.filter(ref => !nodes.has(ref));
    const kind =
      t.amenity === 'university'
        ? 'boundary'
        : t.building
          ? 'building'
          : t.highway
            ? 'road'
            : t.natural === 'water' || t.waterway
              ? 'water'
              : t.amenity === 'parking'
                ? 'parking'
                : t.leisure
                  ? 'leisure'
                  : null;
    if (!kind) continue;
    if (missing.length) {
      errors.push(`way ${way.id} 引用不存在節點`);
      continue;
    }
    if (kind === 'building' && (refs.length < 4 || refs[0] !== refs.at(-1)))
      errors.push(`way ${way.id} 建物輪廓未封閉`);
    const id = `way/${way.id}`;
    const overlay = kind === 'building' ? bindingByOsm.get(id) : undefined;
    const osmRef = t['ref:nuu'];
    // 有效 ref：OSM tag 優先（視為已核實），否則用疊加綁定並沿用其狀態。
    const ref = osmRef ?? overlay?.ref ?? null;
    const refSource = osmRef ? 'osm' : overlay?.ref ? 'binding' : null;
    const refStatus = osmRef ? 'confirmed' : overlay?.ref ? overlay.status : null;
    if (ref && (!known.has(ref) || usedRefs.has(ref))) errors.push(`way ${way.id} 綁定不存在或重複 ref ${ref}`);
    if (ref) {
      usedRefs.add(ref);
      if (refStatus === 'confirmed') confirmedRefs.add(ref);
    }
    // 有效總樓層：OSM building:levels 優先，否則用疊加綁定樓層並沿用其狀態。
    const osmLevelsRaw = Number(t['building:levels']);
    const osmLevels =
      kind === 'building' && Number.isInteger(osmLevelsRaw) && osmLevelsRaw > 0 && osmLevelsRaw <= 100
        ? osmLevelsRaw
        : null;
    const overlayLevels =
      overlay && Number.isInteger(overlay.levels) && overlay.levels > 0 && overlay.levels <= 100
        ? overlay.levels
        : null;
    const levels = osmLevels ?? overlayLevels ?? null;
    const levelSource = osmLevels ? 'osm' : overlayLevels ? 'binding' : null;
    const levelStatus = osmLevels ? 'confirmed' : overlayLevels ? overlay.status : null;
    if (kind === 'building' && ref && levels && levelStatus === 'confirmed') confirmedLevelRefs.add(ref);
    const shape =
      kind === 'road' || (kind === 'water' && t.waterway && t.natural !== 'water') || refs[0] !== refs.at(-1)
        ? 'line'
        : 'polygon';
    const feature = {
      id,
      name: t.name || '',
      kind,
      shape,
      points: refs.map(nid => project(...nodes.get(nid))),
      ...(ref ? { ref } : {}),
    };
    if (ref && refSource === 'binding') feature.refStatus = refStatus; // 標示本地暫定／核實，介面顯示 badge
    if (levels) {
      feature.levels = levels;
      feature.levelSource = levelSource;
    }
    features.push(feature);
    if (kind === 'building')
      review.push({ id, name: feature.name, ref, refSource, refStatus, levels, levelSource, levelStatus });
  }
  const buildingIds = new Set(features.filter(f => f.kind === 'building').map(f => f.id));
  for (const b of array(bindings.bindings))
    if (!buildingIds.has(b.osmId)) errors.push(`綁定 osmId 不是有效建物輪廓：${b.osmId}`);
  // 服務點／入口座標：投影到場景座標，供圖釘聯動；facility 座標計入未綁定盤點與 cutover。
  const mapPoints = [];
  const facilityPointRefs = new Set();
  const confirmedPointRefs = new Set();
  for (const p of array(bindings.points)) {
    if (!known.has(p.ref) || !Number.isFinite(p.lng) || !Number.isFinite(p.lat)) {
      errors.push(`座標 ref 不存在或數值不合法：${p.ref}`);
      continue;
    }
    mapPoints.push({ ref: p.ref, purpose: p.purpose, point: project(p.lng, p.lat), status: p.status });
    if (facilityKnown.has(p.ref)) {
      facilityPointRefs.add(p.ref);
      if (p.status === 'confirmed') confirmedPointRefs.add(p.ref);
    }
  }
  if (errors.length) throw new Error(errors.join('\n'));
  // 視窗以八甲大學面為準；校外道路不決定校園框景。
  const boundary = features.find(f => f.kind === 'boundary');
  const framePoints = boundary?.points ?? features.filter(f => f.kind === 'building').flatMap(f => f.points);
  if (!framePoints.length) throw new Error('缺少可用校區範圍');
  const bounds = [
    Math.min(...framePoints.map(p => p[0])),
    Math.min(...framePoints.map(p => p[1])),
    Math.max(...framePoints.map(p => p[0])),
    Math.max(...framePoints.map(p => p[1])),
  ];
  const unboundDirectoryRefs = [
    ...[...spatialKnown].filter(ref => !usedRefs.has(ref)),
    ...[...facilityKnown].filter(ref => !facilityPointRefs.has(ref)),
  ];
  const bindingRows = array(bindings.bindings);
  return {
    map: {
      status: 'bootstrap',
      attribution: '© OpenStreetMap contributors',
      bounds,
      features,
      points: mapPoints,
      missingRefs: review.filter(b => !b.ref).length,
    },
    audit: {
      nodes: nodes.size,
      ways: array(osm.way).length,
      relations: array(osm.relation).length,
      buildings: review.length,
      roads: features.filter(f => f.kind === 'road').length,
      review,
      unboundDirectoryRefs,
      bindings: {
        total: bindingRows.length,
        confirmed: bindingRows.filter(b => b.status === 'confirmed').length,
        provisional: bindingRows.filter(b => b.status !== 'confirmed').length,
      },
      points: { total: facilityPointRefs.size, confirmed: confirmedPointRefs.size },
      readyForCutover:
        [...spatialKnown].every(ref => confirmedRefs.has(ref) && confirmedLevelRefs.has(ref)) &&
        [...facilityKnown].every(ref => confirmedPointRefs.has(ref)),
    },
  };
}
