import { createContext, useContext, useState } from 'react';
import type { ReactNode } from 'react';

export type Language = 'en' | 'hi' | 'kn';
const languageNames: Record<Language, string> = { en: 'English', hi: 'हिन्दी', kn: 'ಕನ್ನಡ' };
const copy = {
  en: {
    'nav.overview': 'Overview', 'nav.floor': 'Floor', 'nav.kitchen': 'Kitchen', 'nav.orders': 'Orders', 'nav.menu': 'Menu', 'nav.billing': 'Billing', 'nav.team': 'Team', 'nav.reports': 'Reports',
    'overview.title': 'Restaurant overview', 'overview.orders': 'Open orders', 'overview.occupied': 'Occupied tables', 'overview.available': 'Available tables', 'overview.requests': 'Guest requests',
    'overview.tickets': 'No open tickets', 'overview.floorStatus': 'Floor status', 'overview.noFloor': 'Floor is not configured', 'overview.addTables': 'Add hotel tables and QR codes to start service.', 'overview.kitchen': 'Kitchen pulse', 'overview.openKitchen': 'Open kitchen display', 'overview.allOrders': 'All orders',
    'floor.title': 'Live floor', 'floor.add': 'Add table', 'floor.save': 'Save floor changes', 'floor.noTables': 'No tables configured', 'floor.section': 'Floor / section', 'floor.seats': 'Seats', 'floor.status': 'Current status',
    'menu.title': 'Your menu', 'menu.add': 'Add dish', 'team.title': 'Team & guest requests', 'billing.title': 'Billing', 'profile.title': 'Account profile', 'profile.language': 'Language', 'profile.save': 'Save preference',
    'guest.needHelp': 'Need a hand?', 'guest.wifi': 'WiFi', 'guest.menu': 'Menu', 'guest.rewards': 'Rewards', 'guest.games': 'Table games', 'guest.bill': 'Bill & payment', 'guest.add': 'Add', 'guest.send': 'Send order to kitchen',
  },
  hi: {
    'nav.overview': 'अवलोकन', 'nav.floor': 'फ्लोर', 'nav.kitchen': 'रसोई', 'nav.orders': 'ऑर्डर', 'nav.menu': 'मेन्यू', 'nav.billing': 'बिलिंग', 'nav.team': 'टीम', 'nav.reports': 'रिपोर्ट',
    'overview.title': 'रेस्तरां अवलोकन', 'overview.orders': 'खुले ऑर्डर', 'overview.occupied': 'भरी हुई टेबल', 'overview.available': 'खाली टेबल', 'overview.requests': 'मेहमान अनुरोध',
    'overview.tickets': 'कोई खुला टिकट नहीं', 'overview.floorStatus': 'फ्लोर स्थिति', 'overview.noFloor': 'फ्लोर सेट नहीं है', 'overview.addTables': 'सेवा शुरू करने के लिए टेबल और QR कोड जोड़ें।', 'overview.kitchen': 'रसोई स्थिति', 'overview.openKitchen': 'रसोई डिस्प्ले खोलें', 'overview.allOrders': 'सभी ऑर्डर',
    'floor.title': 'लाइव फ्लोर', 'floor.add': 'टेबल जोड़ें', 'floor.save': 'फ्लोर बदलाव सहेजें', 'floor.noTables': 'कोई टेबल सेट नहीं है', 'floor.section': 'फ्लोर / सेक्शन', 'floor.seats': 'सीटें', 'floor.status': 'वर्तमान स्थिति',
    'menu.title': 'आपका मेन्यू', 'menu.add': 'डिश जोड़ें', 'team.title': 'टीम और मेहमान अनुरोध', 'billing.title': 'बिलिंग', 'profile.title': 'खाता प्रोफ़ाइल', 'profile.language': 'भाषा', 'profile.save': 'पसंद सहेजें',
    'guest.needHelp': 'मदद चाहिए?', 'guest.wifi': 'वाई-फ़ाई', 'guest.menu': 'मेन्यू', 'guest.rewards': 'रिवॉर्ड', 'guest.games': 'टेबल गेम', 'guest.bill': 'बिल और भुगतान', 'guest.add': 'जोड़ें', 'guest.send': 'रसोई में ऑर्डर भेजें',
  },
  kn: {
    'nav.overview': 'ಅವಲೋಕನ', 'nav.floor': 'ಫ್ಲೋರ್', 'nav.kitchen': 'ಅಡುಗೆಮನೆ', 'nav.orders': 'ಆರ್ಡರ್‌ಗಳು', 'nav.menu': 'ಮೆನು', 'nav.billing': 'ಬಿಲ್ಲಿಂಗ್', 'nav.team': 'ತಂಡ', 'nav.reports': 'ವರದಿಗಳು',
    'overview.title': 'ರೆಸ್ಟೋರೆಂಟ್ ಅವಲೋಕನ', 'overview.orders': 'ತೆರೆದ ಆರ್ಡರ್‌ಗಳು', 'overview.occupied': 'ತುಂಬಿದ ಟೇಬಲ್‌ಗಳು', 'overview.available': 'ಲಭ್ಯ ಟೇಬಲ್‌ಗಳು', 'overview.requests': 'ಅತಿಥಿ ವಿನಂತಿಗಳು',
    'overview.tickets': 'ತೆರೆದ ಟಿಕೆಟ್‌ಗಳಿಲ್ಲ', 'overview.floorStatus': 'ಫ್ಲೋರ್ ಸ್ಥಿತಿ', 'overview.noFloor': 'ಫ್ಲೋರ್ ಹೊಂದಿಸಲಾಗಿಲ್ಲ', 'overview.addTables': 'ಸೇವೆ ಆರಂಭಿಸಲು ಟೇಬಲ್‌ಗಳು ಮತ್ತು QR ಕೋಡ್‌ಗಳನ್ನು ಸೇರಿಸಿ.', 'overview.kitchen': 'ಅಡುಗೆಮನೆ ಸ್ಥಿತಿ', 'overview.openKitchen': 'ಅಡುಗೆಮನೆ ಪ್ರದರ್ಶನ ತೆರೆಯಿರಿ', 'overview.allOrders': 'ಎಲ್ಲಾ ಆರ್ಡರ್‌ಗಳು',
    'floor.title': 'ಲೈವ್ ಫ್ಲೋರ್', 'floor.add': 'ಟೇಬಲ್ ಸೇರಿಸಿ', 'floor.save': 'ಫ್ಲೋರ್ ಬದಲಾವಣೆಗಳನ್ನು ಉಳಿಸಿ', 'floor.noTables': 'ಟೇಬಲ್‌ಗಳನ್ನು ಹೊಂದಿಸಲಾಗಿಲ್ಲ', 'floor.section': 'ಫ್ಲೋರ್ / ವಿಭಾಗ', 'floor.seats': 'ಆಸನಗಳು', 'floor.status': 'ಪ್ರಸ್ತುತ ಸ್ಥಿತಿ',
    'menu.title': 'ನಿಮ್ಮ ಮೆನು', 'menu.add': 'ತಿನಿಸು ಸೇರಿಸಿ', 'team.title': 'ತಂಡ ಮತ್ತು ಅತಿಥಿ ವಿನಂತಿಗಳು', 'billing.title': 'ಬಿಲ್ಲಿಂಗ್', 'profile.title': 'ಖಾತೆ ಪ್ರೊಫೈಲ್', 'profile.language': 'ಭಾಷೆ', 'profile.save': 'ಆದ್ಯತೆಯನ್ನು ಉಳಿಸಿ',
    'guest.needHelp': 'ಸಹಾಯ ಬೇಕೆ?', 'guest.wifi': 'ವೈ-ಫೈ', 'guest.menu': 'ಮೆನು', 'guest.rewards': 'ಬಹುಮಾನಗಳು', 'guest.games': 'ಟೇಬಲ್ ಆಟಗಳು', 'guest.bill': 'ಬಿಲ್ ಮತ್ತು ಪಾವತಿ', 'guest.add': 'ಸೇರಿಸಿ', 'guest.send': 'ಅಡುಗೆಮನೆಗೆ ಆರ್ಡರ್ ಕಳುಹಿಸಿ',
  },
} as const;
export type MessageKey = keyof typeof copy.en;
type LanguageContextValue = { language: Language; setLanguage: (language: Language) => void; t: (key: MessageKey) => string };
const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(() => {
    const saved = localStorage.getItem('dinecore-language');
    return saved === 'hi' || saved === 'kn' ? saved : 'en';
  });
  const setLanguage = (next: Language) => { setLanguageState(next); localStorage.setItem('dinecore-language', next); };
  const t = (key: MessageKey) => copy[language][key] || copy.en[key];
  return <LanguageContext.Provider value={{ language, setLanguage, t }}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const value = useContext(LanguageContext);
  if (!value) throw new Error('useLanguage must be used inside LanguageProvider.');
  return { ...value, languageNames };
}