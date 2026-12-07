import { useEffect, useState } from 'react';
import type { ComponentProps } from 'react';
import { Alert, Card, Link, Skeleton } from '@heroui/react';
import { ty } from './typography';
import { fetchDataFile } from '../data/staticData';

type Stop = { ref: string; name: string; near?: string };

/** 現場 QR 碼內容：只帶校區與「你在這裡」，不帶其他狀態 */
export function hereUrl(ref: string, base: string) {
  const url = new URL(base);
  url.search = '';
  url.hash = '';
  url.searchParams.set('campus', 'bajia');
  url.searchParams.set('here', ref);
  return url.href;
}

/**
 * 開發用模擬頁（?simulate=qr）：列出各站牌要張貼的 QR 牌面。
 * 本機網址手機掃不到，所以每張牌另有「模擬掃描」按鈕直接開啟同一網址；正式張貼前須換成正式網域。
 */
export function QrSimulator() {
  const [stops, setStops] = useState<Stop[]>([]);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const base = `${window.location.origin}${window.location.pathname}`;
  useEffect(() => {
    fetchDataFile<{ facilities: (Stop & { type: string; campus: string })[] }>('floors').then(d =>
      setStops((d?.facilities ?? []).filter(f => f.campus === 'bajia' && f.type === 'bus')),
    );
  }, []);
  useEffect(() => {
    if (!stops.length) return;
    // QR 產生器只在這一頁載入，不進主程式首屏
    import('qrcode').then(async ({ default: QRCode }) => {
      const entries = await Promise.all(
        stops.map(
          async s =>
            [
              s.ref,
              await QRCode.toDataURL(hereUrl(s.ref, base), {
                margin: 1,
                width: 360,
                errorCorrectionLevel: 'M',
                color: { dark: '#20372a', light: '#ffffff' },
              }),
            ] as const,
        ),
      );
      setCodes(Object.fromEntries(entries));
    });
  }, [stops, base]);
  return (
    <main className="qr-sim">
      <header>
        <h1 className={ty('h3')}>現場 QR 牌面模擬</h1>
        <p className={ty('body-sm', { muted: true })}>
          每個站牌旁張貼一張。掃描後開啟校園地圖，顯示「你在這裡」、下一班車與附近建築。
        </p>
        <Alert status="warning" className="qr-sim-warn">
          <Alert.Content>
            <Alert.Description>
              目前 QR 碼指向本機開發網址（{base}），手機掃不到；請用「模擬掃描」。正式張貼前須改為正式網域並重新產生。
            </Alert.Description>
          </Alert.Content>
        </Alert>
      </header>
      <div className="qr-sim-grid">
        {stops.map(s => (
          <Card key={s.ref} className="qr-card" render={props => <article {...(props as ComponentProps<'article'>)} />}>
            <p className={ty('body-xs', { muted: true })}>國立聯合大學・八甲校區</p>
            <h2 className={ty('h5')}>你在：{s.name}</h2>
            {codes[s.ref] ? (
              <img src={codes[s.ref]} alt={`${s.name} 的 QR 碼`} width={180} height={180} />
            ) : (
              <Skeleton className="qr-card-loading" />
            )}
            {/* 只能下車的站（名錄註明）：牌面改提示附近搭車處，不寫下一班 */}
            <p className={`qr-card-cta ${ty('body-sm', { weight: 'semibold' })}`}>
              {s.near?.includes('只能下車') ? '掃描看校園地圖與附近搭車處' : '掃描看校園地圖與下一班車'}
            </p>
            <code className={ty('body-xs', { muted: true })}>{s.ref}</code>
            <Link className="qr-card-sim" href={hereUrl(s.ref, base)}>
              模擬掃描 →
            </Link>
          </Card>
        ))}
      </div>
    </main>
  );
}
