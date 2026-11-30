import PlatformApp from './platform/PlatformApp';
import GuestApp from './guest/GuestApp';
import HotelWebsite from './site/HotelWebsite';
import { Workspace } from './App';
import { LanguageProvider } from './i18n';
import { ThemeProvider } from './theme';

export default function RootApp() {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <RoutedApp />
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
