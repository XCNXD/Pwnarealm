import {
  siBluesky,
  siBuymeacoffee,
  siDevdotto,
  siDiscord,
  siFacebook,
  siGithub,
  siGitlab,
  siHackerone,
  siHackthebox,
  siInstagram,
  siKofi,
  siLine,
  siMastodon,
  siMedium,
  siReddit,
  siRootme,
  siRss,
  siStackoverflow,
  siSteam,
  siSubstack,
  siTelegram,
  siThreads,
  siTiktok,
  siTryhackme,
  siTwitch,
  siX,
  siYoutube,
} from 'simple-icons';

/** A 24×24 single-path mark. `hosts` lets a link pick its icon from its URL. */
interface SocialIcon {
  label: string;
  path: string;
  hosts?: string[];
}

const brand = (icon: { title: string; path: string }, ...hosts: string[]): SocialIcon => ({
  label: icon.title,
  path: icon.path,
  hosts,
});

export const SOCIAL_ICONS = {
  github: brand(siGithub, 'github.com'),
  gitlab: brand(siGitlab, 'gitlab.com'),
  medium: brand(siMedium, 'medium.com'),
  x: brand(siX, 'x.com', 'twitter.com'),
  discord: brand(siDiscord, 'discord.gg', 'discord.com'),
  youtube: brand(siYoutube, 'youtube.com', 'youtu.be'),
  facebook: brand(siFacebook, 'facebook.com', 'fb.com'),
  instagram: brand(siInstagram, 'instagram.com'),
  threads: brand(siThreads, 'threads.net', 'threads.com'),
  tiktok: brand(siTiktok, 'tiktok.com'),
  telegram: brand(siTelegram, 't.me', 'telegram.me'),
  line: brand(siLine, 'line.me'),
  twitch: brand(siTwitch, 'twitch.tv'),
  reddit: brand(siReddit, 'reddit.com'),
  mastodon: brand(siMastodon, 'mastodon.social'),
  bluesky: brand(siBluesky, 'bsky.app'),
  // Simple Icons dropped LinkedIn at the brand's request; this is the same mark.
  linkedin: {
    label: 'LinkedIn',
    hosts: ['linkedin.com'],
    path: 'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z',
  },
  hackthebox: brand(siHackthebox, 'hackthebox.com', 'hackthebox.eu'),
  tryhackme: brand(siTryhackme, 'tryhackme.com'),
  hackerone: brand(siHackerone, 'hackerone.com'),
  rootme: brand(siRootme, 'root-me.org'),
  stackoverflow: brand(siStackoverflow, 'stackoverflow.com'),
  devto: brand(siDevdotto, 'dev.to'),
  substack: brand(siSubstack, 'substack.com'),
  steam: brand(siSteam, 'steamcommunity.com'),
  kofi: brand(siKofi, 'ko-fi.com'),
  buymeacoffee: brand(siBuymeacoffee, 'buymeacoffee.com'),
  rss: brand(siRss),
  email: {
    label: 'Email',
    path: 'M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4-8 5-8-5V6l8 5 8-5v2z',
  },
  website: {
    label: 'Website',
    path: 'M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zm6.93 6h-2.95a15.65 15.65 0 0 0-1.38-3.56A8.03 8.03 0 0 1 18.92 8zM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96zM4.26 14C4.1 13.36 4 12.69 4 12s.1-1.36.26-2h3.38c-.08.66-.14 1.32-.14 2s.06 1.34.14 2H4.26zm.82 2h2.95c.32 1.25.78 2.45 1.38 3.56A7.987 7.987 0 0 1 5.08 16zm2.95-8H5.08a7.987 7.987 0 0 1 4.33-3.56A15.65 15.65 0 0 0 8.03 8zM12 19.96c-.83-1.2-1.48-2.53-1.91-3.96h3.82c-.43 1.43-1.08 2.76-1.91 3.96zM14.34 14H9.66c-.09-.66-.16-1.32-.16-2s.07-1.35.16-2h4.68c.09.65.16 1.32.16 2s-.07 1.34-.16 2zm.25 5.56c.6-1.11 1.06-2.31 1.38-3.56h2.95a8.03 8.03 0 0 1-4.33 3.56zM16.36 14c.08-.66.14-1.32.14-2s-.06-1.34-.14-2h3.38c.16.64.26 1.31.26 2s-.1 1.36-.26 2h-3.38z',
  },
} satisfies Record<string, SocialIcon>;

export type SocialIconName = keyof typeof SOCIAL_ICONS;

/** A profile link as stored in settings.json. `icon` is a SOCIAL_ICONS key, or "auto". */
export interface SocialLink {
  label: string;
  href: string;
  icon: string;
}

function detect(href: string): SocialIconName {
  if (href.startsWith('mailto:')) return 'email';
  let host = '';
  try {
    host = new URL(href).hostname.replace(/^www\./, '');
  } catch {
    // Not a URL yet (half-typed in the editor): generic icon.
  }
  for (const [name, icon] of Object.entries(SOCIAL_ICONS) as [SocialIconName, SocialIcon][]) {
    if (icon.hosts?.some((h) => host === h || host.endsWith(`.${h}`))) return name;
  }
  return /\/(?:rss|feed)(?:\.xml)?\/?$/.test(href) ? 'rss' : 'website';
}

/** What a profile link shows: its chosen icon, or for "auto" the brand that owns its host. */
export function resolveSocial(link: SocialLink) {
  const name = link.icon in SOCIAL_ICONS ? (link.icon as SocialIconName) : detect(link.href);
  const icon: SocialIcon = SOCIAL_ICONS[name];
  return { href: link.href, name, label: link.label.trim() || icon.label, path: icon.path };
}
