import { followPageLink } from '../navigation';
import { aboutSectionPath } from './aboutRoutes';

export function TermsOfService() {
  return <article lang="en" aria-labelledby="about-page-title">
    <p>Capycraft is an independent Minecraft community project providing information, gameplay statistics, and community tools. By using the website and its services, you agree to follow these basic rules.</p>
    <section>
      <h2>Respect the community</h2>
      <p>Treat other users, players, and administrators respectfully. Harassment, discrimination, threats, and abusive behavior are not permitted.</p>
    </section>
    <section>
      <h2>Age requirements</h2>
      <p>The Capycraft Minecraft community is open to players aged 13 and older. You must be at least 16 to sign in on the website, including through a connected sign-in provider. Confirm your age truthfully each time you start a new sign-in. Public statistics are available without signing in. The <a href={aboutSectionPath('privacy')} onClick={followPageLink}>Privacy Policy</a> explains how the age confirmation works.</p>
    </section>
    <section>
      <h2>Use the services responsibly</h2>
      <p>Do not deliberately exploit bugs, interfere with service availability, bypass access restrictions, abuse the API, or manipulate gameplay statistics and leaderboards. Report security issues responsibly to the administration.</p>
    </section>
    <section>
      <h2>Follow server rules</h2>
      <p>When participating in Capycraft Minecraft servers or community channels, follow any applicable rules those services make available. These website terms do not replace individual server rules. Follow the relevant platform terms, including the{' '}
        <a href="https://www.minecraft.net/en-us/eula">Minecraft EULA</a> and{' '}
        <a href="https://discord.com/terms">Discord Terms of Service</a> when using those services.</p>
    </section>
    <section>
      <h2>Respect intellectual property</h2>
      <p>Respect the rights of Minecraft, mod developers, artists, and other creators. See our{' '}
        <a href={aboutSectionPath('copyright')} onClick={followPageLink}>Copyright &amp; Fair Use Policy</a> for more information and instructions for reporting copyright concerns.</p>
    </section>
    <section>
      <h2>Service availability and moderation</h2>
      <p>Capycraft is a community project. Features may change or become temporarily unavailable. Administrators may restrict access when necessary to address abuse, protect the community, or enforce applicable rules, subject to applicable law.</p>
    </section>
    <section>
      <h2>Contact</h2>
      <p>Questions and concerns may be directed to the Capycraft administration through our official Discord server. See the{' '}
        <a href={aboutSectionPath('contact')} onClick={followPageLink}>Contact page</a> for details. These terms do not limit rights that cannot lawfully be waived.</p>
    </section>
  </article>;
}
