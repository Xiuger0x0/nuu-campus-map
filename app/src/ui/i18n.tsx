import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

export type Language = 'zh-Hant' | 'en';
const LanguageContext = createContext({ language: 'zh-Hant' as Language, setLanguage: (_: Language) => {}, t: (zh: string, en: string) => zh });
export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>(() => {
    try { return localStorage.getItem('nuu-language') === 'en' ? 'en' : 'zh-Hant'; } catch { return 'zh-Hant'; }
  });
  useEffect(() => {
    document.documentElement.lang = language;
    document.title = language === 'en'
      ? 'NUU+ Campus Map | National United University'
      : '國立聯合大學校園地圖｜NUU+';
    try { localStorage.setItem('nuu-language', language); } catch { /* 儲存不可用時仍可切換 */ }
  }, [language]);
  return <LanguageContext.Provider value={{ language, setLanguage, t: (zh, en) => language === 'en' ? en : zh }}>{children}</LanguageContext.Provider>;
}
export const useLanguage = () => useContext(LanguageContext);
