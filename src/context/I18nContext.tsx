import React, { createContext, useContext } from 'react';
import { Language } from '../types/wardrobe';
import { translations } from '../i18n/translations';
import { storage } from '../services/storage';

interface I18nContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: typeof translations['es'];
}

const I18nContext = createContext<I18nContextType | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const language: Language = 'ca';

  const setLanguage = (_lang: Language) => {
    storage.setLanguage('ca');
  };

  const t = translations.ca;

  return (
    <I18nContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </I18nContext.Provider>
  );
};

export const useI18n = () => {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return context;
};
