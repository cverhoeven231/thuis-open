/**
 * The tracing image of a floor: upload, then set the scale from two points,
 * move, fade and turn it, or remove it. The image is only for drawing; the
 * app itself never shows it.
 */
import { PLAN_LIMITS, type PlanBackground, type PlanFloor } from '@thuis/shared';
import { useRef, useState } from 'react';
import { Button } from '../../../components/ui';
import { useT, type TKey } from '../../../i18n';
import { measureImage, planImageUrl, uploadPlanImage } from '../api';
import { initialBackground, rotateBackground } from '../model/image';
import { floorFrame } from '../canvas/PlanCanvas';
import { toPlan } from '../model/view';
import { finishGesture, preview, setBackground, setImageMode, useEditor, useView } from '../store';
import * as edit from '../model/edit';
import { Group, SliderField } from './fields';

const TYPES = ['image/png', 'image/jpeg', 'image/webp'];

/** Uploads an image file and puts it under the current floor, ready to calibrate. */
export async function addTracingImage(file: File, floor: PlanFloor): Promise<TKey | null> {
  if (!TYPES.includes(file.type)) return 'planner.image.wrongType';
  if (file.size > PLAN_LIMITS.imageBytes) return 'planner.image.tooBig';
  try {
    const [size, imageId] = await Promise.all([measureImage(file), uploadPlanImage(file)]);
    const { view, size: canvas, insets } = useView.getState();
    // The middle of the free canvas area.
    const centre = toPlan(view, canvas, [(insets.left + canvas.width - insets.right) / 2, (insets.top + canvas.height - insets.bottom) / 2]);
    setBackground(initialBackground(imageId, size.width, size.height, floorFrame(floor), centre));
    setImageMode('calibrate');
    return null;
  } catch {
    return 'planner.image.failed';
  }
}

export function ImagePicker({ floor, children, onError }: { floor: PlanFloor; children: (open: () => void, busy: boolean) => React.ReactNode; onError: (key: TKey | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={TYPES.join(',')}
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setBusy(true);
          onError(await addTracingImage(file, floor));
          setBusy(false);
        }}
      />
      {children(() => input.current?.click(), busy)}
    </>
  );
}

/** A slider that previews live and records one undo step when let go. */
function useLiveBackground(floor: PlanFloor) {
  const base = useRef<ReturnType<typeof useEditor.getState>['history']['present'] | null>(null);
  return {
    change(next: PlanBackground) {
      const present = useEditor.getState().history.present;
      if (!base.current) base.current = present;
      preview(edit.patchFloor(present, floor.id, { background: next }));
    },
    commit() {
      if (base.current) finishGesture(base.current);
      base.current = null;
    },
  };
}

export function TracingImageSection({ floor }: { floor: PlanFloor }) {
  const t = useT();
  const [error, setError] = useState<TKey | null>(null);
  const bg = floor.background;
  const live = useLiveBackground(floor);
  const imageMode = useEditor((s) => s.imageMode);
  return (
    <Group title={t('planner.image.title')}>
      {!bg ? (
        <div className="pl-image-empty">
          <p className="pl-panel__note">{t('planner.image.help')}</p>
          <ImagePicker floor={floor} onError={setError}>
            {(open, busy) => (
              <Button size="sm" variant="secondary" icon="image" onClick={open} pending={busy} disabled={busy}>
                {busy ? t('planner.image.uploading') : t('planner.image.add')}
              </Button>
            )}
          </ImagePicker>
        </div>
      ) : (
        <>
          <div className="pl-image-card">
            <img src={planImageUrl(bg.imageId)} alt="" className="pl-image-card__thumb" />
            <div className="pl-image-card__actions">
              <Button size="sm" variant={imageMode === 'calibrate' ? 'primary' : 'secondary'} icon="ruler" onClick={() => setImageMode(imageMode === 'calibrate' ? null : 'calibrate')} title={t('planner.image.calibrateHelp')}>
                {t('planner.image.calibrate')}
              </Button>
              <Button size="sm" variant={imageMode === 'move' ? 'primary' : 'secondary'} icon="move" onClick={() => setImageMode(imageMode === 'move' ? null : 'move')}>
                {t('planner.image.move')}
              </Button>
            </div>
          </div>
          <SliderField label={t('planner.image.opacity')} value={bg.opacity} min={0.1} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => live.change({ ...bg, opacity: v })} onCommit={live.commit} />
          <SliderField label={t('planner.image.rotation')} value={bg.rotation} min={-180} max={180} step={0.5} format={(v) => `${Math.round(v * 10) / 10}°`} onChange={(v) => live.change(rotateBackground(bg, v))} onCommit={live.commit} />
          <div className="pl-group__footer">
            <ImagePicker floor={floor} onError={setError}>
              {(open, busy) => (
                <Button size="sm" variant="ghost" icon="image" onClick={open} pending={busy} disabled={busy}>
                  {t('planner.image.replace')}
                </Button>
              )}
            </ImagePicker>
            <Button size="sm" variant="ghost" icon="trash" className="pl-danger-btn" onClick={() => setBackground(undefined)}>
              {t('planner.image.remove')}
            </Button>
          </div>
        </>
      )}
      {error && <p className="pl-error">{t(error)}</p>}
    </Group>
  );
}
