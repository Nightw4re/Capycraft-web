import { followPageLink } from '../navigation';
import { aboutSectionPath } from './aboutRoutes';

export function WyrdGames() {
  return <article lang="en" aria-labelledby="about-page-title">
    <p>Capycraft and WYRD Games are operated by WYRD Corporation as a not-for-profit division. We run the servers, the website, and the community because we enjoy building them together, not to make money.</p>
    <section>
      <h2>Not operated for profit</h2>
      <p>WYRD Games does not operate for profit. Nobody draws a profit from Capycraft, and there are no paid in-game perks or advantages.</p>
    </section>
    <section>
      <h2>Where the money goes</h2>
      <p>All proceeds go back into the project:</p>
      <ul>
        <li><strong>Hosting:</strong> game servers, the website, storage, and backups.</li>
        <li><strong>Development:</strong> tools, services, and the time needed to build and maintain Capycraft.</li>
        <li><strong>Community:</strong> events, moderation, and anything else that keeps Capycraft a friendly place to play.</li>
      </ul>
    </section>
    <section>
      <h2>Donations</h2>
      <p>Donations are voluntary and help cover the monthly server cost shown on the{' '}
        <a href="/" onClick={followPageLink}>home page</a>. WYRD Games operates under WYRD Corporation, which is not a 501(c)(3) charitable organization, so donations are not tax-deductible.</p>
    </section>
    <section>
      <h2>Questions</h2>
      <p>If you have questions about how Capycraft is funded, see the{' '}
        <a href={aboutSectionPath('contact')} onClick={followPageLink}>Contact page</a>.</p>
    </section>
  </article>;
}
