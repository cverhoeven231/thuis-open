import { motion } from 'motion/react';

/**
 * The robot seen from above, as in Roborock's own app: a round body with the
 * lidar turret towards the front. Around it, how far the run is (while it
 * cleans) or the battery (otherwise).
 */
export function RobotGlyph({ progress, battery, tone }: { progress: number | null; battery: number | null; tone: 'active' | 'idle' | 'danger' | 'off' }) {
  const r = 44;
  const c = 2 * Math.PI * r;
  const ring = progress ?? battery;
  const low = progress === null && battery !== null && battery <= 20;
  return (
    <span className={`robot-glyph robot-glyph--${tone}${low ? ' is-low' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r={r} className="robot-glyph__track" />
        {ring !== null && (
          <motion.circle
            cx="50"
            cy="50"
            r={r}
            className="robot-glyph__ring"
            strokeDasharray={c}
            initial={false}
            animate={{ strokeDashoffset: c * (1 - Math.min(100, Math.max(0, ring)) / 100) }}
            transition={{ type: 'spring', duration: 0.8, bounce: 0 }}
            transform="rotate(-90 50 50)"
          />
        )}
        <g className="robot-glyph__body">
          <circle cx="50" cy="50" r="31" className="robot-glyph__shell" />
          <path d="M28.6 40.5a23 23 0 0 1 42.8 0" className="robot-glyph__bumper" />
          <circle cx="50" cy="40" r="8.5" className="robot-glyph__lidar" />
          <circle cx="50" cy="40" r="3.4" className="robot-glyph__lidar-top" />
          <rect x="44" y="58" width="12" height="3.2" rx="1.6" className="robot-glyph__led" />
        </g>
      </svg>
    </span>
  );
}
