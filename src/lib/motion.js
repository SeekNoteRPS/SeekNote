// One motion rhythm for the whole page (the same values as --ease-calm / --dur-* / --pop-scale
// in styles/tokens.css): a single calm curve, no springs or overshoot, and three lengths.
//   FAST  160 ms  colour, small fades, popovers, toasts leaving
//   BASE  240 ms  dialogs, sheets, sliders and tabs, toasts, swapped views
//   SLOW  360 ms  large movements (sidebar, drawer, page entrance, theme change)
export const EASE = 'cubic-bezier(.3, 0, .2, 1)';
export const FAST = 160;
export const BASE = 240;
export const SLOW = 360;

// Kinds of motion, chosen by how a thing arrives; each place uses one of these and nothing of
// its own. Closing plays the same kind backwards.
//   pop    centred dialogs and popovers grow out to full size while fading in, and shrink
//          back in on close (popovers from the corner next to their trigger: the same values
//          in CSS, controls.css)
//   sheet  phone bottom sheets rise from the bottom edge and sink back
//   drop   notices come down a few pixels from the top
//   slide  views that take turns in one place (tabs, add files ↔ paste text, model details):
//          the old view moves out to one side as the new one comes in from the other, side
//          by side in a clipped box, so their text never overlaps (Swap.jsx; the results /
//          library panes in results.css). A later tab comes in from the right.
//   fade   only what covers the whole window (the reader): opacity
// Every kind starts at 1% opacity, not 0: the browser skips painting fully transparent
// content, so the first paint of something new (its text drawn for the first time, often
// 80–140 ms) would land in its first visible frame and the motion would jump ahead. At 1% it
// is painted while still unseen (see Dialog.jsx).
export const POP_SCALE = 0.96;
export const KEYFRAMES = {
    pop: [{ opacity: 0.01, transform: `scale(${POP_SCALE})` }, { opacity: 1, transform: 'none' }],
    // Opaque after the first quarter: a sheet is solid while it rises.
    sheet: [{ opacity: 0.01, transform: 'translate3d(0, 100%, 0)' }, { opacity: 1, offset: 0.25 }, { opacity: 1, transform: 'none' }],
    drop: [{ opacity: 0.01, transform: 'translate3d(0, -8px, 0)' }, { opacity: 1, transform: 'none' }],
    fade: [{ opacity: 0.01 }, { opacity: 1 }],
};

// Slide keyframes from one place to another, in widths (x) or heights (y) of the view:
// 1 = one view to the right / below, -1 = to the left / above, 0 = in place.
export function slideFrames(axis, from, to) {
    const at = (n) => (axis === 'y' ? `translate3d(0, ${n * 100}%, 0)` : `translate3d(${n * 100}%, 0, 0)`);
    return [{ transform: at(from) }, { transform: at(to) }];
}
// How long a slide takes: wide views travel further, so they take the slow length.
export const slideDuration = (distance) => (distance > 480 ? SLOW : BASE);
// How long a box takes to open or close (Expandable.jsx): a short change the base length, a
// long passage the slow one, so it doesn't cover a thousand pixels in a few frames.
export const expandDuration = (distance) => (distance < 300 ? BASE : SLOW);

// The same curve for animations driven frame by frame (scrolling): progress 0–1 → eased 0–1.
const X1 = 0.3, Y1 = 0, X2 = 0.2, Y2 = 1;
const bezier = (t, a, b) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
export function easeAt(x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0, hi = 1, t = x;
    for (let i = 0; i < 24; i++) { t = (lo + hi) / 2; if (bezier(t, X1, X2) < x) lo = t; else hi = t; }
    return bezier(t, Y1, Y2);
}
