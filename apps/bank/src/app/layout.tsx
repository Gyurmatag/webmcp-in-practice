import type { Metadata } from 'next';
import { Bricolage_Grotesque, Manrope } from 'next/font/google';
import { DemoNotice } from '@/components/DemoNotice';
import { Sidebar } from '@/components/Sidebar';
import { ToastProvider } from '@/components/Toasts';
import { WebMCPRuntime } from '@/components/WebMCPRuntime';
import { currentUser } from '@/server/session';
import './globals.css';

const bricolage = Bricolage_Grotesque({ subsets: ['latin'], weight: ['600', '700'], variable: '--font-bricolage' });
const manrope = Manrope({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-manrope' });

export const metadata: Metadata = {
  title: { default: 'Online banking (demo)', template: '%s · Online banking (demo)' },
  description: 'A demo bank that exposes WebMCP tools to AI agents.',
  // Favicon: src/app/icon.svg (a plain glyph, no logo). Linked in the head, so there's no /favicon.ico 404 either.
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return (
    <html lang="en" className={`${bricolage.variable} ${manrope.variable}`}>
      <body className="min-h-screen">
        <ToastProvider>
          <DemoNotice />
          <div className="flex min-h-screen">
            <Sidebar userName={user.display_name} />
            <div className="flex min-w-0 flex-1 flex-col">{children}</div>
          </div>
          <WebMCPRuntime />
        </ToastProvider>
      </body>
    </html>
  );
}
