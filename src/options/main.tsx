import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/options.css';
import { useDocumentTheme, useStore } from '../ui/hooks';
import { BRAND, STRINGS } from '../shared/brand';
import { GaugeIcon } from '../ui/Icons';
import { SettingsView } from '../ui/SettingsView';

function Options() {
  const state = useStore();
  const [toast, setToast] = useState<string | null>(null);
  useDocumentTheme(state?.settings.theme);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3_000);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <main className="mx-auto max-w-xl space-y-3 px-4 py-10">
      <header className="mb-6 flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-white">
          <GaugeIcon size={20} strokeWidth={1.7} />
        </span>
        <div>
          <h1 className="text-xl font-semibold text-ink">{STRINGS.settingsTitle}</h1>
          <p className="text-xs text-ink-3">Changes apply instantly to every open claude.ai tab. {BRAND.disclaimer}.</p>
        </div>
      </header>
      {state ? <SettingsView state={state} onToast={setToast} /> : null}
      {toast && (
        <div role="status" className="pointer-events-none fixed inset-x-0 bottom-6 flex justify-center">
          <div className="animate-cu-in rounded-lg bg-ink px-3 py-1.5 text-xs text-surface shadow-pill">{toast}</div>
        </div>
      )}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Options />
  </StrictMode>,
);
