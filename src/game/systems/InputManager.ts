import Phaser from 'phaser';
import { GameConfig } from '../constants/GameConfig';

/**
 * Whether this device is driven by a finger rather than a keyboard.
 *
 * The user-agent string alone is not enough. Since iPadOS 13 Safari asks for
 * desktop sites by default and reports itself as `Macintosh`, so an iPad fell
 * through to the keyboard path — which an iPad does not have. The game booted,
 * showed no joystick, and could not be moved at all.
 *
 * Touch points and a coarse pointer answer the question the user agent was
 * being asked to stand in for. The user-agent test stays as a fallback for
 * anything that reports neither.
 */
export const isMobileDevice = (): boolean => {
    try {
        if (navigator.maxTouchPoints > 1) return true;
        if (window.matchMedia?.('(pointer: coarse)').matches) return true;
    } catch {
        // Ancient or locked-down browser; fall through to the user agent.
    }
    return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
};

/**
 * One place that answers "where does the player want to go, and do they want to
 * jump?" — whichever device is asking.
 *
 * Before this, the keyboard path lived in `Player.handleMovement` while the
 * touch path set velocities directly from a DOM pointer handler in the scene,
 * so the two controls could not share a single behaviour (the joystick could
 * not aim a jump, for one).
 */
export class InputManager {
    /** Movement intent this frame: a unit-ish vector, length 0 to 1. */
    readonly move = new Phaser.Math.Vector2(0, 0);

    private readonly scene: Phaser.Scene;
    private cursors?: Phaser.Types.Input.Keyboard.CursorKeys;
    private jumpKey?: Phaser.Input.Keyboard.Key;
    private dashKey?: Phaser.Input.Keyboard.Key;

    /** Timestamp of the most recent unconsumed jump press. */
    private jumpRequestedAt = -Infinity;
    private dashRequestedAt = -Infinity;
    private touchJumpHeld = false;

    private controlsContainer: HTMLDivElement | null = null;
    private readonly domCleanups: (() => void)[] = [];

    /** Whether this run offers a dash at all; the button is not built otherwise. */
    private readonly dashEnabled: boolean;

    constructor(scene: Phaser.Scene, options: { dashEnabled?: boolean } = {}) {
        this.scene = scene;
        this.dashEnabled = options.dashEnabled ?? true;

        if (scene.input.keyboard) {
            this.cursors = scene.input.keyboard.createCursorKeys();
            this.jumpKey = scene.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
            this.jumpKey.on('down', () => this.requestJump());

            this.dashKey = scene.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SHIFT);
            this.dashKey.on('down', () => this.requestDash());
        }

        if (isMobileDevice()) {
            scene.input.addPointer(1);
            this.buildTouchControls();
        }

        scene.events.once('shutdown', () => this.destroy());
    }

    /*
     * These two stay on the raw scene clock, unlike every other deadline in
     * the game, which reads GameScene.runNow so that a pause costs nothing.
     *
     * Here the pause should cost something. The buffer exists to carry a
     * press across a few frames, and `time.now` jumping forward on resume
     * expires it — which is the wanted behaviour. A jump pressed before the
     * menu opened should not fire when the menu closes.
     */

    /** Records a jump press. Held briefly so a press just before landing counts. */
    requestJump(): void {
        this.jumpRequestedAt = this.scene.time.now;
    }

    /**
     * True at most once per press, and only if the press is still fresh.
     *
     * The buffer is what stops a jump from being swallowed when the player
     * presses a few frames before the previous one finishes.
     */
    consumeJump(): boolean {
        if (this.scene.time.now - this.jumpRequestedAt > GameConfig.INPUT.JUMP_BUFFER_MS) return false;
        this.jumpRequestedAt = -Infinity;
        return true;
    }

    get isJumpHeld(): boolean {
        return this.touchJumpHeld || !!this.jumpKey?.isDown;
    }

    requestDash(): void {
        this.dashRequestedAt = this.scene.time.now;
    }

    /** Buffered like the jump, for the same reason. */
    consumeDash(): boolean {
        if (this.scene.time.now - this.dashRequestedAt > GameConfig.INPUT.JUMP_BUFFER_MS) return false;
        this.dashRequestedAt = -Infinity;
        return true;
    }

    /** Reads the keyboard; the joystick writes into `move` as it is dragged. */
    update(): void {
        if (!this.cursors) return;

        // A held joystick owns the vector; the keyboard only speaks when idle.
        if (this.touchStickActive) return;

        this.move.set(0, 0);
        if (this.cursors.left.isDown) this.move.x -= 1;
        if (this.cursors.right.isDown) this.move.x += 1;
        if (this.cursors.up.isDown) this.move.y -= 1;
        if (this.cursors.down.isDown) this.move.y += 1;

        if (this.move.lengthSq() > 1) this.move.normalize();
    }

    private touchStickActive = false;

    /**
     * Thumb controls, laid over the lower part of the screen.
     *
     * The stick used to be a 120px circle fixed in the corner: a thumb that
     * landed beside it did nothing, and a thumb that slid off it while steering
     * was hard to bring back. Now the whole lower-left half is the stick: it
     * appears under the thumb wherever that lands and follows from there, and
     * rests in the corner only as a hint. The lower-right half is the jump —
     * the button marks it, but a tap anywhere there counts — with DASH as its
     * own button. A jump answers with a short buzz where the phone can.
     */
    private buildTouchControls(): void {
        const gameContainer = document.getElementById('game-container');
        if (!gameContainer) return;

        const stick = GameConfig.INPUT.JOYSTICK;
        const inset = 'calc(20px + var(--mw-bottom, 0px))';

        const controlsContainer = document.createElement('div');
        Object.assign(controlsContainer.style, {
            position: 'absolute',
            bottom: '0',
            left: '0',
            right: '0',
            height: '58%',
            display: 'flex',
            pointerEvents: 'none',
            zIndex: '1000'
        });

        const zone = (): HTMLDivElement => {
            const el = document.createElement('div');
            Object.assign(el.style, {
                position: 'relative',
                flex: '1 1 50%',
                height: '100%',
                pointerEvents: 'auto',
                touchAction: 'none',
                userSelect: 'none',
                webkitUserSelect: 'none'
            });
            return el;
        };
        const stickZone = zone();
        const jumpZone = zone();

        const base = document.createElement('div');
        const rest = { left: `calc(20px + var(--mw-left, 0px) + ${stick.AREA_SIZE / 2}px)`, bottom: `calc(${inset} + ${stick.AREA_SIZE / 2}px)` };
        Object.assign(base.style, {
            width: `${stick.AREA_SIZE}px`,
            height: `${stick.AREA_SIZE}px`,
            borderRadius: '50%',
            background: 'rgba(0, 0, 0, 0.3)',
            border: '2px solid rgba(255, 255, 255, 0.18)',
            position: 'absolute',
            transform: 'translate(-50%, 50%)',
            opacity: '0.55',
            pointerEvents: 'none',
            transition: 'opacity 120ms',
            ...rest
        });

        const joystickHandle = document.createElement('div');
        Object.assign(joystickHandle.style, {
            width: `${stick.HANDLE_SIZE}px`,
            height: `${stick.HANDLE_SIZE}px`,
            borderRadius: '50%',
            background: 'rgba(255, 255, 255, 0.5)',
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            pointerEvents: 'none'
        });
        base.appendChild(joystickHandle);
        stickZone.appendChild(base);

        const jumpButton = document.createElement('div');
        Object.assign(jumpButton.style, {
            position: 'absolute',
            right: 'calc(20px + var(--mw-right, 0px))',
            bottom: inset,
            width: `${stick.JUMP_BUTTON_SIZE}px`,
            height: `${stick.JUMP_BUTTON_SIZE}px`,
            borderRadius: '50%',
            background: 'rgba(255, 0, 0, 0.5)',
            border: '2px solid rgba(255, 255, 255, 0.25)',
            color: 'white',
            fontSize: '18px',
            fontWeight: 'bold',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
            transition: 'transform 60ms'
        });
        jumpButton.textContent = 'JUMP';
        jumpZone.appendChild(jumpButton);

        // Exhibition runs have no dash, and a button that does nothing is worse
        // than no button — it takes the thumb position a real control could use.
        const dashButton = document.createElement('button');
        Object.assign(dashButton.style, {
            position: 'absolute',
            right: `calc(32px + var(--mw-right, 0px) + ${stick.JUMP_BUTTON_SIZE}px)`,
            bottom: inset,
            width: `${stick.JUMP_BUTTON_SIZE * 0.8}px`,
            height: `${stick.JUMP_BUTTON_SIZE * 0.8}px`,
            borderRadius: '50%',
            background: 'rgba(60, 140, 255, 0.5)',
            border: 'none',
            color: 'white',
            fontSize: '14px',
            fontWeight: 'bold',
            pointerEvents: 'auto',
            touchAction: 'none',
            cursor: 'pointer'
        });
        dashButton.textContent = 'DASH';
        if (this.dashEnabled) jumpZone.appendChild(dashButton);

        controlsContainer.appendChild(stickZone);
        controlsContainer.appendChild(jumpZone);
        gameContainer.appendChild(controlsContainer);

        // Where the thumb came down, in the zone's own coordinates.
        const origin = { x: 0, y: 0 };
        // The thumb on the stick. The other thumb's jump taps also reach
        // `document`, and used to centre the stick and stop the cat.
        let stickPointer = -1;
        let jumpPointer = -1;

        const settle = () => {
            Object.assign(base.style, { top: '', ...rest, transform: 'translate(-50%, 50%)', opacity: '0.55' });
            joystickHandle.style.transform = 'translate(-50%, -50%)';
        };

        const onStickDown = (e: PointerEvent) => {
            if (this.touchStickActive) return;
            this.touchStickActive = true;
            stickPointer = e.pointerId;
            const rect = stickZone.getBoundingClientRect();
            // Kept far enough in that the whole stick stays on screen.
            const r = stick.AREA_SIZE / 2;
            origin.x = Phaser.Math.Clamp(e.clientX - rect.left, r, rect.width - r);
            origin.y = Phaser.Math.Clamp(e.clientY - rect.top, r, rect.height - r);
            Object.assign(base.style, {
                left: `${origin.x}px`,
                top: `${origin.y}px`,
                bottom: '',
                transform: 'translate(-50%, -50%)',
                opacity: '1'
            });
            onPointerMove(e);
        };

        const onPointerMove = (e: PointerEvent) => {
            if (!this.touchStickActive || e.pointerId !== stickPointer) return;

            const rect = stickZone.getBoundingClientRect();
            const dx = e.clientX - rect.left - origin.x;
            const dy = e.clientY - rect.top - origin.y;
            const distance = Math.min(stick.MAX_RADIUS, Math.hypot(dx, dy));
            const angle = Math.atan2(dy, dx);

            joystickHandle.style.transform =
                `translate(calc(-50% + ${Math.cos(angle) * distance}px), calc(-50% + ${Math.sin(angle) * distance}px))`;

            // Below the dead zone the stick reads as centred, so resting a thumb
            // on it does not creep the cat forward.
            const strength = distance / stick.MAX_RADIUS;
            if (strength < stick.DEAD_ZONE) {
                this.move.set(0, 0);
                return;
            }

            const scaled = (strength - stick.DEAD_ZONE) / (1 - stick.DEAD_ZONE);
            this.move.set(Math.cos(angle) * scaled, Math.sin(angle) * scaled);
        };

        const onStickEnd = (e: PointerEvent) => {
            if (!this.touchStickActive || e.pointerId !== stickPointer) return;
            this.touchStickActive = false;
            settle();
            this.move.set(0, 0);
        };

        const onJumpDown = (e: PointerEvent) => {
            if (e.target === dashButton) return;
            jumpPointer = e.pointerId;
            this.touchJumpHeld = true;
            this.requestJump();
            // Toss buzzes through its own haptics when the jump lands (App), so
            // the setting that turns haptics off covers this too.
            jumpButton.style.transform = 'scale(0.9)';
        };
        const onJumpUp = (e: PointerEvent) => {
            if (e.pointerId !== jumpPointer) return;
            jumpPointer = -1;
            this.touchJumpHeld = false;
            jumpButton.style.transform = '';
        };

        const onDashDown = () => this.requestDash();
        dashButton.addEventListener('pointerdown', onDashDown);

        stickZone.addEventListener('pointerdown', onStickDown);
        document.addEventListener('pointermove', onPointerMove);
        document.addEventListener('pointerup', onStickEnd);
        document.addEventListener('pointercancel', onStickEnd);
        jumpZone.addEventListener('pointerdown', onJumpDown);
        document.addEventListener('pointerup', onJumpUp);
        document.addEventListener('pointercancel', onJumpUp);

        this.controlsContainer = controlsContainer;
        this.domCleanups.push(() => {
            stickZone.removeEventListener('pointerdown', onStickDown);
            document.removeEventListener('pointermove', onPointerMove);
            document.removeEventListener('pointerup', onStickEnd);
            document.removeEventListener('pointercancel', onStickEnd);
            jumpZone.removeEventListener('pointerdown', onJumpDown);
            document.removeEventListener('pointerup', onJumpUp);
            document.removeEventListener('pointercancel', onJumpUp);
            dashButton.removeEventListener('pointerdown', onDashDown);
        });
        this.settleStick = settle;
    }

    /** Puts the stick back in its corner; set once the touch controls exist. */
    private settleStick: () => void = () => undefined;

    /**
     * Shows or hides the on-screen controls.
     *
     * They are DOM elements stacked above the canvas, so anything the game
     * draws near the bottom of the screen ends up behind them — which on a
     * phone was the dialogue box, the ending's SKIP prompt and the credits.
     * Hidden whenever the player is not the one acting.
     */
    setControlsVisible(visible: boolean): void {
        if (!this.controlsContainer) return;
        if (this.controlsContainer.hidden === !visible) return;

        this.controlsContainer.hidden = !visible;
        // The `hidden` attribute alone does nothing here: it is `display: none`
        // at the lowest specificity, and this element carries `display: flex`
        // inline. The attribute is still set, for anything reading the DOM.
        this.controlsContainer.style.display = visible ? 'flex' : 'none';

        // A hidden joystick cannot report that the thumb left it.
        if (!visible) {
            this.settleStick();
            this.touchStickActive = false;
            this.touchJumpHeld = false;
            this.move.set(0, 0);
        }
    }

    destroy(): void {
        this.domCleanups.forEach((cleanup) => cleanup());
        this.domCleanups.length = 0;
        this.controlsContainer?.remove();
        this.controlsContainer = null;
    }
}
