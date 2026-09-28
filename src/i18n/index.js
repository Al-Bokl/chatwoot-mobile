import i18n from 'i18n-js';

import ar from './ar.json';
import en from './en.json';

i18n.locale = 'en';
i18n.fallbacks = true;
i18n.translations = {
  ar,
  en,
};

export default i18n;
