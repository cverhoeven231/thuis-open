/**
 * The bar at the bottom: one sentence on what to do next, and the options of
 * the active tool (wall thickness, how to make a room, the calibration
 * distance). Messages from the tools ("this space isn't closed") show here too.
 */
import { PLAN_DEFAULTS } from '@thuis/shared';
import { useState } from 'react';
import { Button, Segmented } from '../../../components/ui';
import { Icon } from '../../../components/Icon';
import { currentLocale, useLang, useT, type TKey } from '../../../i18n';
import { useMediaQuery } from '../../../lib/environment';
import { formatCentimetres, parseLength, parseNumber } from '../model/format';
import { calibrateBackground } from '../model/image';
import { endChain, finishRoomOutline } from '../canvas/tools';
import { currentFloor, resetDraft, setBackground, setImageMode, setThickness, useDraft, useEditor, type ThicknessMode } from '../store';

function ThicknessChoice() {
  const t = useT();
  const locale = currentLocale(useLang());
  const thickness = useEditor((s) => s.thickness);
  const [text, setText] = useState(String(Math.round(thickness.custom * 100)));
  const commitCustom = () => {
    const cm = parseNumber(text);
    if (cm === null || cm < 2 || cm > 200) {
      setText(String(Math.round(thickness.custom * 100)));
      return;
    }
    setThickness('custom', cm / 100);
  };
  return (
    <div className="pl-hint__options">
      <Segmented<ThicknessMode>
        size="sm"
        animated={false}
        label={t('planner.thickness.label')}
        value={thickness.mode}
        onChange={(mode) => setThickness(mode)}
        options={[
          { value: 'exterior', label: `${t('planner.thickness.exterior')} · ${formatCentimetres(PLAN_DEFAULTS.exteriorWall, locale)}` },
          { value: 'interior', label: `${t('planner.thickness.interior')} · ${formatCentimetres(PLAN_DEFAULTS.interiorWall, locale)}` },
          { value: 'custom', label: t('planner.thickness.custom') },
        ]}
      />
      {thickness.mode === 'custom' && (
        <span className="pl-input pl-input--compact">
          <input
            className="pl-input__field tabular"
            inputMode="decimal"
            aria-label={t('planner.thickness.customLabel')}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={commitCustom}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitCustom();
                e.currentTarget.blur();
              }
            }}
          />
          <span className="pl-input__unit">cm</span>
        </span>
      )}
    </div>
  );
}

function CalibrationInput() {
  const t = useT();
  const [text, setText] = useState('');
  const points = useDraft((s) => s.calibration);
  const apply = () => {
    const metres = parseLength(text);
    const floor = currentFloor();
    const [p, q] = points;
    if (metres === null || !floor?.background || !p || !q) return;
    setBackground(calibrateBackground(floor.background, p, q, metres));
    setText('');
    resetDraft();
    setImageMode(null);
  };
  return (
    <div className="pl-hint__options">
      <span className="pl-input pl-input--compact pl-input--wide">
        <input
          className="pl-input__field tabular"
          inputMode="decimal"
          autoFocus
          aria-label={t('planner.image.distance')}
          placeholder="4,2"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') apply();
          }}
        />
        <span className="pl-input__unit">m</span>
      </span>
      <Button size="sm" variant="primary" onClick={apply} disabled={parseLength(text) === null}>
        {t('planner.image.apply')}
      </Button>
    </div>
  );
}

export function HintBar() {
  const t = useT();
  const tool = useEditor((s) => s.tool);
  const imageMode = useEditor((s) => s.imageMode);
  const roomMode = useEditor((s) => s.roomMode);
  const message = useEditor((s) => s.message);
  const pendingRoomId = useEditor((s) => s.pendingRoomId);
  const plan = useEditor((s) => s.history.present);
  const chainLength = useDraft((s) => s.chain.length);
  const typed = useDraft((s) => s.typed);
  const boxAnchored = useDraft((s) => !!s.box?.anchored);
  const calibration = useDraft((s) => s.calibration.length);
  const finePointer = useMediaQuery('(hover: hover) and (pointer: fine)');

  const pending = pendingRoomId ? plan.floors.flatMap((f) => f.rooms).find((r) => r.id === pendingRoomId) : undefined;

  let hint: string;
  let options: React.ReactNode = null;
  let action: React.ReactNode = null;
  if (imageMode === 'calibrate') {
    hint = t(calibration === 0 ? 'planner.hints.calibrateFirst' : calibration === 1 ? 'planner.hints.calibrateSecond' : 'planner.hints.calibrateDistance');
    if (calibration >= 2) options = <CalibrationInput />;
    action = (
      <Button size="sm" variant="ghost" onClick={() => setImageMode(null)}>
        {t('common.cancel')}
      </Button>
    );
  } else if (imageMode === 'move') {
    hint = t('planner.hints.moveImage');
    action = (
      <Button size="sm" variant="primary" onClick={() => setImageMode(null)}>
        {t('common.done')}
      </Button>
    );
  } else if (tool === 'wall') {
    hint = typed ? t('planner.hints.typed', { value: typed }) : chainLength ? t('planner.hints.wallNext') : t('planner.hints.wallStart');
    if (!chainLength && finePointer) hint = `${hint} ${t('planner.hints.wallFree')}`;
    options = <ThicknessChoice />;
    if (chainLength)
      action = (
        <Button size="sm" variant="secondary" onClick={endChain}>
          {t('planner.hints.stop')}
        </Button>
      );
  } else if (tool === 'box') {
    hint = t(boxAnchored ? 'planner.hints.boxSecond' : 'planner.hints.box');
    options = <ThicknessChoice />;
  } else if (tool === 'room') {
    hint = pending ? t('planner.hints.roomPending', { name: pending.name }) : t(roomMode === 'draw' ? 'planner.hints.roomDraw' : 'planner.hints.roomDetect');
    options = (
      <div className="pl-hint__options">
        <Segmented<'detect' | 'draw'>
          size="sm"
          animated={false}
          label={t('planner.roomModes.label')}
          value={roomMode}
          onChange={(mode) => {
            resetDraft();
            useEditor.setState({ roomMode: mode });
          }}
          options={[
            { value: 'detect', label: t('planner.roomModes.detect') },
            { value: 'draw', label: t('planner.roomModes.draw') },
          ]}
        />
      </div>
    );
    if (roomMode === 'draw' && chainLength >= 3)
      action = (
        <Button size="sm" variant="primary" onClick={finishRoomOutline}>
          {t('planner.hints.finish')}
        </Button>
      );
  } else {
    hint = t(`planner.hints.${tool}` as TKey);
  }
  if (message) hint = t(message.key, message.params);

  return (
    <div className={`pl-hint pl-capsule${message?.tone === 'warn' ? ' is-warn' : ''}`} role="status" aria-live="polite">
      <p className="pl-hint__text">
        {message?.tone === 'warn' && <Icon name="warning" size={17} />}
        <span>{hint}</span>
      </p>
      {(options || action) && (
        <div className="pl-hint__controls">
          {options}
          {action}
        </div>
      )}
    </div>
  );
}
