export const THEMES = ['light', 'cream', 'dark'] as const;
export const ACCENTS = ['default', 'ocean', 'grove', 'iris', 'rose', 'teal', 'slate'] as const;
export type Theme = (typeof THEMES)[number];
export type Accent = (typeof ACCENTS)[number];

export function parseTheme(v: string | undefined): Theme {
  return (THEMES as readonly string[]).includes(v ?? '') ? (v as Theme) : 'light';
}
export function parseAccent(v: string | undefined): Accent {
  return (ACCENTS as readonly string[]).includes(v ?? '') ? (v as Accent) : 'default';
}
