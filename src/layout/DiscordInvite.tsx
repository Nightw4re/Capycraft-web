import discordLogo from '../../assets/discord-symbol-white.svg';
import { usePreferences } from '../PreferencesProvider';
import { publicLegalConfig } from '../../.local-artifacts/legal-public.mts';

export function DiscordInvite() {
  const { text } = usePreferences();
  return <a className="discord-invite" href={publicLegalConfig.communityDiscordUrl} target="_blank" rel="noopener noreferrer">
    <img src={discordLogo} width={36} height={27} alt="" loading="lazy" />
    {text.discordInvite}
  </a>;
}
