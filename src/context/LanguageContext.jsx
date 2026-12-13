import { createContext, useContext, useState } from 'react'
import translations from '../lib/translations'

const LanguageContext = createContext(null)

export function LanguageProvider({ children }) {
  const [lang, setLang] = useState(() => localStorage.getItem('sitetrack_lang') || 'he')

  function changeLanguage(newLang) {
    setLang(newLang)
    localStorage.setItem('sitetrack_lang', newLang)
  }

  function t(key) {
    return translations[lang]?.[key] ?? translations['he']?.[key] ?? key
  }

  const dir = translations[lang]?.dir ?? 'rtl'

  return (
    <LanguageContext.Provider value={{ lang, changeLanguage, t, dir }}>
      {children}
    </LanguageContext.Provider>
  )
}

export function useLanguage() {
  return useContext(LanguageContext)
}
