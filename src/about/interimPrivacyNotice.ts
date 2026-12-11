export const privacyPolicyTitle = 'Privacy Policy';

export const interimPrivacySections = [
  {
    heading: 'Minecraft gameplay and public statistics',
    paragraphs: [
      'Capycraft runs separate Minecraft server and modpack instances. The servers keep player records so progress carries over between visits. Connected servers can share Minecraft usernames, account IDs (UUIDs), and gameplay information such as play time, advancements, and quest progress with the website. The website stores player history and account links in a database and caches some gameplay data.',
      'Where enabled, rankings and gameplay statistics are public by default. Visitors can view them without signing in. Capycraft uses them to show player statistics and progress, support community competition and help players compare results fairly. Records can appear for players who are offline or who have never signed up for the website.',
      'Public identity and progression information can include Minecraft usernames and skin icons, rankings, achievements and completed quests. Some quest results reflect team progress.',
      'Public activity and presence information can include online status, total play time, and the date and time a player was last seen. Public data feeds can include exact last-seen timestamps. Profiles can show live connection details such as latency, and gameplay context such as game mode, operator status or past Creative play. Game context helps readers interpret results that may have been affected by Creative mode or operator privileges.',
      'These details describe a player’s in-game identity and activity. They can still be personal information if someone can identify the player from them. Public gameplay responses omit UUIDs, private account links, email addresses, sign-in data and IP addresses. Players with a linked Minecraft account can hide selected details for that server in website account settings. Hiding advancements or quests removes the player from that leaderboard for that server. Hiding other details does not affect leaderboards.',
    ],
  },
  {
    heading: 'Signing in and linking Minecraft',
    paragraphs: [
      'Where website sign-in is enabled, Clerk verifies sign-ins, manages accounts and keeps users signed in on Capycraft’s behalf. Depending on the sign-in method and settings, Clerk can process account identifiers, profile and session information, IP addresses and device information, and contact details such as an email address used for verification. If you sign in through a service such as Discord, Clerk can receive information from that service. Clerk’s privacy notice also describes how it uses account information for its own purposes, such as managing its customer relationships.',
      'Linking Minecraft is optional. To link, request a short-lived code in-game on a server that supports linking, then enter it on Capycraft while signed in. Capycraft stores the link between your website account ID and your Minecraft username, UUID, and server. Linking shows control of the two accounts. It does not verify your legal name or real-world identity.',
    ],
    links: [{ label: 'Clerk privacy notice', href: 'https://clerk.com/legal/privacy' }],
  },
  {
    heading: 'Website delivery and security',
    paragraphs: [
      'The operator reports using Cloudflare to deliver the website, protect the network and prevent abuse. For traffic it handles on Capycraft’s behalf, Cloudflare can process IP addresses, request details such as URLs, and content passed through or cached by its network. Depending on the services enabled, it can also process security logs and use cookies for security checks. Cloudflare’s privacy notice describes its own uses of account information. Capycraft uses IP addresses and website account IDs to limit repeated linking attempts.',
    ],
    links: [{ label: 'Cloudflare privacy notice', href: 'https://www.cloudflare.com/privacypolicy/' }],
  },
  {
    heading: 'International processing',
    paragraphs: [
      'Clerk documents US hosting for its service. Cloudflare operates a global network. These services can involve processing outside your country. Depending on the transfer and applicable law, safeguards can include an adequacy decision covering the recipient or standard contractual clauses with additional protections where needed. Use Capycraft’s privacy contact on this page to ask which safeguards apply to your information, request a copy where applicable, or make a privacy request about data handled on Capycraft’s behalf.',
    ],
    links: [
      { label: 'Clerk data processing terms', href: 'https://clerk.com/legal/dpa' },
      { label: 'Cloudflare data processing terms', href: 'https://www.cloudflare.com/cloudflare-customer-dpa/' },
    ],
  },
  {
    heading: 'How long records are kept',
    paragraphs: [
      'The operator’s retention policy is to keep instance-specific gameplay records as needed during the life of the instance, including while an offline world is kept so play can resume. Permanent retirement is intended to trigger removal from the game server, website database, caches, and public rankings. The cleanup process and any recovery backup settings are still being verified. Website account links and security records need separate retention rules.',
    ],
  },
  {
    heading: 'Age of our players',
    paragraphs: [
      'The Capycraft Minecraft community is open to players aged 13 and above. Website sign-in requires you to declare that you are 16 or older, including when you use an external sign-in provider. This is a self-declaration. Capycraft does not verify your age or collect your date of birth or identity documents for this step.',
      'If you choose to hide the dialog on a personal device, your browser saves only that display preference. You still declare that you are 16 or older each time you start a new sign-in, and you can reset the preference. The browser may also hold a short-lived sign-in state to continue a sign-in after a redirect.',
      'Where Clerk is enabled, it can load before the age prompt to recognize and maintain existing sessions. That can involve network information such as your IP address and existing session cookies. The Capycraft sign-in prompt and its external-provider options open only after you declare that you are 16 or older.',
    ],
  },
  {
    heading: 'Details under review',
    paragraphs: [
      'For a privacy inquiry about your Minecraft records, contact an administrator privately while signed in to the game. A verified linked Clerk account can also establish control of the linked Minecraft account. You do not need a website account to make a request. If neither route works, we may consider other reliable ways to verify control using only the information needed for the request. Administrators can receive requests about public statistics. A dedicated administrator workflow to hide statistics is still planned.',
      'The full policy will provide more detail on the data controller’s responsibilities, legal bases, recipients, transfer safeguards, retention and how to exercise privacy rights.',
    ],
  },
] as const;
