import { useEffect, useState } from 'react';
import { loadCampusProviders } from '../data/dataProvider';
import type { DataProvider } from '../data/dataProvider';
import type { Campus } from '../data/campuses';
import type { Timetable } from '../data/timetable';
import type { PlacePhoto } from './PlaceDetail';
import { store } from '../store/store';

/**
 * 集中管理校區名錄、表定時刻表與實景照片的載入與取消（AbortController），
 * 避免快速切換八甲／二坪時發生過期請求覆寫目前狀態。
 */
export function useCampusData(campus: Campus, available: boolean) {
  const [provider, setProvider] = useState<DataProvider | null>(null);
  const [otherProvider, setOtherProvider] = useState<DataProvider | null>(null);
  const [timetable, setTimetable] = useState<Timetable | null>(null);
  const [photos, setPhotos] = useState<PlacePhoto[]>([]);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  // 實景照片跨校區共用，啟動時載入一次即可
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${import.meta.env.BASE_URL}data/photos.json`, { signal: controller.signal })
      .then(r => (r.ok ? r.json() : null))
      .then(v => { if (Array.isArray(v?.photos)) setPhotos(v.photos); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  // 站牌表定時刻（選填）：切換校區時重新載入並取消前一個請求
  useEffect(() => {
    const controller = new AbortController();
    setTimetable(null);
    const file = campus === 'erping' ? 'bus-timetable-erping' : 'bus-timetable';
    fetch(`${import.meta.env.BASE_URL}data/${file}.json`, { signal: controller.signal })
      .then(r => (r.ok ? r.json() : null))
      .then(v => { if (v?.schemaVersion === 1 && Array.isArray(v.departures)) setTimetable(v); })
      .catch(() => {});
    return () => controller.abort();
  }, [campus]);

  // 名錄、業務與插畫（同時建立另一校區名錄供跨校區查詢）：切換校區或重試時載入並取消過期請求
  useEffect(() => {
    if (!available) return;
    const controller = new AbortController();
    setError('');
    setProvider(prev => (prev?.pois[0]?.campus === campus ? prev : null));
    setOtherProvider(prev => (prev?.pois[0]?.campus && prev.pois[0].campus !== campus ? prev : null));
    loadCampusProviders(campus, controller.signal).then(({ provider: next, otherProvider: other }) => {
      if (controller.signal.aborted) return;
      setProvider(next);
      setOtherProvider(other);
      const currentRef = store.getState().selectedRef;
      if (currentRef && !next.getPOI(currentRef)) store.setState({ selectedRef: null });
    }).catch(reason => {
      if (controller.signal.aborted || (reason instanceof DOMException && reason.name === 'AbortError')) return;
      setError(reason instanceof Error ? reason.message : '資料載入失敗。');
    });
    return () => controller.abort();
  }, [attempt, available, campus]);

  return { provider, otherProvider, timetable, photos, error, retry: () => setAttempt(n => n + 1) };
}
