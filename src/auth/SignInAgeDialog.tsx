import { Checkbox } from '../layout/SelectionInput';
import { useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { followPageLink } from '../navigation';
import { usePreferences } from '../PreferencesProvider';
import { aboutSectionPath } from '../about/aboutRoutes';
import { standardLanguage, type Language } from '../preferences';
import { siteUpdates } from '../locales/siteUpdates';
import { useAccountAuth } from './accountAuth';
import './minecraft-account.css';
import './sign-in-age.css';

type Copy = { title: string; description: string; confirm: string; review: string; remember: string; saved: string; signIn: string; reset: string; cancel: string };
const signInAgeMessages = {
  en: {
    title: 'Confirm your age',
    description: 'The Capycraft Minecraft community is open to players aged 13 and older. To sign in on the website, you must be at least 16.',
    confirm: 'I confirm that I am 16 or older and wish to sign in.',
    review: 'I confirm I am 16 or older.',
    saved: 'Age confirmation preference saved for this device.',
    remember: 'This is my personal device. Do not show this message again.',
    signIn: 'I am 16 or older — Sign in', reset: 'Show age confirmation again', cancel: 'Cancel',
  },
  cs: {
    title: 'Potvrďte svůj věk',
    description: 'Minecraftová komunita Capycraft je otevřená hráčům od 13 let. K přihlášení na webu musíte mít alespoň 16 let.',
    confirm: 'Potvrzuji, že je mi alespoň 16 let a chci se přihlásit.',
    review: 'Potvrzuji, že je mi alespoň 16 let.',
    saved: 'Nastavení potvrzení věku bylo uloženo pro toto zařízení.',
    remember: 'Toto je moje osobní zařízení. Tuto zprávu už nezobrazovat.',
    signIn: 'Je mi alespoň 16 let — Přihlásit se', reset: 'Znovu zobrazovat potvrzení věku', cancel: 'Zrušit',
  },
  de: {
    title: 'Alter bestätigen',
    description: 'Die Minecraft-Community von Capycraft steht Spielern ab 13 Jahren offen. Für die Anmeldung auf der Website musst du mindestens 16 Jahre alt sein.',
    confirm: 'Ich bestätige, dass ich mindestens 16 Jahre alt bin und mich anmelden möchte.',
    review: 'Ich bestätige, dass ich mindestens 16 Jahre alt bin.',
    saved: 'Die Einstellung zur Altersabfrage wurde für dieses Gerät gespeichert.',
    remember: 'Dies ist mein persönliches Gerät. Diese Meldung nicht mehr anzeigen.',
    signIn: 'Ich bin mindestens 16 — Anmelden', reset: 'Altersabfrage wieder anzeigen', cancel: 'Abbrechen',
  },
  es: {
    title: 'Confirma tu edad',
    description: 'La comunidad de Minecraft de Capycraft está abierta a jugadores de 13 años o más. Para iniciar sesión en la web, debes tener al menos 16 años.',
    confirm: 'Confirmo que tengo 16 años o más y quiero iniciar sesión.',
    review: 'Confirmo que tengo 16 años o más.',
    saved: 'La preferencia de confirmación de edad se ha guardado para este dispositivo.',
    remember: 'Este es mi dispositivo personal. No volver a mostrar este mensaje.',
    signIn: 'Tengo 16 años o más — Iniciar sesión', reset: 'Volver a mostrar la confirmación de edad', cancel: 'Cancelar',
  },
  fr: {
    title: 'Confirmez votre âge',
    description: 'La communauté Minecraft de Capycraft est ouverte aux joueurs dès 13 ans. Vous devez avoir au moins 16 ans pour vous connecter au site.',
    confirm: 'Je confirme avoir au moins 16 ans et souhaite me connecter.',
    review: 'Je confirme avoir au moins 16 ans.',
    saved: 'La préférence de confirmation d’âge a été enregistrée pour cet appareil.',
    remember: 'C’est mon appareil personnel. Ne plus afficher ce message.',
    signIn: 'J’ai au moins 16 ans — Connexion', reset: 'Réafficher la confirmation d’âge', cancel: 'Annuler',
  },
  ja: {
    title: '年齢を確認してください',
    description: 'Capycraft の Minecraft コミュニティには13歳以上の方が参加できます。ウェブサイトにログインするには16歳以上である必要があります。',
    confirm: '私は16歳以上で、ログインを希望します。',
    review: '私は16歳以上です。',
    saved: 'この端末の年齢確認設定を保存しました。',
    remember: 'これは私個人の端末です。このメッセージを今後表示しない。',
    signIn: '16歳以上です — ログイン', reset: '年齢確認を再表示する', cancel: 'キャンセル',
  },
  uk: {
    title: 'Підтвердьте свій вік',
    description: 'Спільнота Minecraft Capycraft відкрита для гравців від 13 років. Щоб увійти на сайт, вам має бути щонайменше 16 років.',
    confirm: 'Підтверджую, що мені щонайменше 16 років і я хочу ввійти.',
    review: 'Підтверджую, що мені щонайменше 16 років.',
    saved: 'Налаштування підтвердження віку збережено для цього пристрою.',
    remember: 'Це мій особистий пристрій. Більше не показувати це повідомлення.',
    signIn: 'Мені щонайменше 16 — Увійти', reset: 'Знову показувати підтвердження віку', cancel: 'Скасувати',
  },
} satisfies Record<Exclude<ReturnType<typeof standardLanguage>, 'lv'>, Copy>;

export function signInAgeText(language: Language): Copy {
  const locale = standardLanguage(language);
  // Keep the reviewed declaration in English where a reviewed local version is unavailable.
  return locale === 'lv' ? signInAgeMessages.en : signInAgeMessages[locale];
}

function AgeConfirmationFields({ text, descriptionId, remember, setRemember, onNavigate }: {
  text: Copy; descriptionId?: string; remember: boolean; setRemember: (remember: boolean) => void; onNavigate: () => void;
}) {
  const { aboutText } = usePreferences();

  function openPolicy(event: MouseEvent<HTMLAnchorElement>) {
    if (followPageLink(event)) onNavigate();
  }

  return <>
    <p id={descriptionId}>{text.description}</p>
    <ul className="sign-in-age-links">
      <li><a href={aboutSectionPath('terms')} onClick={openPolicy}>{aboutText.titles.terms}</a></li>
      <li><a href={aboutSectionPath('privacy')} onClick={openPolicy}>{aboutText.titles.privacy}</a></li>
    </ul>
    <label className="sign-in-age-remember">
      <Checkbox checked={remember} onChange={event => setRemember(event.target.checked)} />
      {text.remember}
    </label>
  </>;
}

export function AgeConfirmationSettings({ onNavigate }: { onNavigate: () => void }) {
  const { language } = usePreferences();
  const { hideAgeDialog, rememberAgeDeclaration } = useAccountAuth();
  const text = signInAgeText(language);
  const [draft, setDraft] = useState<boolean>();
  const [result, setResult] = useState<'saved' | 'failed'>();
  const remember = draft ?? hideAgeDialog ?? false;

  return <fieldset className="sign-in-age-settings">
    <legend>{text.title}</legend>
    <AgeConfirmationFields text={text} remember={remember} onNavigate={onNavigate} setRemember={checked => {
      setDraft(checked);
      setResult(undefined);
    }} />
    <button type="button" className="minecraft-account-action" onClick={() => {
      const saved = rememberAgeDeclaration?.(remember);
      if (saved) setDraft(undefined);
      setResult(saved ? 'saved' : 'failed');
    }}>{text.review}</button>
    <div role="status">{result === 'failed' ? siteUpdates(language).saveFailed : result && text.saved}</div>
  </fieldset>;
}

export function SignInAgeDialog({ close, confirm }: {
  close: () => void; confirm: (remember: boolean) => void;
}) {
  const { language } = usePreferences();
  const text = signInAgeText(language);
  const titleId = useId();
  const descriptionId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [remember, setRemember] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    cancel.current?.focus();
    return () => { element?.close(); };
  }, []);

  return <dialog className="minecraft-account sign-in-age-dialog" ref={dialog}
    aria-labelledby={titleId} aria-describedby={descriptionId} onClose={close}>
    <h2 id={titleId}>{text.title}</h2>
    <AgeConfirmationFields text={text} descriptionId={descriptionId} remember={remember} setRemember={setRemember} onNavigate={close} />
    <div className="sign-in-age-actions">
      <button ref={cancel} type="button" className="minecraft-account-action" onClick={() => dialog.current?.close()}>{text.cancel}</button>
      <button type="button" className="minecraft-account-action sign-in-age-confirm" onClick={() => {
        dialog.current?.close();
        confirm(remember);
      }}>{text.confirm}</button>
    </div>
  </dialog>;
}
