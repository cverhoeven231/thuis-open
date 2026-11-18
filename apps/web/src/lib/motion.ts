/**
 * Motion vocabulary, following Emil Kowalski's animation rules
 * (.claude/skills/emil-design-eng, animate, apple-design):
 * critically damped springs (no bounce) for UI, strong ease-out for
 * enter/exit, ease-in-out for on-screen movement, the iOS drawer curve for
 * sheets, exits faster than entrances, and only transform/opacity animated.
 */
import type { Transition } from 'motion/react';

export const EASE_OUT = [0.23, 1, 0.32, 1] as const;
export const EASE_IN_OUT = [0.77, 0, 0.175, 1] as const;
export const EASE_DRAWER = [0.32, 0.72, 0, 1] as const;

/** Default UI spring: settles without overshoot. */
export const SPRING: Transition = { type: 'spring', duration: 0.35, bounce: 0 };
/** Selection indicators and small things that follow a tap. */
export const SPRING_SNAPPY: Transition = { type: 'spring', duration: 0.28, bounce: 0 };
/** Sheets and large surfaces. */
export const SPRING_SHEET: Transition = { type: 'spring', duration: 0.42, bounce: 0 };
/** After a flick, a sheet may overshoot a little: the gesture carried momentum. */
export const SPRING_FLICK: Transition = { type: 'spring', duration: 0.42, bounce: 0.15 };

export const ENTER: Transition = { duration: 0.24, ease: EASE_OUT };
export const EXIT: Transition = { duration: 0.16, ease: EASE_OUT };
/** A pushed screen leaving along the path it came in on. */
export const EXIT_DRAWER: Transition = { duration: 0.24, ease: EASE_DRAWER };
/** Large glass surfaces dematerialising. */
export const EXIT_SURFACE: Transition = { duration: 0.2, ease: EASE_OUT };
