import { useEffect, useState } from 'react';
import { departuresAt, isWeekend, minutesUntil, upcomingDepartures } from '../data/timetable';
import type { Timetable } from '../data/timetable';
import { BUS_LIVE_ENABLED, DIRECTION_LABEL, fetchLive, liveLabel, summarizeLive } from '../data/busLive';
import type { LiveResult } from '../data/busLive';
import { Button, Chip, Table, Link } from '@heroui/react';
import { useLanguage } from './i18n';
import { MoreSection } from './MoreSection';

/** 這個站牌有沒有表定班次；有 5815 的站才查即時動態（即時功能停用時一律不查，畫面只顯示表定） */
export const stopHasTimes = (tt: Timetable | null, stopRef: string) => !!tt && departuresAt(tt, stopRef).length > 0;
const stopHas5815 = (tt: Timetable, stopRef: string) =>
  departuresAt(tt, stopRef).some(d => !tt.kinds[d.kind].schoolDaysOnly);
export const liveRouteFor = (tt: Timetable | null, stopRef: string) =>
  BUS_LIVE_ENABLED && tt && stopHas5815(tt, stopRef) ? '5815' : null;

/** 5815 即時動態（TDX）：每 30 秒更新；沒有轉送服務時為 null，畫面整層不出現 */
export function useBusLive(route: string | null): LiveResult | null {
  const [live, setLive] = useState<LiveResult | null>(null);
  useEffect(() => {
    if (!route) {
      setLive(null);
      return;
    }
    let ctrl = new AbortController();
    const load = () => {
      ctrl.abort();
      ctrl = new AbortController();
      fetchLive(route, ctrl.signal).then(setLive);
    };
    load();
    const id = window.setInterval(load, 30_000);
    return () => {
      window.clearInterval(id);
      ctrl.abort();
    };
  }, [route]);
  return live;
}

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

/**
 * 站牌主要資訊：表定「下一班」3 班，以及 5815 即時（一個方向一行）。
 * 行駛說明、附註、完整時刻表與來源都收在「其他資訊」（BusTimesMore）。
 */
export function BusTimes({
  timetable,
  stopRef,
  live,
}: {
  timetable: Timetable;
  stopRef: string;
  live: LiveResult | null;
}) {
  const { t, language } = useLanguage();
  const now = useNow();
  const next = upcomingDepartures(timetable, stopRef, now);
  const has5815 = stopHas5815(timetable, stopRef);
  const kindName = (kind: string) => (language === 'en' ? timetable.kinds[kind].nameEn : timetable.kinds[kind].name);
  const until = (m: number) => (m <= 0 ? t('即將發車', 'Now') : m < 60 ? t(`${m} 分後`, `${m} min`) : '');
  // 只看本校區的 TDX 站：八甲是「八甲校區1／2」，二坪山是「聯合大學」
  const campusStop = (name: string) => (stopRef.startsWith('EP-') ? name === '聯合大學' : name.startsWith('八甲校區'));
  const directions = live?.ok ? summarizeLive(live.stops.filter(s => campusStop(s.stop))) : [];
  return (
    <section className="bus-times" aria-label={t('發車時間', 'Departures')}>
      <h3>
        {t('下一班', 'Next departures')}
        <Chip size="sm" className="bus-badge">
          {stopRef === timetable.baseStop ? t('表定', 'Scheduled') : t('表定・圓環站時刻', 'Scheduled · roundabout')}
        </Chip>
      </h3>
      {next.length ? (
        <Table variant="secondary" className="bus-next">
          <Table.ScrollContainer>
            <Table.Content aria-label={t('下一班', 'Next departures')}>
              <Table.Header>
                <Table.Column isRowHeader>{t('發車', 'Time')}</Table.Column>
                <Table.Column>{t('班次', 'Service')}</Table.Column>
                <Table.Column>{t('還有', 'In')}</Table.Column>
              </Table.Header>
              <Table.Body>
                {next.map(d => (
                  <Table.Row key={d.time + d.kind} id={d.time + d.kind}>
                    <Table.Cell className="bus-time">{d.time}</Table.Cell>
                    {/* 二坪山往彎瓦、往火車站的班次在大門對面站牌上車：主要區塊就要看得到 */}
                    <Table.Cell>
                      {d.kind.startsWith('5815') ? kindName(d.kind) : `${kindName(d.kind)}・${t('往', 'to')} ${d.to}`}
                      {d.note?.includes('對面站牌') && <em>{t('・對面站牌', ' · opposite stop')}</em>}
                    </Table.Cell>
                    <Table.Cell>{until(minutesUntil(d, now))}</Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
      ) : (
        <p className="bus-empty">
          {isWeekend(now) && !has5815
            ? t('週末專車停駛，請改搭 5815。', 'No shuttle on weekends; take bus 5815.')
            : t('今日班次已結束。', 'No more departures today.')}
        </p>
      )}
      {has5815 && live && (
        <div className="bus-live" aria-live="polite">
          <Chip size="sm" color="success" className="bus-badge">
            {t('5815 即時', '5815 live')}
          </Chip>
          {!live.ok ? (
            <span className="bus-live-off">{t('暫時無法取得', 'Unavailable')}</span>
          ) : (
            <ul>
              {directions.map(({ direction, best }) => (
                <li key={direction}>
                  <span>{DIRECTION_LABEL[direction] ? t(...DIRECTION_LABEL[direction]) : ''}</span>
                  <strong className={best.status === 0 ? 'is-coming' : ''}>{liveLabel(best, t)}</strong>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/** 站牌的次要資訊（放在「其他資訊」）：位置、行駛說明、完整時刻表、附註與資料來源 */
export function BusTimesMore({
  timetable,
  stopRef,
  live,
  near,
}: {
  timetable: Timetable;
  stopRef: string;
  live: LiveResult | null;
  near: string | undefined;
}) {
  const { t, language } = useLanguage();
  const all = departuresAt(timetable, stopRef);
  const kindName = (kind: string) => (language === 'en' ? timetable.kinds[kind].nameEn : timetable.kinds[kind].name);
  const stamp = live?.ok ? new Date(live.fetchedAt) : null;
  return (
    <div className="bus-more">
      {near && (
        <p className="place-note">
          <strong>{t('位置', 'Location')}</strong>　{near}
        </p>
      )}
      <p className="place-note">
        {t(
          '專車與延長專車限上課日行駛，停課日以校方公告為準；週末只列 5815。',
          'Shuttles run on school days only; weekends list bus 5815 only.',
        )}
        {stopRef !== timetable.baseStop &&
          t('時刻以八甲圓環站為基準，本站經過時間未公告。', ' Times are for the roundabout stop.')}
      </p>
      <MoreSection
        className="bus-full"
        level={4}
        title={t(`完整時刻表（${all.length} 班）`, `Full timetable (${all.length})`)}
      >
        <Table variant="secondary" className="bus-table">
          <Table.ScrollContainer>
            <Table.Content aria-label={t('完整時刻表', 'Full timetable')}>
              <Table.Header>
                <Table.Column isRowHeader>{t('發車', 'Time')}</Table.Column>
                <Table.Column>{t('班別', 'Service')}</Table.Column>
                <Table.Column>{t('目的地', 'To')}</Table.Column>
              </Table.Header>
              <Table.Body>
                {all.map(d => (
                  <Table.Row key={d.time + d.kind} id={d.time + d.kind}>
                    <Table.Cell>{d.time}</Table.Cell>
                    <Table.Cell>{kindName(d.kind)}</Table.Cell>
                    <Table.Cell>
                      {d.to}
                      {(d.via || d.note) && <small>{[d.via, d.note].filter(Boolean).join('；')}</small>}
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
        <ul className="bus-notes">
          {timetable.notes.map(n => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </MoreSection>
      <p className="place-note">
        <Link href={timetable.source} target="_blank" rel="noreferrer">
          {t(`時刻表：事務組 ${timetable.term}（${timetable.version} 版）`, `Timetable: official ${timetable.version}`)}{' '}
          ↗
        </Link>
      </p>
      {stamp && (
        <p className="place-note">
          {t(
            `即時動態：TDX 運輸資料流通服務，${stamp.toLocaleTimeString('zh-TW', { hour12: false })} 取得；TDX 站名（八甲校區1、2／聯合大學）與校內站牌的對應待確認。`,
            `Live data: TDX, fetched ${stamp.toLocaleTimeString('en-GB')}.`,
          )}
        </p>
      )}
    </div>
  );
}

/** 只能下車的站：不列發車時間，提示到鄰近的可上車站搭乘 */
export function AlightOnly({
  note,
  boardAt,
  onSelect,
}: {
  note: string;
  boardAt: { ref: string; name: string };
  onSelect: (ref: string) => void;
}) {
  const { t } = useLanguage();
  return (
    <section className="bus-times bus-alight" aria-label={t('上下車說明', 'Boarding')}>
      <h3>{t('只能下車', 'Drop-off only')}</h3>
      <p className="bus-empty">
        {t(`${note}，請至鄰近的${boardAt.name}搭乘。`, `${note}. Board at ${boardAt.name} nearby.`)}
      </p>
      <Button variant="ghost" size="sm" className="text-button" onPress={() => onSelect(boardAt.ref)}>
        {t(`查看${boardAt.name}發車時間`, `Departures at ${boardAt.name}`)} →
      </Button>
    </section>
  );
}
