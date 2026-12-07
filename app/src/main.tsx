import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
// 全站樣式入口：HeroUI 元件樣式＋既有樣式（分層見 index.css）
import './ui/index.css';
import { LanguageProvider } from './ui/i18n';
import { QrSimulator } from './ui/QrSimulator';

// ?simulate=qr：開發用的現場 QR 牌面模擬頁
const simulateQr = new URLSearchParams(window.location.search).get('simulate') === 'qr';
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LanguageProvider>{simulateQr ? <QrSimulator /> : <App />}</LanguageProvider>
  </React.StrictMode>,
);
