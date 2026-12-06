/**
 * The way into nightmare after the dare is taken, played over everything.
 *
 *   0.0 – 1.8s   a skyline's windows go out, street by street, with a flicker
 *   1.5 – 2.7s   purple and black wheel round and close in
 *   2.6s         `onPeak`: the nightmare run is started underneath
 *   3.3 – 4.1s   it all fades off the new run
 *
 * Imperative and on <body> rather than React: the results screen that asked
 * for it is unmounted half way through, by the very restart it triggers.
 */

import { getSettings } from '../settings';

const PURPLE = '#A06CD5';
const EASE_IN = 'cubic-bezier(.5,0,.9,.6)';

interface Window {
    x: number;
    y: number;
    off: number;
}

const skyline = (w: number, h: number): { blocks: number[][]; windows: Window[] } => {
    const blocks: number[][] = [];
    const windows: Window[] = [];
    let x = -10;
    while (x < w) {
        const bw = 34 + Math.random() * 46;
        const bh = h * (0.28 + Math.random() * 0.42);
        blocks.push([x, h - bh, bw, bh]);
        for (let wy = h - bh + 10; wy < h - 12; wy += 14) {
            for (let wx = x + 7; wx < x + bw - 10; wx += 11) {
                if (Math.random() < 0.72) {
                    // A sweep across the city, roughly a street at a time.
                    windows.push({ x: wx, y: wy, off: 0.3 + (x / w) * 1.0 + Math.random() * 0.4 });
                }
            }
        }
        x += bw + 2 + Math.random() * 6;
    }
    return { blocks, windows };
};

export const playNightmareEntry = (onPeak: () => void): void => {
    const quick =
        getSettings().reducedEffects || (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);

    const root = document.createElement('div');
    root.setAttribute('data-nightmare-entry', '');
    root.style.cssText = 'position:fixed;inset:0;z-index:100000;overflow:hidden;pointer-events:auto;';
    document.body.appendChild(root);

    if (quick) {
        root.style.background = '#000';
        root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, fill: 'forwards' });
        window.setTimeout(onPeak, 450);
        window.setTimeout(() => {
            root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, fill: 'forwards' }).onfinish = () =>
                root.remove();
        }, 1100);
        return;
    }

    // ---------------------------------------------------------------- lights
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth;
    const h = window.innerHeight;
    const canvas = document.createElement('canvas');
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;';
    root.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    const { blocks, windows } = skyline(w, h);

    const start = performance.now();
    const draw = () => {
        const t = (performance.now() - start) / 1000;
        if (!ctx || t > 2.9) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        const dusk = Math.min(1, t / 0.35);
        ctx.fillStyle = `rgba(4, 3, 8, ${0.55 * dusk + 0.45 * Math.min(1, Math.max(0, (t - 1.2) / 0.6))})`;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = `rgba(10, 9, 16, ${dusk})`;
        blocks.forEach(([bx, by, bw, bh]) => ctx.fillRect(bx, by, bw, bh));

        windows.forEach(({ x, y, off }) => {
            const left = off - t;
            if (left < 0) return;
            // One stutter just before it goes: a bulb, not a dimmer.
            if (left < 0.08 && left > 0.04) return;
            ctx.fillStyle = `rgba(255, 210, 110, ${dusk * 0.95})`;
            ctx.fillRect(x, y, 5, 7);
        });
        requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);

    // ---------------------------------------------------------------- swirl
    const layer = (css: string): HTMLDivElement => {
        const el = document.createElement('div');
        el.style.cssText =
            'position:absolute;left:50%;top:50%;width:220vmax;height:220vmax;margin:-110vmax 0 0 -110vmax;opacity:0;' + css;
        root.appendChild(el);
        return el;
    };
    const spokes = layer(
        `background:repeating-conic-gradient(from 0deg, #2A0F45 0deg 14deg, #000 14deg 28deg, ${PURPLE} 28deg 31deg, #000 31deg 42deg);`
    );
    const rings = layer(
        'background:repeating-radial-gradient(circle, rgba(160,108,213,.38) 0 10px, transparent 10px 46px);mix-blend-mode:screen;'
    );
    const vignette = layer('background:radial-gradient(circle, transparent 0 8%, rgba(0,0,0,.95) 30%);');

    const swirl = { delay: 1500, duration: 2400, fill: 'forwards' as const };
    spokes.animate(
        [
            { opacity: 0, transform: 'rotate(0deg) scale(.4)' },
            { opacity: 1, transform: 'rotate(260deg) scale(1)', offset: 0.35 },
            { opacity: 1, transform: 'rotate(720deg) scale(1.2)' }
        ],
        { ...swirl, easing: EASE_IN }
    );
    rings.animate(
        [
            { opacity: 0, transform: 'scale(2)' },
            { opacity: 1, transform: 'scale(1)', offset: 0.35 },
            { opacity: 1, transform: 'scale(.35)' }
        ],
        swirl
    );
    vignette.animate([{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 1 }], swirl);

    // Its eyes, last, in the middle of it all.
    const eyes = document.createElement('div');
    eyes.style.cssText =
        'position:absolute;left:50%;top:50%;width:120px;height:20px;margin:-10px 0 0 -60px;display:flex;justify-content:space-between;opacity:0;';
    for (let i = 0; i < 2; i++) {
        const eye = document.createElement('span');
        eye.style.cssText =
            'width:40px;height:20px;background:linear-gradient(90deg,#FFD36B 33%,#120A1C 33% 66%,#FFD36B 66%);box-shadow:0 0 18px 6px rgba(255,196,80,.7);';
        eyes.appendChild(eye);
    }
    root.appendChild(eyes);
    eyes.animate(
        [
            { opacity: 0, transform: 'scaleY(0)' },
            { opacity: 1, transform: 'scaleY(1)', offset: 0.3 },
            { opacity: 1, transform: 'scaleY(.1)', offset: 0.55 },
            { opacity: 1, transform: 'scaleY(1)', offset: 0.7 },
            { opacity: 0, transform: 'scaleY(1)' }
        ],
        { delay: 2200, duration: 1300, fill: 'forwards' }
    );

    window.setTimeout(onPeak, 2600);
    window.setTimeout(() => {
        root.style.pointerEvents = 'none';
        root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 800, fill: 'forwards' }).onfinish = () =>
            root.remove();
    }, 3300);
};
