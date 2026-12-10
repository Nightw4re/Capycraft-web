import { usePreferences } from '../PreferencesProvider';
import { buttonColors, dyeColors, languageOptions } from '../preferences';
import { HeaderPicker } from './HeaderPicker';
import { siteUpdates } from '../locales/siteUpdates';
import './header-controls.css';

const englishNames = new Intl.DisplayNames('en', { type: 'language' });
const languages = languageOptions.map(option => ({ ...option, searchLabel: englishNames.of(option.value) }));

export function HeaderAppearanceControls() {
  const { language, buttonColor, text, update } = usePreferences();
  const copy = siteUpdates(language);
  return <>
    <HeaderPicker
      label={text.buttonColor}
      value={buttonColor}
      swatches
      options={buttonColors.map(color => ({ value: color, label: text.colors[color], swatchColor: dyeColors[color] }))}
      onChange={buttonColor => update({ buttonColor })}
    />
    <HeaderPicker label={text.language} value={language} options={languages} onChange={language => update({ language })}
      search={{ label: copy.searchLanguages, empty: copy.noLanguages }} />
  </>;
}
