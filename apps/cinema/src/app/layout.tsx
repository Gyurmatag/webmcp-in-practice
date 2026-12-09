import type { Metadata } from 'next';
import { Bricolage_Grotesque, Manrope } from 'next/font/google';
import { CinemaTools } from '@/components/CinemaTools';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DemoNotice } from '@/components/DemoNotice';
import { Header } from '@/components/Header';
import { RoleProvider } from '@/components/RoleContext';
import { ToastProvider } from '@/components/Toasts';
import { WebMCPRuntime } from '@/components/WebMCPRuntime';
import { currentUser } from '@/server/session';
import './globals.css';

const bricolage = Bricolage_Grotesque({ subsets: ['latin'], weight: ['600', '700'], variable: '--font-bricolage' });
const manrope = Manrope({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-manrope' });

export const metadata: Metadata = {
  title: { default: 'Cinema (demo)', template: '%s · Cinema (demo)' },
  description: 'A cinema seat-booking demo that exposes WebMCP tools to AI agents.',
  // Favicon: src/app/icon.svg (a plain glyph, no logo).
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return (
    <html lang="en" className={`${bricolage.variable} ${manrope.variable}`} data-role={user.role}>
      <body className="min-h-screen">
        <RoleProvider role={user.role}>
          <ToastProvider>
            <DemoNotice />
            <Header />
            <div className="min-w-0">{children}</div>
            <ConfirmDialog />
            <CinemaTools />
            <WebMCPRuntime />
          </ToastProvider>
        </RoleProvider>
      </body>
    </html>
  );
}
