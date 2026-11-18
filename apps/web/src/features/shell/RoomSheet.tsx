import type { RoomId } from '@thuis/shared';
import { motion, useDragControls } from 'motion/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { useReducedMotionPref } from '../../lib/environment';
import { ENTER, EXIT, SPRING_SHEET } from '../../lib/motion';
import { RoomPanel } from '../room/RoomPanel';
import { StaleBanner } from './ConnectionPill';

/** Phone: room controls in a sheet that can be dragged down to close. */
export function RoomSheet({ room, onClose }: { room: RoomId; onClose: () => void }) {
  const t = useT();
  return (
    <DetailSheet label={t('common.room')} onClose={onClose}>
      <RoomPanel room={room} onClose={onClose} />
    </DetailSheet>
  );
}

/** Phone: details (a room, the weather) in a sheet over the page that can be dragged down to close. */
export function DetailSheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const controls = useDragControls();
  const reduced = useReducedMotionPref();
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    sheetRef.current?.focus();
  }, []);

  return (
    <>
      <motion.div
        className="sheet-scrim"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: ENTER }}
        exit={{ opacity: 0, transition: EXIT }}
        onClick={onClose}
        aria-hidden="true"
      />
      <motion.div
        ref={sheetRef}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        initial={reduced ? { opacity: 0 } : { y: '100%' }}
        animate={reduced ? { opacity: 1 } : { y: 0 }}
        exit={reduced ? { opacity: 0 } : { y: '100%' }}
        transition={reduced ? ENTER : SPRING_SHEET}
        drag={reduced ? false : 'y'}
        dragListener={false}
        dragControls={controls}
        dragConstraints={{ top: 0, bottom: 0 }}
        // Rubber-band upwards instead of a hard stop; follow the finger downwards.
        dragElastic={{ top: 0.06, bottom: 1 }}
        onDragEnd={(_, info) => {
          // A quick flick is enough; otherwise a quarter of the sheet.
          const height = sheetRef.current?.offsetHeight ?? 600;
          if (info.velocity.y > 400 || info.offset.y > height * 0.25) onClose();
        }}
      >
        <div className="sheet__grabber" onPointerDown={(e) => controls.start(e)} aria-hidden="true">
          <span />
        </div>
        <div className="sheet__scroll">
          <StaleBanner />
          {children}
        </div>
      </motion.div>
    </>
  );
}
