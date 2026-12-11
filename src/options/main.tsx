import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/options.css';
import { useDocumentTheme, useStore } from '../ui/hooks';
import { BRAND } from '../shared/brand';
import { SETTINGS_GROUPS, SettingsView } from '../ui/SettingsView';
import { Toast, useToast } from '../ui/Toast';
import { XcIcon } from '../ui/XcIcon';

function Options() {
  const state = useStore('all');
  const [toast, setToast, hideToast] = useToast();
  const [section, setSection] = useState(() => window.location.hash.slice(1) || SETTINGS_GROUPS[0].id);
  useDocumentTheme(state?.settings.theme);

  useEffect(() => {
    const sync = () => setSection(window.location.hash.slice(1) || SETTINGS_GROUPS[0].id);
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  const version = chrome.runtime.getManifest?.().version;
  return (
    <main className="xc-options-page">
      <aside className="xc-options-sidebar">
        <div className="xc-options-brand">
          <span><XcIcon name="pulse" /></span>
          <h1>{BRAND.name}<span className="sr-only"> settings</span></h1>
        </div>
        <nav aria-label="Settings">
          {SETTINGS_GROUPS.map(group => (
            <a key={group.id} href={`#${group.id}`} aria-current={section === group.id ? 'location' : undefined}>{group.label}</a>
          ))}
        </nav>
        <p>{BRAND.disclaimer}.{version && ` Version ${version}`}</p>
      </aside>
      {state && <SettingsView state={state} onToast={setToast} />}
      <Toast toast={toast} onHide={hideToast} placement="options" />
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Options />
  </StrictMode>,
);
