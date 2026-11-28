// Named defaults for client onboarding. Each is a single constant on purpose.

/** Default website delivery window, in weeks from the onboarding start date. Copied into
 * each NEW onboarding (and editable there), so changing it moves the generated dates of
 * onboardings created afterwards; existing onboardings keep their stored window.
 * Tyrone: sites typically go live in no more than 2 months. */
export const DEFAULT_DELIVERY_WEEKS = 8;

/** Days between recurring client meetings (the "meeting timeline" cadence). Template
 * meeting items express their due date as a multiple of this; it is not stored per
 * onboarding, so changing it moves every cadence item on that onboarding's next save. */
export const MEETING_CADENCE_DAYS = 7;
