/**
 * The way into nightmare after the dare is taken, played over everything.
 *
 *   0.0s         the lights go out: black, at once
 *   0.2s         the black cat's eyes open in it
 *   0.3 – 0.8s   a purple and black spiral winds up behind them, faster and faster
 *   1.9s         `onPeak`: the nightmare run is started underneath
 *   2.5 – 3.3s   it all fades off the new run
 *
 * Imperative and on <body> rather than React: the results screen that asked
 * for it is unmounted half way through, by the very restart it triggers.
 */

import { getSettings } from '../settings';

const PURPLE = '#A06CD5';
const DEEP = '#3B1663';
const ARMS = 4;
const TURNS = 3.2;

const PEAK_MS = 1900;
const FADE_AT_MS = 2500;
const FADE_MS = 800;

/** Spiral arms, Archimedean, each a band whose width grows with its radius. */
const drawSpiral = (ctx: CanvasRenderingContext2D, w: number, h: number, turn: number, alpha: number): void => {
    const cx = w / 2;
    const cy = h / 2;
    const reach = Math.hypot(w, h) * 0.6;
    const span = TURNS * Math.PI * 2;
    const b = reach / span;
    const band = (Math.PI / ARMS) * 0.95;

    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = alpha;

    for (let arm = 0; arm < ARMS; arm++) {
        const offset = (arm * Math.PI * 2) / ARMS + turn;
        ctx.beginPath();
        for (let th = 0; th <= span; th += 0.06) {
            const a = th + offset;
            ctx.lineTo(cx + Math.cos(a) * b * th, cy + Math.sin(a) * b * th);
        }
        for (let th = span; th >= 0; th -= 0.06) {
            const a = th + offset + band;
            ctx.lineTo(cx + Math.cos(a) * b * th, cy + Math.sin(a) * b * th);
        }
        ctx.closePath();
        ctx.fillStyle = arm % 2 ? DEEP : PURPLE;
        ctx.fill();
    }

    // Light at the heart of it, dark at the edges.
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, reach * 0.9);
    glow.addColorStop(0, 'rgba(0, 0, 0, 0.85)');
    glow.addColorStop(0.08, 'rgba(0, 0, 0, 0.15)');
    glow.addColorStop(0.45, 'rgba(0, 0, 0, 0.2)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0.95)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
};

const eyesOf = (): HTMLDivElement => {
    const eyes = document.createElement('div');
    eyes.style.cssText =
        'position:absolute;left:50%;top:50%;width:132px;height:22px;margin:-11px 0 0 -66px;display:flex;justify-content:space-between;';
    for (let i = 0; i < 2; i++) {
        const eye = document.createElement('span');
        eye.style.cssText =
            'width:44px;height:22px;background:linear-gradient(90deg,#FFD36B 33%,#120A1C 33% 66%,#FFD36B 66%);box-shadow:0 0 22px 8px rgba(255,196,80,.65);';
        eyes.appendChild(eye);
    }
    return eyes;
};

export const playNightmareEntry = (onPeak: () => void): void => {
    const quick =
        getSettings().reducedEffects || (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);

    // Lights out. No fade: the switch is thrown.
    const root = document.createElement('div');
    root.setAttribute('data-nightmare-entry', '');
    root.style.cssText = 'position:fixed;inset:0;z-index:100000;overflow:hidden;background:#000;pointer-events:auto;';
    document.body.appendChild(root);

    const leave = (at: number) =>
        window.setTimeout(() => {
            root.style.pointerEvents = 'none';
            root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, fill: 'forwards' }).onfinish = () =>
                root.remove();
        }, at);

    if (quick) {
        window.setTimeout(onPeak, 300);
        leave(900);
        return;
    }

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth;
    const h = window.innerHeight;
    const canvas = document.createElement('canvas');
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;';
    root.appendChild(canvas);
    const ctx = canvas.getContext('2d');

    const start = performance.now();
    const frame = () => {
        if (!ctx || !root.isConnected) return;
        const t = (performance.now() - start) / 1000;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        // Winding up: slow at first, then dragging everything in.
        const turn = -(1.6 * t + 1.4 * t * t);
        const alpha = Math.min(1, Math.max(0, (t - 0.3) / 0.5));
        drawSpiral(ctx, w, h, turn, alpha);
        requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);

    // The cat, watching from the middle of it: open, blink, stare.
    const eyes = eyesOf();
    root.appendChild(eyes);
    eyes.animate(
        [
            { opacity: 0, transform: 'scaleY(0)' },
            { opacity: 1, transform: 'scaleY(1)', offset: 0.18 },
            { opacity: 1, transform: 'scaleY(1)', offset: 0.42 },
            { opacity: 1, transform: 'scaleY(.08)', offset: 0.48 },
            { opacity: 1, transform: 'scaleY(1)', offset: 0.56 },
            { opacity: 1, transform: 'scaleY(1)' }
        ],
        { delay: 200, duration: 2000, fill: 'forwards' }
    );

    window.setTimeout(onPeak, PEAK_MS);
    leave(FADE_AT_MS);
};
