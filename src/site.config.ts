// Site-wide settings live in settings.json so the local editor (/admin/ → ตั้งค่าเว็บ) can change them.
import settings from './settings.json';

export type Settings = typeof settings;

export const site = { ...settings, lang: 'th' } as const;
