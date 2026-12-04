import { lazy, Suspense } from 'react';
import { CookieBanner, PageLoader } from './components/SiteUtilities';
import { LanguageProvider } from './i18n';
import { ThemeProvider } from './theme';

const PlatformApp = lazy(() => import('./platform/PlatformApp'));
const GuestApp = lazy(() => import('./guest/GuestApp'));
const HotelWebsite = lazy(() => import('./site/HotelWebsite'));
const TokenDisplay = lazy(() => import('./site/TokenDisplay'));
const LandingPage = lazy(() => import('./landing/LandingPage'));
const Workspace = lazy(() => import('./App').then((m) => ({ default: m.Workspace })));

export default function RootApp() {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <Suspense fallback={<PageLoader label="Loading workspace…" />}>
          <RoutedApp />
        </Suspense>
        <CookieBanner />
      </LanguageProvider>
    </ThemeProvider>
  );
}

function RoutedApp() {
  const path = window.location.pathname;
  if (path.startsWith('/platform')) return <PlatformApp />;
  if (path.startsWith('/t/') || path.startsWith('/table/')) return <GuestApp />;
  if (path.startsWith('/site/')) return <HotelWebsite />;
  if (path.startsWith('/display/')) return <TokenDisplay />;
  if (path.startsWith('/login') || path.startsWith('/workspace')) return <Workspace />;
  return <LandingPage />;
}
