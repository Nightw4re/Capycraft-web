# Privacy Policy — Capycraft

**Maintainer draft. Publication is on hold.** This is the canonical English draft of the full policy. The [English interim notice](../src/about/interimPrivacyNotice.ts) is separate. Resolve the [publication checklist](privacy-audit.md#administrator-checklist-before-publication), including audience language and accessibility requirements, before entering approved prose and disclosures in the [central configuration](privacy-audit.md#legal-configuration-and-publication).

**Last updated** [Enter the actual approval or publication date.]

## 1. Scope and who we are

Capycraft is a community website for Minecraft server information, player statistics, achievements, quests and leaderboards. This notice covers what happens to your personal information when you browse the site, sign in, link a Minecraft account or play on a connected server. It also covers players who have never created a Capycraft website account.

WYRD Corporation supplied the company name, correspondence address, operating countries, and contact email shown in the interim notice. The [central legal configuration](../legal.config.mts) supplies these details to the website and holds them for the full policy. The countries describe where Capycraft operates. The correspondence address and operating countries do not establish the jurisdiction of incorporation.

[Confirm the controller's identity and responsibilities separately from the interim operator disclosure. Verify the roles of the website and Minecraft server operators and add any applicable representative or data protection officer. The supplied address is for correspondence. Company registration and nonprofit status have not been independently verified.]

## 2. Minecraft player information and public statistics

Capycraft runs separate Minecraft server and modpack instances. The servers use player records to run the game and preserve progress between visits. A saved world may hold inventory, statistics, advancements, quest progress and other world records tied to a Minecraft account identifier (UUID) or username. This is personal data when it can be linked to an identifiable person. Aggregate information is anonymous only when no one can reasonably be identified from it, including in combination with other available information.

Where features are enabled, connected game servers can send usernames, UUIDs, player history and selected gameplay data to Capycraft Web. This can include online status, last-seen information, play time, latency, game status, advancements and quest progress. Some quest progress belongs to a player's team. Inventory access is limited to a separately configured local development feature in the reviewed website code.

The website uses selected data for server information, player profiles and statistics. It uses a database to prepare data for display, cache progress and skin lookups, and store records such as player history and account links. A cache refresh can leave a prior record in storage until it is replaced or removed.

Where enabled, rankings and gameplay statistics are public by default, subject to the controller's documented lawful-basis assessment and applicable safeguards. Visitors can view them without signing in. Capycraft uses them to show player statistics and progress, support community competition and help players compare results fairly. Players can appear while offline or without a website account.

- **Player identity and avatars.** Lists, profiles and leaderboard entries can show a Minecraft username and skin icon. Public data feeds can return an eligible Minecraft skin image.
- **Progression and rankings.** Leaderboards show ranks and counts of completed advancements or quests. Profiles and public progress feeds can show which achievements or quests were completed and when. Quest results can reflect a team's progress.
- **Gameplay activity and presence.** Lists, profiles and public data feeds can show online status, total play time, the date and time a player was last seen, and details about a live connection, such as latency. Last-seen information may reflect the most recent website observation. Exact last-seen timestamps can appear in public data feeds.
- **Game mode and eligibility context.** Profiles and roster feeds can show information such as game mode, operator status and past Creative play. These details help people interpret results that may have been affected by Creative mode or operator privileges. The current leaderboard orders entries by completion counts.

[Planned safeguard. After implementation and verification, public last-seen information will show only a calendar day based on UTC. The website will display Today, Yesterday or an older date without a time. Public feeds and caches will use the same day-level precision. Keep the current disclosure above until this is verified.] See the [high-priority TODO](../TODO.md#high-priority).

These fields describe gameplay and in-game identity. Usernames, UUIDs, skin icons and gameplay records may be personal information if they identify a person directly or indirectly. Public gameplay responses omit UUIDs, private account links, email addresses, sign-in data and IP addresses.

Capycraft's proposed legitimate interest under GDPR Article 6(1)(f) for rankings is to support community participation, friendly competition and recognition of gameplay achievements. [The controller still needs to approve the basis and document necessity, player expectations, risks and safeguards, especially for younger players. Assess profile and presence disclosures separately.] See the audit's [leaderboard assessment](privacy-audit.md#leaderboard-legitimate-interest-review).

Players with a linked Minecraft account can hide last-seen information, equipment, inventory, quests or advancements for that server in website account settings. Hiding advancements or quests removes the player from that leaderboard for that server. Hiding other details does not affect leaderboards. Online status can still be visible when last seen is hidden. Capycraft keeps the selected settings with the linked Minecraft account and uses them when preparing public responses. Players can contact an administrator privately through an authenticated Minecraft account or use a verified Clerk link to establish account ownership. A dedicated administrator workflow to hide statistics is still planned.

To display a player's appearance, Capycraft may look up and cache a Minecraft skin. The profile, session and texture services receive, respectively, a username, UUID and texture identifier during the lookup.

[Confirm enabled sources, production fields and recipients. Approve separate assessments for [rankings](privacy-audit.md#leaderboard-legitimate-interest-review) and [list and profile disclosures](privacy-audit.md#roster-and-profile-disclosure-review). Explain how players receive the notice when their information comes from a server.]

## 3. Website accounts and Minecraft account linking

Where sign-in is enabled, Capycraft uses Clerk to verify sign-ins, manage accounts and maintain sessions. Depending on the sign-in method and settings, Clerk can process account identifiers, profile information, sign-in and session information, IP addresses and device information, and contact details such as an email address used for verification. A sign-in provider such as Discord can also send account information to Clerk if you use it to sign in. The website reads the session identifier, display name or username, and avatar. The Capycraft account database stores the Clerk user ID and the date the local account row was first created.

If you choose to link a Minecraft account, request a short-lived code in-game on a server that supports linking and enter it on Capycraft while signed in. Capycraft forwards the code and a reference for the attempt to the connected server to verify ownership. It stores an expiring digest of the code for verification retries. When linking succeeds, Capycraft stores the website account identifier, the Minecraft UUID and username, the server, and the attempt reference. You can retrieve your own links while signed in. Public player statistics omit those links. The link persists after sign-out and establishes an association between accounts without verifying your civil identity.

[Confirm enabled sign-in methods, lawful bases, required data and effects of withholding it. Describe the approved account deletion and unlinking process for both provider and Capycraft records. The current website has no automatic local cleanup after an account is deleted in Clerk.]

## 4. Security, technical information and browser storage

Capycraft uses IP addresses and website account IDs to limit repeated linking attempts. The game-server integration also uses the connection address to handle requests. [Confirm any data used for game or community moderation, including whether login or chat logs are retained, and document actual logging purposes, lawful bases, access and retention.]

The site saves preferences such as language, appearance and display settings in your browser. It remembers your selected server in the current browser tab and caches an offline page. Authentication services can use cookies or other storage for sign-in and sessions.

[List the storage and deployment tools actually in use, including any analytics. Describe what each stores, its purpose and lifetime, and any choices or consent required.]

## 5. External services and recipients

Clerk's published terms describe its role as a processor or service provider when handling authentication data on behalf of its customers. Clerk describes a separate controller role when it uses account information for its own purposes, such as administering its customer relationships. Capycraft and the relevant Minecraft server handle the game linking code. [Clerk privacy notice](https://clerk.com/legal/privacy) · [Clerk data processing addendum](https://clerk.com/legal/dpa)

The operator reports using Cloudflare for website delivery, caching, network security and abuse prevention. Where traffic passes through Cloudflare, it can process IP addresses, request details such as URLs, and the content it forwards or caches. Depending on the features enabled, Cloudflare can process security event logs and use cookies for security checks. Cloudflare describes acting as a processor for customer traffic and customer logs it handles on the customer's behalf, and as a separate controller for its own activities such as managing customer relationships. [Cloudflare privacy notice](https://www.cloudflare.com/privacypolicy/) · [Cloudflare data processing addendum](https://www.cloudflare.com/cloudflare-customer-dpa/)

Use the Capycraft privacy contact for questions or rights requests about information handled on Capycraft's behalf. The providers' own privacy notices explain their independent uses of information and how to contact them about those uses.

Capycraft queries Minecraft profile, session and texture services for skin lookups. Discord can receive information when you choose to use a configured Discord sign-in option or visit Discord through the community link. [Microsoft privacy statement](https://www.microsoft.com/privacy/privacystatement) · [Discord privacy policy](https://discord.com/privacy)

[Confirm actual hosting and network recipients, what traffic and responses are involved, and any cookies, caching or logs.]

### International data transfers

Capycraft operates in the United States and Japan. Personal information may be accessed or processed in another country when a provider or administrator there receives or can access it. Clerk documents US hosting for its sign-in service. Cloudflare operates a global network and describes processing some traffic metadata in the United States and Europe. [Clerk security and hosting information](https://clerk.com/security) · [Cloudflare processing information](https://www.cloudflare.com/trust-hub/gdpr/)

Where EU transfer rules apply, possible safeguards include an adequacy decision covering the recipient. For example, the EU–US Data Privacy Framework can cover transfers to a participating US recipient while the decision is valid and the transfer falls within its scope. Where an applicable adequacy decision is unavailable, standard contractual clauses and any necessary additional protections may be appropriate. Use the privacy contact in this notice to ask where your information is processed, which safeguards apply to the transfer and how to obtain a copy where applicable. [European Commission adequacy decisions](https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/adequacy-decisions_en) · [Clerk transfer terms](https://clerk.com/legal/dpa) · [Cloudflare transfer terms](https://www.cloudflare.com/cloudflare-customer-dpa/)

[Before publication, state the Capycraft-specific locations, recipients, onward transfers and applicable safeguards, including under GDPR Chapter V or Japan's APPI where applicable. Confirm the basis and how a person can obtain further information or a copy of the safeguards as applicable. See the [international privacy assessment](privacy-audit.md#international-privacy-assessment).]

## 6. Data retention

Capycraft's retention policy is to keep instance-specific gameplay records as needed during the operational lifetime of the server instance, subject to applicable individual rights. This includes temporarily offline worlds genuinely retained so play can resume. Server administrators are responsible for coordinating removal of retired-instance records from the game server, databases, caches and public feeds, including leaderboard entries, subject to applicable retention requirements or documented exceptions. Shared account or identity records may still be needed for other active instances. The retirement cleanup and verification work is planned.

If disaster-recovery backups exist, the intended practice is to retain them only while needed for recovery. Recovery requirements, rotation and available capacity inform the schedule. Obsolete copies should be removed when no longer necessary.

[Verify the retirement cleanup, suppressed-record checks, and any justified exceptions before describing deletion as operational. Actual backup use, rotation, expiry, and restore safeguards remain unverified. Confirm separate retention criteria for shared identities, account links, verification attempts, IP rate-limit records, logs, skin caches, and provider records. See the [retirement procedure](privacy-audit.md#intended-instance-retirement-and-backup-procedure).]

## 7. Your privacy rights

Depending on the applicable law and circumstances, you may be entitled to access or correct your information, ask us to erase it or restrict how we use it, or receive a portable copy. If we rely on your consent, you can withdraw it. You can also lodge a complaint with a competent data protection supervisory authority.

In the United States, federal protections such as the FTC Act and, where applicable, the Children's Online Privacy Protection Rule can apply alongside state laws. Applicable state laws may provide rights to know what we collect or disclose, access, correct or delete information, obtain a copy, opt out of certain uses or disclosures, or appeal a decision. [FTC Act](https://www.ftc.gov/legal-library/browse/statutes/federal-trade-commission-act) · [FTC children's privacy rule](https://www.ftc.gov/legal-library/browse/rules/childrens-online-privacy-protection-rule-coppa) · [US state example: California Attorney General](https://www.oag.ca.gov/privacy/ccpa)

Where Japan's Act on the Protection of Personal Information (APPI) applies, you may have rights relating to the purpose of use, disclosure, correction, and suspension of use or provision, subject to the Act's conditions. Specific rights and deadlines depend on the applicable law and the request. [Japan Personal Information Protection Commission](https://www.ppc.go.jp/en/legal/)

### Requests about Minecraft records

Use the private contact listed on this page, or contact an administrator privately from your authenticated Minecraft account. If we need to verify that the records are yours, we can check control of your authenticated Minecraft account in-game or of a Clerk account with a verified link to that Minecraft account. A website account is optional for the in-game route. If neither route works, we may consider other reliable, proportionate evidence. A username, UUID or unverified email claim alone does not establish control. Keep passwords, session tokens and linking codes private.

Where GDPR applies, we respond without undue delay and normally within one month. We may extend by up to two further months if the complexity or number of requests makes that necessary. In that case we give notice and reasons within the first month. If we cannot reasonably verify identity, we explain the reason privately and withhold disclosure or erasure. If we take no action, we explain why and provide applicable complaint and judicial remedy information. [GDPR official text](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng/)

Deleting your Clerk account, unlinking Minecraft and erasing gameplay records are separate actions. [Confirm the mailbox, response ownership, privacy for team records, backup handling and how to carry out applicable requests without waiting for instance retirement.] See the [proposed rights handling and restoration procedure](privacy-audit.md#proposed-access-erasure-and-restoration-procedure).

### Right to object

If the GDPR applies and we use your information based on legitimate interests or for a task in the public interest, you can object based on your situation. Use the privacy contact or the private in-game route above. If you object, we must stop the relevant processing unless we can show compelling legitimate grounds that override your interests, rights and freedoms, or the processing is needed for legal claims. [Identify the processing this applies to after the lawful-basis assessment.] [GDPR Article 21](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng/)

[Before approval, validate the inquiry mailbox and the handling of objections and required suppression, including for players without a website account. Add any local disclosures and complaint routes that apply, and document any applicable automated decisions with legal or similarly significant effects.]

## 8. Children and young players

The Capycraft Minecraft community is open to players aged 13 and above. To start a new website sign-in, including through an external sign-in provider, you must declare that you are 16 or older. This is a self-declaration. Capycraft does not verify age or ask for a date of birth or identity document. Public statistics and Minecraft server access do not depend on this website sign-in step. An inquiry about a younger player's public data can be raised through the same contact channels.

If you choose to hide the confirmation dialog on a personal device, your browser saves the display preference. The sign-in button still asks you to declare that you are 16 or older each time you start sign-in, and you can reset the preference. The browser can hold short-lived state to continue an authorized sign-in after a redirect. Where Clerk is enabled, it can load before the declaration to find or refresh an existing session. This can involve network information such as IP addresses and session cookies.

[Review protections for younger players and applicable child-specific requirements, including US COPPA, relevant state law and GDPR Article 8 where applicable. Confirm [provider terms applicable to younger players](privacy-audit.md#provider-age-terms) and verify production startup requests and hosted sign-in paths before relying on the in-app self-declaration. Explain applicable notices, parental rights and safeguards in language young players can understand.]

## 9. Contact and updates

For privacy inquiries, use the operator email listed on this page. You can also find Capycraft's general community contact information on the Contact page at `/about/contact`.

[Confirm that the operator email is monitored and suitable for formal rights requests from visitors and players, including people without a website account. Describe how material changes to this notice will be communicated.]
