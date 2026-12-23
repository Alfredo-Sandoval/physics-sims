// Picks the ray-tracing resolution while the view moves, as a fraction of full
// size, from the time each frame takes.
const MIN_SCALE = 0.35;
const SLOW_MS = 26;
const FAST_MS = 18;
// One long frame counts as at most this much, so a hitch changes nothing.
const HITCH_MS = 60;
const ADJUST_MS = 450;

export function createResolutionScaler() {
    let scale = 0.75;
    let average = 0;
    let changedAt = 0;
    // Frame time the display holds at any resolution, such as 33 ms when a
    // low-power mode caps it at 30 frames per second. Zero when unknown.
    let displayMs = 0;
    let descent = null;

    return function nextScale(frameMs, timestamp) {
        if (frameMs <= 0) return scale;
        const sample = Math.min(frameMs, HITCH_MS);
        average = average === 0 ? sample : average * 0.85 + sample * 0.15;
        if (timestamp - changedAt < ADJUST_MS) return scale;

        if (average < 0.75 * displayMs) displayMs = 0;
        let target = scale;
        if (average > Math.max(SLOW_MS, 1.3 * displayMs)) {
            descent ??= { scale, average };
            if (scale > MIN_SCALE) {
                target = Math.max(MIN_SCALE, scale * Math.min(0.85, Math.max(0.5, SLOW_MS / average)));
            } else if (average < 50 && average > 0.85 * descent.average && descent.scale >= 2 * MIN_SCALE) {
                // Tracing at least four times fewer pixels saved no time, so
                // the display sets the pace. Go back to the sharper picture.
                displayMs = average;
                target = descent.scale;
                descent = null;
            }
        } else {
            descent = null;
            if (average < Math.max(FAST_MS, 1.1 * displayMs)) target = Math.min(1, scale * 1.1);
        }
        target = Math.round(target * 20) / 20;
        if (target !== scale) {
            scale = target;
            changedAt = timestamp;
            average = 0;
        }
        return scale;
    };
}
