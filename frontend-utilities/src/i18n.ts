import i18n from 'i18next'

import { initReactI18next } from 'react-i18next'

import th from './locales/th.json'
import en from './locales/en.json'
import { installApexLocale } from './lib/apexLocale'

i18n.use(initReactI18next).init({
    resources: {
        th: {
            translation: th,
        },

        en: {
            translation: en,
        },
    },

    lng: 'th',

    fallbackLng: 'th',

    interpolation: {
        escapeValue: false,
    },
})

// ชื่อเดือน/วันในกราฟ ApexCharts ตามภาษาที่เลือก
installApexLocale(i18n)

export default i18n