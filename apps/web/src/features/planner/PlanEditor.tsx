/**
 * The floor plan editor (fullscreen): draw walls, doors, windows and rooms per
 * floor, then save to the server (PUT /api/plan). Opened from Settings →
 * Floor plan. Loaded on demand (React.lazy).
 *
 * It edits a draft copy of the plan with undo history (store.ts); nothing
 * reaches the server or the rest of the app until Save. The canvas fills the
 * screen and the controls float over it as glass, like the rest of Thuis.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { IconButton } from '../../components/ui';
import { t as translate, useT } from '../../i18n';
import { useMediaQuery } from '../../lib/environment';
import { useRemote } from '../../state/hooks';
import { useApp } from '../../state/store';
import { PlanCanvas, fitToFloor } from './canvas/PlanCanvas';
import { applyTypedLength, endChain, escape, finishRoomOutline } from './canvas/tools';
import { setSpaceHeld } from './canvas/useCanvasGestures';
import { zoomAt } from './model/view';
import {
  deleteSelection,
  dismissSaveProblem,
  flipSelectedDoor,
  isDirty,
  isPristine,
  openEditor,
  redoEdit,
  saveDraft,
  setTool,
  undoEdit,
  useDraft,
  useEditor,
  useView,
} from './store';
import { NorthArrow } from './ui/Compass';
import { ConfirmHost, askConfirm, confirmOpen } from './ui/ConfirmDialog';
import { HintBar } from './ui/HintBar';
import { Inspector } from './ui/Inspector';
import { TOOLS, Toolbar } from './ui/Toolbar';
import { TopBar } from './ui/TopBar';
import { Welcome } from './ui/Welcome';
import type { HomePlan } from '@thuis/shared';

function zoomBy(factor: number) {
  const { view, size, insets } = useView.getState();
  const centre: [number, number] = [(insets.left + size.width - insets.right) / 2, (insets.top + size.height - insets.bottom) / 2];
  useView.setState({ view: zoomAt(view, size, centre, factor) });
}

function ZoomControls() {
  const t = useT();
  const bearing = useEditor((s) => s.history.present.northBearing);
  return (
    <div className="pl-zoom">
      <NorthArrow bearing={bearing} />
      <div className="pl-zoom__buttons pl-capsule">
        <IconButton icon="minus" label={t('planner.tools.withKey', { name: t('planner.zoom.out'), key: '−' })} onClick={() => zoomBy(1 / 1.4)} />
        <IconButton icon="recenter" label={t('planner.tools.withKey', { name: t('planner.zoom.fit'), key: '0' })} onClick={fitToFloor} />
        <IconButton icon="plus" label={t('planner.tools.withKey', { name: t('planner.zoom.in'), key: '+' })} onClick={() => zoomBy(1.4)} />
      </div>
    </div>
  );
}

function SaveProblem() {
  const t = useT();
  const problem = useEditor((s) => s.saveProblem);
  if (!problem) return null;
  return (
    <div className="pl-problem" role="alert">
      <Icon name="warning" size={20} />
      <div className="pl-problem__body">
        <strong>{t(problem.key)}</strong>
        {problem.details.length > 0 && (
          <ul>
            {problem.details.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        )}
      </div>
      <IconButton icon="close" size="sm" label={t('common.close')} onClick={dismissSaveProblem} />
    </div>
  );
}

/** The inspector on narrow screens: a sheet that opens when something is selected. */
function Sheet() {
  const t = useT();
  const selection = useEditor((s) => s.selection);
  const [open, setOpen] = useState(false);
  // Opens with a selection and closes with "Done"; the grabber opens the floor's details by hand.
  useEffect(() => {
    setOpen(!!selection);
  }, [selection]);
  return (
    <section className={`pl-sheet${open ? ' is-open' : ''}`} aria-label={t('planner.inspector.label')}>
      <button type="button" className="pl-sheet__grabber" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={open ? t('planner.inspector.hide') : t('planner.inspector.show')}>
        <span />
      </button>
      {open && (
        <div className="pl-sheet__scroll">
          <Inspector />
        </div>
      )}
    </section>
  );
}

const TOOL_KEYS = new Map(TOOLS.map((x) => [x.key.toLowerCase(), x.tool]));

function useEditorKeys(requestClose: () => void) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (confirmOpen() || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      const typing = !!target?.closest('input, textarea, select, [contenteditable="true"]');
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === 's') {
        e.preventDefault();
        if (isDirty()) void saveDraft();
        return;
      }
      if (typing) return;
      if (mod && (key === 'z' || key === 'y')) {
        e.preventDefault();
        if (key === 'y' || e.shiftKey) redoEdit();
        else undoEdit();
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        setSpaceHeld(true);
        document.querySelector('.planner__canvas')?.classList.add('is-panning');
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!escape()) requestClose();
        return;
      }
      const { tool, roomMode } = useEditor.getState();
      const draft = useDraft.getState();
      if (tool === 'wall' && draft.chain.length) {
        if (/^[0-9.,]$/.test(e.key) && !mod) {
          e.preventDefault();
          useDraft.setState({ typed: draft.typed + e.key });
          return;
        }
        if (e.key === 'Backspace' && draft.typed) {
          e.preventDefault();
          useDraft.setState({ typed: draft.typed.slice(0, -1) });
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          if (!applyTypedLength()) endChain();
          return;
        }
      }
      if (e.key === 'Enter' && tool === 'room' && roomMode === 'draw') {
        e.preventDefault();
        finishRoomOutline();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelection();
        return;
      }
      if (mod || e.altKey) return;
      if (key === 'f') flipSelectedDoor();
      else if (key === '+' || key === '=') zoomBy(1.4);
      else if (key === '-' || key === '_') zoomBy(1 / 1.4);
      else if (key === '0') fitToFloor();
      else {
        const next = TOOL_KEYS.get(key);
        if (next) setTool(next);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ') {
        setSpaceHeld(false);
        document.querySelector('.planner__canvas')?.classList.remove('is-panning');
      }
    };
    const onBlur = () => setSpaceHeld(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [requestClose]);
}

export default function PlanEditor({ onClose }: { onClose: () => void }) {
  const t = useT();
  const appPlan = useApp((s) => s.plan);
  const remote = useRemote();
  const wide = useMediaQuery('(min-width: 760px)');
  const welcome = useEditor((s) => s.welcome);
  const opened = useRef<HomePlan | null>(null);
  if (opened.current === null) {
    opened.current = appPlan;
    openEditor(appPlan);
  }

  // The plan may arrive (or change elsewhere) after opening: take it while nothing was edited.
  useEffect(() => {
    if (opened.current !== appPlan && isPristine()) {
      opened.current = appPlan;
      openEditor(appPlan);
    }
  }, [appPlan]);

  useLayoutEffect(() => {
    useView.setState({ insets: wide ? { top: 84, right: 372, bottom: 84, left: 96 } : { top: 124, right: 0, bottom: 200, left: 0 } });
  }, [wide]);

  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [requestClose] = useState(() => () => {
    if (!isDirty()) {
      closeRef.current();
      return;
    }
    askConfirm({
      title: translate('planner.discard.title'),
      body: translate('planner.discard.body'),
      cancel: translate('planner.discard.keep'),
      actions: [
        { label: translate('planner.discard.discard'), variant: 'danger', onClick: () => closeRef.current() },
        { label: translate('planner.discard.saveAndClose'), variant: 'primary', onClick: () => void saveDraft().then((ok) => ok && closeRef.current()) },
      ],
    });
  });
  useEditorKeys(requestClose);

  return (
    <div className={`planner planner--${wide ? 'wide' : 'narrow'}`} role="dialog" aria-modal="true" aria-label={t('planner.title')}>
      <PlanCanvas />
      <TopBar onClose={requestClose} compact={!wide} />
      <div className="pl-tools-dock">
        <Toolbar orientation={wide ? 'vertical' : 'horizontal'} />
      </div>
      {!welcome && (
        <div className="pl-bottom">
          <HintBar />
        </div>
      )}
      <ZoomControls />
      {wide ? (
        <aside className="pl-inspector" aria-label={t('planner.inspector.label')}>
          <Inspector />
        </aside>
      ) : (
        <Sheet />
      )}
      {remote && (
        <div className="pl-remote">
          <Icon name="globe" size={18} />
          {t('planner.save.remote')}
        </div>
      )}
      <SaveProblem />
      {welcome && (
        <div className="pl-welcome-layer">
          <Welcome />
        </div>
      )}
      <ConfirmHost />
    </div>
  );
}
