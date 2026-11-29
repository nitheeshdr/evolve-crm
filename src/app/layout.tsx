import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { Toaster } from 'sonner';
import { parseAccent, parseTheme } from '@/lib/theme';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Evolve CRM', template: '%s · Evolve CRM' },
  description: 'A CRM that evolves: describe a feature, get it built for your workspace only.',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const c = await cookies();
  const theme = parseTheme(c.get('theme')?.value);
  const accent = parseAccent(c.get('accent')?.value);
  return (
    <html
      lang="en"
      className={`${theme} ${GeistSans.variable} ${GeistMono.variable}`}
      data-accent={accent === 'default' ? undefined : accent}
    >
      <body>
        {children}
        <Toaster position="bottom-center" toastOptions={{ className: '!rounded-full !bg-ink !text-paper !border-0' }} />
      </body>
    </html>
  );
}
