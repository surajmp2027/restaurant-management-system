import PlatformApp from './platform/PlatformApp';
import GuestApp from './guest/GuestApp';
import { Workspace } from './App';
import { LanguageProvider } from './i18n';

export default function RootApp() {
  return <LanguageProvider><RoutedApp /></LanguageProvider>;
}

function RoutedApp() {
  const path = window.location.pathname;
  if (path.startsWith('/platform')) return <PlatformApp />;
  if (path.startsWith('/t/') || path.startsWith('/table/')) return <GuestApp />;
  return <Workspace />;
}