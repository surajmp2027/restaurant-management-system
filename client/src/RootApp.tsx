import { lazy, Suspense } from 'react';
import { LanguageProvider } from './i18n';
import { ThemeProvider } from './theme';

const PlatformApp = lazy(() => import('./platform/PlatformApp'));
const GuestApp = lazy(() => import('./guest/GuestApp'));
const HotelWebsite = lazy(() => import('./site/HotelWebsite'));
const Workspace = lazy(() => import('./App').then((m) => ({ default: m.Workspace })));

export default function RootApp() {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <Suspense fallback={<div className="grid min-h-screen place-items-center text-xs font-semibold">Loading…</div>}>
          <RoutedApp />
        </Suspense>
      </LanguageProvider>
    </ThemeProvider>
  );
}

function RoutedApp() {
  const path = window.location.pathname;
  if (path.startsWith('/platform')) return <PlatformApp />;
  if (path.startsWith('/t/') || path.startsWith('/table/')) return <GuestApp />;
  if (path.startsWith('/site/')) return <HotelWebsite />;
  return <Workspace />;
}
