import { useRef, useState } from 'react';
import { Button, Notice, Section } from '../../components/ui';
import { useT } from '../../i18n';
import { useApp } from '../../state/store';
import { applyTransfer, readTransfer, type Transfer } from './transfer';

type Result = { tone: 'info' | 'danger'; title: string; detail?: string };

/** Saves the floor plan and devices to a file, and loads them again after showing what will be replaced. */
export function TransferSection() {
  const t = useT();
  const plan = useApp((s) => s.plan);
  const mapping = useApp((s) => s.mapping);
  const input = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<Transfer | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const rooms = (p: Transfer['plan']) => (p?.floors ?? []).reduce((n, f) => n + (Array.isArray(f.rooms) ? f.rooms.length : 0), 0);

  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ plan, mapping }, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `thuis-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const choose = async (files: FileList | null) => {
    if (!files?.length) return;
    const found = readTransfer(await Promise.all([...files].map((f) => f.text())));
    setChosen(found);
    setResult(found ? null : { tone: 'danger', title: t('settings.transfer.notThuis') });
    if (input.current) input.current.value = '';
  };
  const apply = async () => {
    if (!chosen) return;
    setBusy(true);
    try {
      const { missing } = await applyTransfer(chosen);
      setResult({ tone: 'info', title: t('settings.transfer.done'), detail: missing ? t('settings.transfer.missing', { count: missing }) : undefined });
      setChosen(null);
    } catch (error) {
      setResult({ tone: 'danger', title: t('settings.transfer.failed'), detail: (error as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title={t('settings.transfer.title')} anchor="overzetten" description={t('settings.transfer.description')}>
      <div className="transfer__actions">
        <Button icon="download" onClick={download}>
          {t('settings.transfer.download')}
        </Button>
        <Button disabled={busy} onClick={() => input.current?.click()}>
          {t('settings.transfer.choose')}
        </Button>
        <input ref={input} type="file" accept=".json,application/json" multiple hidden onChange={(e) => void choose(e.target.files)} aria-label={t('settings.transfer.choose')} />
      </div>
      {chosen && (
        <Notice
          tone="warn"
          title={t('settings.transfer.confirm')}
          action={
            <div className="transfer__actions">
              <Button disabled={busy} onClick={() => setChosen(null)}>
                {t('common.cancel')}
              </Button>
              <Button variant="primary" disabled={busy} onClick={() => void apply()}>
                {t('settings.transfer.apply')}
              </Button>
            </div>
          }
        >
          {chosen.plan && <span className="transfer__line">{t('settings.transfer.plan', { from: rooms(plan), to: rooms(chosen.plan) })}</span>}
          {chosen.mapping && <span className="transfer__line">{t('settings.transfer.devices', { from: mapping.entities.length, to: chosen.mapping.entities.length })}</span>}
        </Notice>
      )}
      {result && (
        <Notice tone={result.tone} icon={result.tone === 'info' ? 'check' : undefined} title={result.title}>
          {result.detail}
        </Notice>
      )}
    </Section>
  );
}
