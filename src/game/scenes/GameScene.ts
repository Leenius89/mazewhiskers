import Phaser from 'phaser';
import { createMaze } from '../mazeUtils';
import { Player } from '../objects/Player';
import { Enemy } from '../objects/Enemy';
import { createMilkItems } from '../playerUtils';
import { createGoal } from '../goalUtils';
import { setupHealthSystem } from '../healthUtils';
import { SoundManager } from '../soundUtils';
import { ApartmentSystem } from '../apartmentUtils';
import { GameConfig } from '../constants/GameConfig';
import { GameEventBus } from '../core/GameEvents';
import { GameStateMachine } from '../core/GameState';
import { DebugOverlay } from '../core/DebugOverlay';
import { isDebugEnabled } from '../core/debug';
import { OcclusionSystem } from '../systems/OcclusionSystem';
import { Dread } from '../systems/Dread';
import { Vignette } from '../systems/Vignette';
import { WorldFog } from '../systems/WorldFog';
import { Flashlight } from '../systems/Flashlight';
import { StackEnding } from '../systems/StackEnding';
import { InputManager, isMobileDevice } from '../systems/InputManager';
import { CameraDirector } from '../systems/CameraDirector';
import { HudOverlay } from '../systems/HudOverlay';
import { Atmosphere } from '../systems/Atmosphere';
import { BarkSystem } from '../systems/BarkSystem';
import { SweatDrops } from '../systems/SweatDrops';
import { CullingSystem } from '../systems/CullingSystem';
import { SpriteStack, isStackEnabled } from '../systems/SpriteStack';
import { StackGround } from '../systems/StackGround';
import { PixelFx } from '../systems/PixelFx';
import { PlayerStatusBar } from '../systems/PlayerStatusBar';
import { bodyCell, cellOf, hasLineOfSight, openNeighbours, worldOf } from '../core/grid';
import { sortDepth } from '../core/depth';
import { RENDER_SCALE } from '../core/renderScale';
import { baseZoom } from '../core/uiScale';
import { ThreatFeedback } from '../systems/ThreatFeedback';
import { NarrativeOverlay } from '../systems/NarrativeOverlay';
import { IceField } from '../systems/IceField';
import { clearCitySize } from '../core/grid';
import { playEnemyEntrance, runNightmareOpening, runTutorial } from '../systems/TutorialSequence';
import { hasSeenTutorial, markTutorialSeen, tutorialForced } from '../../platform/tutorial';
import { takeStartBonus } from '../../platform/startBonus';
import { currentDifficulty } from '../core/difficulty';
import { districtPressure, resolveMode } from '../core/modes';
import type { ModeSettings } from '../core/modes';

/** Which system ended the run. Logged on every game over. */
export type GameOverReason =
    | 'health'
    | 'enemy'
    | 'apartment:player'
    | 'apartment:goal'
    | 'trapped'
    /** Home is still standing, but the towers have cut every route to it. */
    | 'sealed'
    /** Nobody was playing. Distinct from `trapped`, which means walled in. */
    | 'idle';

export class GameScene extends Phaser.Scene {
    /**
     * Authoritative health. React mirrors this through `healthChanged`; it no
     * longer owns the value or decides when the run ends.
     */
    public health: number = GameConfig.HEALTH.MAX;

    /** Exhibition or arcade. Resolved once per run from the URL. */
    public mode: ModeSettings = resolveMode();
    /** 1-based district within a run. Arcade plays several; exhibition one. */
    public district = 1;
    /** Difficulty multiplier for this district. Below 1 means tighter. */
    public pressure = 1;

    /**
     * A scripted beat is on screen: the tutorial, or the enemy's entrance.
     *
     * The world holds its breath while this is true — nothing drains, nothing
     * advances, nothing hunts. A player being talked to is not playing, and
     * charging them for the time would be a cheap way to lose.
     */
    public narrativeActive = false;

    /** Spotlight + dialogue. Owns the tutorial and the enemy's entrance. */
    public narrative: NarrativeOverlay | null = null;

    /** Pickup groups, kept so the tutorial can point at a real one. */
    public fishes: Phaser.Physics.Arcade.Group | undefined;
    public milks: Phaser.Physics.Arcade.Group | undefined;

    /** Replaces the old `gameOverStarted` boolean. */
    public readonly state = new GameStateMachine();
    public bus!: GameEventBus;

    /** Most recently spawned enemy — the HUD and camera focus on this one. */
    public enemy: Enemy | null = null;
    /** Every live enemy. Arcade districts add more. */
    public readonly enemies: Enemy[] = [];
    public worldWidth = 0;
    public worldHeight = 0;
    public soundManager: SoundManager | null = null;
    public apartmentSystem: ApartmentSystem | null = null;
    /** Speech bubbles. Public so the apartment system can react in character. */
    public barks: BarkSystem | null = null;
    /** A beat that is explaining the health bar keeps it on screen. */
    public narrativeShowsStatus = false;
    private sweat: SweatDrops | null = null;
    public tileSize: number = GameConfig.TILE_SIZE;
    public spacing: number = GameConfig.SPACING;
    public maze: number[][] | undefined;
    public player: Player | null = null;
    /** Unified keyboard + touch intent. See InputManager. */
    public controls!: InputManager;
    public cameraDirector: CameraDirector | null = null;
    public walls: Phaser.Physics.Arcade.StaticGroup | undefined;
    public goal: Phaser.Physics.Arcade.Sprite | undefined;
    /**
     * How long this district has been played, added up a frame at a time.
     *
     * Three things have to be true of the run's clock and only this gets all
     * three. It was `Date.now()` once, which meant a run left in a background
     * tab paid nothing and still banked the minutes. Reading the scene clock
     * fixed that but not pausing: `time.now` is an absolute reading that
     * jumps forward when a paused scene resumes, so thirty seconds spent in
     * the menu arrived on the record as thirty seconds of play.
     *
     * A sum of frame deltas cannot do either. Frames that do not happen are
     * not counted, and the ones that do are only counted while the player is
     * actually playing — not during the opening, the tutorial, or a beat that
     * has taken the controls away.
     */
    private playedMs = 0;

    /** False until the tutorial is done with; the run has not started yet. */
    private clockRunning = false;

    /** Time spent in the pause menu, summed over the run. */
    private pausedTotalMs = 0;

    /** Loop time when the current pause began. Meaningless while playing. */
    private pausedAtMs = 0;

    /**
     * The scene clock with the pauses taken out of it.
     *
     * Everything with a deadline stores it as `now + duration` and compares
     * against `now` later — rent day, the cat's invulnerability after a hit,
     * the recovery from a shove, the enemy's stagger and telegraph, the bark
     * timings, the idle warning. Phaser's `time.now` is written once per
     * update from the game loop's clock, and a paused scene gets no updates,
     * so it freezes at the moment of the pause and then jumps the whole
     * length of the pause forward on the first frame back.
     *
     * Every one of those deadlines therefore came due at once on resume. Open
     * the menu for a minute and rent was charged the instant you closed it;
     * pause after taking a hit and the invulnerability that was meant to get
     * you clear was already gone.
     *
     * Subtracting the time spent paused makes the reading continuous across a
     * pause instead. Deadlines set before one are still the same distance away
     * after it, which is what the player is owed: nothing progressed.
     */
    get runNow(): number {
        return this.time.now - this.pausedTotalMs;
    }

    /** How long this district has been played, in milliseconds. */
    get elapsedMs(): number {
        return this.playedMs;
    }

    /** This run's total across every district played so far. */
    get totalElapsedMs(): number {
        return (this.registry.get('carriedMs') || 0) + this.elapsedMs;
    }

    /**
     * Every sprite that can hide the player, keyed by grid cell.
     *
     * Lets the occlusion check look at a handful of neighbouring cells instead
     * of testing the player against hundreds of buildings every frame.
     */
    public readonly occluders = new Map<string, Phaser.GameObjects.Sprite>();

    /**
     * Every cell this run has actually seen, as `gx,gy`.
     *
     * Only filled on a setting with fog, and only read by the minimap. It is
     * what the cat knows rather than what is true: a tower can go up inside
     * a remembered street and the map will go on showing the street until
     * the cat comes back and finds out.
     */
    public readonly visited = new Set<string>();

    /**
     * What the cat can see from where it is standing, this moment.
     *
     * The difference between this and `visited` is the difference between
     * looking and remembering, and the map draws them differently: what is
     * in sight is the city, what is only remembered is a grey record of a
     * street that may not be there any more.
     */
    public readonly visible = new Set<string>();

    /** Where the last reveal was run from, so it runs once per cell. */
    private revealedFrom = '';

    /** And which way it was looking, so a turn recasts the cone. */
    private revealedFacing = Number.NaN;

    private debugOverlay: DebugOverlay | null = null;
    private occlusion: OcclusionSystem | null = null;
    private vignette: Vignette | null = null;
    private dread: Dread | null = null;
    private worldFog: WorldFog | null = null;
    private iceField: IceField | null = null;

    /**
     * Frozen cells, as `x,y` keys. Empty unless the city asked for ice.
     *
     * Filled by `createMaze` before anything stands on the grid, so the
     * renderer, the cat and the thing chasing it read the same set from the
     * first frame.
     */
    public ice = new Set<string>();
    /** Public so world-space overlays can keep clear of it. */
    public hud: HudOverlay | null = null;
    private atmosphere: Atmosphere | null = null;
    private culling: CullingSystem | null = null;
    private stacks: SpriteStack | null = null;
    private flashlight: Flashlight | null = null;
    private stackGround: StackGround | null = null;
    private statusBar: PlayerStatusBar | null = null;
    private threat: ThreatFeedback | null = null;
    /** Pixel effects, with `?stack`. Public: the cats and the towers call it. */
    public fx: PixelFx | null = null;
    /** With `?stack`: the end of the run, staged in the stacked city. */
    public ending: StackEnding | null = null;

    /**
     * The timer that charges rent. Also what the HUD counts down.
     *
     * There were two rent clocks before this: the timer that actually took
     * the money, and a `nextRentAt` stamp kept beside it for the bar. They
     * were seeded at different moments and only one of them was reset when
     * rent was skipped for landing during a story beat, so they drifted
     * apart within the first minute and the bar then sat empty and amber for
     * the rest of the run, promising a charge that was half a minute off.
     *
     * A `TimerEvent` already tracks its own remaining time and already stops
     * with the scene, so the second clock was never needed.
     */
    public rentTimer: Phaser.Time.TimerEvent | null = null;

    /** Why the run ended, carried through to the results screen. */
    private endReason: GameOverReason = 'health';

    /** Where the player was when the trapped check last sampled. */
    private trapAnchor = { x: 0, y: 0 };
    private trapCheckAt = 0;
    private stillSince = 0;
    private enclosedSince = 0;

    constructor() {
        super('GameScene');
    }

    /** Districts re-enter this scene, carrying how far into the run we are. */
    init(data?: { district?: number }) {
        this.mode = resolveMode();
        this.district = data?.district ?? 1;
        this.pressure = districtPressure(this.mode, this.district);

        // A restarted scene reuses this instance, so the state machine has to
        // be told the run is starting over — its field initializer will not
        // run a second time.
        this.state.reset();
        this.narrativeActive = false;
    }

    preload() {
        // Images in public/sources, by the key the game knows them as.
        Object.entries({
            cat1: 'cat1', cat2: 'cat2', milk: 'milk', fish1: 'fish1', fish2: 'fish2',
            building1: 'building1', building2: 'building2', building3: 'building3',
            enemy1: 'enemy1', enemy2: 'enemy2', goal: 'building4', goalBackground: 'goalbackground',
            apt1: 'apt1', apt2: 'apt2', apt3: 'apt3', dust1: 'dust1', dust2: 'dust2'
        }).forEach(([key, file]) => this.load.image(key, `sources/${file}.png`));

        this.soundManager = new SoundManager(this);
        this.soundManager.preloadSounds();
    }

    create() {
        this.bus = new GameEventBus(this.game.events);


        // Phaser does not call a `shutdown` method on a Scene subclass, so wire
        // teardown to the lifecycle event explicitly.
        this.events.once('shutdown', this.handleShutdown, this);

        // A hidden tab stops the loop but not the clock runNow reads, so every
        // deadline (invulnerability, telegraph, stagger) lapsed while away.
        // Counted like a pause, unless the pause menu is already counting it.
        const away = (ms: number) => {
            if (!this.state.is('paused')) this.pausedTotalMs += ms;
        };
        this.game.events.on(Phaser.Core.Events.RESUME, away);
        this.events.once('shutdown', () => this.game.events.off(Phaser.Core.Events.RESUME, away));

        this.controls = new InputManager(this, { dashEnabled: this.mode.dashEnabled });

        // Prevent duplicate BGM by stopping all previous sounds
        this.sound.stopAll();
        this.soundManager?.playMainBGM();

        this.playedMs = 0;
        this.clockRunning = false;
        this.pausedTotalMs = 0;
        this.pausedAtMs = 0;
        this.health = GameConfig.HEALTH.MAX;
        this.occluders.clear();
        this.visited.clear();
        this.visible.clear();
        this.revealedFrom = '';
        this.revealedFacing = Number.NaN;
        this.rentTimer = null;

        const player = new Player(this, 100, 100);
        this.player = player;

        // Toss build only: a carton of milk earned between runs. Zero unless
        // the player chose to watch an ad for it, so an ordinary run sets out
        // exactly as it does on the web.
        if (this.district === 1) {
            player.jumpCount = Math.min(
                GameConfig.PLAYER.JUMP.MAX_STOCK,
                player.jumpCount + takeStartBonus()
            );
        }

        const { walls, fishes, worldWidth, worldHeight, centerX, centerY, maze, rng } = createMaze(this, player);
        this.walls = walls;
        this.maze = maze;
        this.worldWidth = worldWidth;
        this.worldHeight = worldHeight;

        player.setPosition(
            GameConfig.PLAYER.START_TILE.X * this.tileSize * this.spacing,
            GameConfig.PLAYER.START_TILE.Y * this.tileSize * this.spacing
        );

        this.registry.set('jumpsUsed', this.registry.get('carriedJumps') || 0);
        this.bus.emit('jumpsUsedChanged', this.registry.get('jumpsUsed'));
        this.bus.emit('healthChanged', { health: this.health, max: GameConfig.HEALTH.MAX, delta: 0 });

        this.fishes = fishes;
        this.milks = createMilkItems(this, player, rng);

        // District 1 starts a fresh run; later districts continue the totals.
        if (this.district === 1) {
            this.registry.set('carriedMilk', 0);
            this.registry.set('carriedFish', 0);
            this.registry.set('carriedMs', 0);
            this.registry.set('carriedJumps', 0);
        }
        this.registry.set('milkCount', this.registry.get('carriedMilk') || 0);
        this.registry.set('fishCount', this.registry.get('carriedFish') || 0);

        // Scene-local collect events are counted here, then forwarded to React.
        this.events.on('collectMilk', () => {
            const count = (this.registry.get('milkCount') || 0) + 1;
            this.registry.set('milkCount', count);
            this.bus.emit('milkCollected', count);
        });

        this.events.on('collectFish', () => {
            const count = (this.registry.get('fishCount') || 0) + 1;
            this.registry.set('fishCount', count);
            this.bus.emit('fishCollected', count);
        });

        const centerPosX = centerX * this.tileSize * this.spacing;
        const centerPosY = centerY * this.tileSize * this.spacing;
        this.goal = createGoal(this, player, centerPosX, centerPosY);

        this.bus.on('pauseGame', this.handlePauseRequest, this);
        this.bus.on('resumeGame', this.handleResumeRequest, this);

        this.barks = new BarkSystem(this);
        this.sweat = new SweatDrops(this);
        this.fx = isStackEnabled() ? new PixelFx(this) : null;
        this.apartmentSystem = new ApartmentSystem(this, player, this.goal);

        // Towers are solid from Phase 1 on: the city actually closes in.
        this.physics.add.collider(player, this.apartmentSystem.group);

        this.cameras.main.startFollow(player, true);
        this.cameras.main.setBounds(0, 0, worldWidth, worldHeight);

        /*
         * Bounds are recalculated whenever the canvas changes size.
         *
         * Phaser works out how far the camera may scroll when the bounds are
         * set, against the camera's size at that moment. Grow the canvas
         * afterwards — a phone filling its screen, a desktop window dragged
         * wider — and the clamp is still the old one, so the view slides past
         * the edge of the world and shows several hundred pixels of nothing
         * above the top-left corner, which is exactly where every run starts.
         */
        // Multiplied by the render scale so the framing is unchanged and the
        // extra canvas resolution goes into detail rather than into showing more
        // of the map. See core/renderScale.
        // Read again on every resize: an opened fold or a turned tablet is a
        // different screen and gets its own zoom. See core/uiScale.
        // Never further out than the city fills the window: a small city (the
        // town, the spiral) on a wide screen otherwise stopped partway across
        // it, with bare canvas beyond its last street.
        const fitZoom = () =>
            Math.max(
                baseZoom(this.cameras.main) * RENDER_SCALE,
                this.cameras.main.width / worldWidth,
                this.cameras.main.height / worldHeight
            );

        const refit = () => {
            this.cameras.main.setBounds(0, 0, worldWidth, worldHeight);
            this.cameraDirector?.setBaseZoom(fitZoom());
        };
        this.scale.on('resize', refit);
        this.events.once('shutdown', () => this.scale.off('resize', refit));

        this.cameras.main.setZoom(fitZoom());
        if (isMobileDevice()) {
            this.cameras.main.setLerp(GameConfig.CAMERA.MOBILE.LERP, GameConfig.CAMERA.MOBILE.LERP);
        }

        // The opening fly-over owns the camera until `introComplete`.
        this.cameraDirector = new CameraDirector(this, fitZoom());

        setupHealthSystem(this, player, fishes);

        this.events.once('introComplete', () => this.beginPlay());

        this.occlusion = new OcclusionSystem(this);
        this.vignette = new Vignette(
            this,
            GameConfig.ATMOSPHERE.VIGNETTE.FROM,
            // With `?stack` nightmare's torch is what limits sight, not the frame.
            currentDifficulty().visionTightness * (isStackEnabled() && this.fogOfWar ? 0.3 : 1)
        );
        this.atmosphere = new Atmosphere(this, this.vignette);

        // Built after the vignette so it stacks over it, and only on a setting
        // that asks for it — there is nothing to switch off mid-run, because
        // the difficulty cannot be changed mid-run either.
        if (currentDifficulty().dread) this.dread = new Dread(this);

        // The city itself is hidden on a setting with fog. Built before the
        // first reveal runs, so the opening frame is fog rather than a map.
        if (this.ice.size > 0) this.iceField = new IceField(this);
        if (this.fogOfWar) this.worldFog = new WorldFog(this);
        this.hud = new HudOverlay(this);

        this.statusBar = new PlayerStatusBar(this);
        this.threat = new ThreatFeedback(this);
        this.narrative = new NarrativeOverlay(this);

        // One place to acknowledge a line, whichever device is used.
        this.input.on('pointerdown', () => this.narrative?.acknowledge());
        this.input.keyboard?.on('keydown-ENTER', () => this.narrative?.acknowledge());
        this.input.keyboard?.on('keydown-SPACE', () => this.narrative?.acknowledge());
        this.input.keyboard?.on('keydown-ESC', () => this.narrative?.requestSkip());

        this.culling = new CullingSystem(this);
        this.culling.watch(walls);
        this.culling.watch(this.apartmentSystem.group);
        if (isStackEnabled()) {
            const children = (group?: Phaser.GameObjects.Group | null) =>
                (group?.getChildren() ?? []) as Phaser.GameObjects.Sprite[];
            this.stacks = new SpriteStack(this, {
                blocks: () => [
                    ...children(this.walls),
                    ...children(this.apartmentSystem?.group),
                    ...(this.goal ? [this.goal] : [])
                ],
                tokens: () => [
                    ...(this.player ? [this.player] : []),
                    ...this.enemies,
                    ...children(this.fishes),
                    ...children(this.milks)
                ],
                maze: () => this.maze,
                towerAt: (gx, gy) => {
                    const standing = this.occluders.get(`${gx},${gy}`);
                    return standing?.active && String(standing.texture.key).startsWith('apt') ? standing : null;
                },
                pendingAt: (gx, gy) => !!this.apartmentSystem?.isPendingCell(gx, gy)
            });
            // Nightmare's dark, lit by a torch that knows the buildings are tall.
            if (this.worldFog) {
                const stacks = this.stacks;
                this.flashlight = new Flashlight(
                    this,
                    (gx, gy) => stacks.riseAt(gx, gy),
                    (source) => stacks.figureOf(source)
                );
                this.worldFog.lightWith(this.flashlight.hole);
            }
            // The road and its shade. Under the torch there is no sun: see StackGround.
            this.stackGround = new StackGround(this, this.stacks, {
                maze: () => this.maze,
                pickups: () => [...children(this.fishes), ...children(this.milks)],
                sun: !this.flashlight
            });
            this.ending = new StackEnding(this, {
                stacks: this.stacks,
                ground: this.stackGround,
                flashlight: this.flashlight,
                fog: this.worldFog,
                quiet: () => {
                    this.statusBar?.setVisible(false);
                    this.hud?.destroy();
                    this.hud = null;
                    this.occlusion?.hide();
                    // Once each, for their end-of-run branch: the red wash and the bubbles go.
                    this.threat?.update(this.runNow);
                    this.barks?.update(this.runNow);
                },
                wake: () => {
                    this.worldFog?.destroy();
                    this.worldFog = null;
                    this.flashlight?.destroy();
                    this.flashlight = null;
                    this.dread?.end();
                    this.dread = null;
                    // The frame as it is on a setting without a torch.
                    this.vignette?.setTightness(0);
                },
                cull: () => this.culling?.update(this.runNow)
            });
        }

        if (isDebugEnabled()) {
            this.debugOverlay = new DebugOverlay(this);
            // Console handle for inspecting live bodies and depths. Debug-only.
            (window as unknown as { __MW__?: unknown }).__MW__ = { scene: this, config: GameConfig };
        }

        this.state.transitionTo('intro');
    }

    /**
     * Hands control over once the opening fly-over lands.
     *
     * The tutorial only runs on the first district — an arcade player already
     * knows what a fish is by the second one.
     */
    private async beginPlay(): Promise<void> {
        this.state.transitionTo('playing');
        this.cameraDirector?.setEnabled(true);

        // Heavy audio is only needed from here on, so it downloads now rather
        // than holding up the opening.
        this.soundManager?.loadDeferredSounds();

        if (this.district === 1 && this.tutorialEnabled) {
            if (currentDifficulty().dread) {
                // Nightmare is taunted at rather than taught. See runNightmareOpening.
                // Two and a half seconds, and part of the mood, so it stays.
                await runNightmareOpening(this);
            } else if (!hasSeenTutorial() || tutorialForced()) {
                // Once per player, in full; after that the run just starts.
                // See platform/tutorial.
                await runTutorial(this);
                if (!this.state.hasEnded()) markTutorialSeen();
            }
            if (this.state.hasEnded()) return;
        }

        // The clock starts here, not at scene creation: the fly-over and the
        // tutorial are the game talking, not the player running. Counting them
        // made "fastest home" a race to click through seven lines of dialogue.
        this.clockRunning = true;

        const count = this.mode.enemies + this.mode.enemiesPerDistrict * (this.district - 1);
        for (let i = 0; i < count; i++) {
            this.time.delayedCall(GameConfig.ENEMY.SPAWN.DELAY_AFTER_INTRO + i * 4000, () =>
                this.spawnEnemy()
            );
        }
    }

    /** Counted for the score. Called by the player each time a jump is spent. */
    registerJumpUsed(): void {
        const used = (this.registry.get('jumpsUsed') || 0) + 1;
        this.registry.set('jumpsUsed', used);
        this.bus.emit('jumpsUsedChanged', used);
    }

    // ---------------------------------------------------------------- health

    /**
     * Single entry point for every health change. The scene decides when the
     * run ends — previously React did, on a 50ms timer, which raced.
     *
     * `cause` is what the results screen will say happened. It matters because
     * every loss used to be reported as rent: the enemy took health like any
     * other cost, so a player caught by the machine was told the landlord got
     * them. The ending for being caught was written and never once shown.
     */
    applyHealth(delta: number, cause: GameOverReason = 'health'): void {
        if (this.state.hasEnded()) return;

        const max = GameConfig.HEALTH.MAX;
        const next = Phaser.Math.Clamp(this.health + delta, 0, max);
        if (next === this.health) return;

        this.health = next;
        this.bus.emit('healthChanged', { health: next, max, delta });

        if (next <= 0) {
            this.beginGameOver(cause);
        }
    }

    /**
     * Contact with the machine.
     *
     * A heavy hit rather than a death: the run survives a mistake, which is
     * what makes the telegraph worth reading. How many it survives is the
     * mode's business — exhibition takes a third of full health, arcade half —
     * so the ending it leads to no longer promises a particular number.
     */
    private handleEnemyContact(enemy: Enemy): void {
        if (this.state.hasEnded() || !this.player) return;
        if (!this.player.takeHit(enemy.x, enemy.groundY)) return;

        const hit = GameConfig.HIT;

        this.soundManager?.playDyingSound();
        this.cameraDirector?.shakeFrom(this.player.x, this.player.groundY, hit.SHAKE, hit.SHAKE_MS);
        this.player.flashHit();
        this.fx?.hit(this.player, enemy);
        this.barks?.hurt();

        // Hit-stop. A beat of frozen world is what turns a number going down
        // into a hit — everything else here only decorates it.
        this.physics.world.pause();
        this.time.delayedCall(hit.STOP_MS, () => this.physics.world.resume());

        this.applyHealth(this.mode.contactDamage, 'enemy');
    }

    /**
     * Whether the guided opening runs.
     *
     * On by default for exhibition, where most players have never seen the
     * game; off for arcade, where it would be in the way. `?tutorial=0` or
     * `?tutorial=1` overrides either.
     */
    private get tutorialEnabled(): boolean {
        try {
            const override = new URLSearchParams(window.location.search).get('tutorial');
            if (override !== null) return override !== '0' && override !== 'false';
        } catch {
            // No location available; fall through to the mode default.
        }
        return !this.mode.allowTutorialSkip;
    }

    /** True when finishing this district ends the whole run. */
    get isFinalDistrict(): boolean {
        return this.district >= this.mode.districts;
    }

    /**
     * Moves on to the next district instead of ending the run.
     *
     * Counts carry in the registry, which survives a scene restart, so an
     * arcade run totals across all of its districts.
     */
    advanceDistrict(): void {
        this.registry.set('carriedMilk', this.registry.get('milkCount') || 0);
        this.registry.set('carriedFish', this.registry.get('fishCount') || 0);
        this.registry.set('carriedJumps', this.registry.get('jumpsUsed') || 0);
        this.registry.set('carriedMs', this.totalElapsedMs);

        this.scene.restart({ district: this.district + 1 });
    }

    /**
     * Ends the run when there is nothing left to play.
     *
     * Three cases, and they are told apart because the results screen names
     * the one that happened. Walled in with no open neighbour; home still
     * standing but with every route to it built over; or simply nobody at the
     * controls. All three are checked only while the player actually has
     * control — a scripted beat is not a stalemate.
     */
    private checkTrapped(now: number): void {
        const player = this.player;
        // Mid-jump the body rides the arc above the ground, and the milk is
        // already spent: judged then, a jump out of a cut-off pocket read as
        // sealed and ended the run in the air.
        if (!player || player.isJumping || this.narrativeActive || !this.state.is('playing')) {
            this.stillSince = 0;
            this.enclosedSince = 0;
            this.trapCheckAt = now + 1000;
            this.trapAnchor = { x: player?.x ?? 0, y: player?.groundY ?? 0 };
            return;
        }

        const cfg = GameConfig.TRAPPED;
        // The body's cell: the ground point rounds into a wall the cat leans on.
        const here = bodyCell(player);
        // A cat with milk and somewhere to land can still jump out.
        const boxedIn = openNeighbours(this.maze, here).length === 0 && !player.canJumpOut;

        if (boxedIn) {
            if (this.enclosedSince === 0) this.enclosedSince = now;
            if (now - this.enclosedSince >= cfg.ENCLOSED_MS) this.beginGameOver('trapped');
            return;
        }

        this.enclosedSince = 0;

        // Sampled on an interval rather than per frame; a single slow frame
        // should not read as the player having stopped.
        if (now < this.trapCheckAt) return;
        this.trapCheckAt = now + 1000;

        // Home may be standing and still be gone.
        //
        // Being walled into one cell is rare; having the whole quarter cut off
        // from the middle of the city is not. The run used to carry on in that
        // state until the idle timer noticed nobody was getting anywhere, and
        // then blamed it on being surrounded. Now the game says what happened.
        if (!this.canStillReachHome()) {
            this.beginGameOver('sealed');
            return;
        }

        const travelled = Phaser.Math.Distance.Between(
            this.trapAnchor.x,
            this.trapAnchor.y,
            player.x,
            player.groundY
        );
        this.trapAnchor = { x: player.x, y: player.groundY };

        if (travelled >= cfg.MIN_TRAVEL) {
            this.stillSince = 0;
            return;
        }

        if (this.stillSince === 0) this.stillSince = now;
        if (now - this.stillSince >= cfg.IDLE_MS) this.beginGameOver('idle');
    }

    /**
     * Whether any open route still connects the cat to home.
     *
     * A flood fill over open, unbuilt cells. Run once a second alongside the
     * other stalemate checks — cheap enough at 41x41, and only while playing.
     */
    private canStillReachHome(): boolean {
        const player = this.player;
        const maze = this.maze;
        if (!player || !maze || !this.goal) return true;

        const target = cellOf(this.goal.x, this.goal.y);
        const start = bodyCell(player);
        const apartments = this.apartmentSystem;

        const height = maze.length;
        const width = maze[0]?.length ?? 0;
        const seen = new Set<string>([`${start.gx},${start.gy}`]);
        const queue: { gx: number; gy: number }[] = [start];

        while (queue.length) {
            const cell = queue.shift()!;
            if (cell.gx === target.gx && cell.gy === target.gy) return true;

            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const gx = cell.gx + dx;
                const gy = cell.gy + dy;
                if (gx < 0 || gy < 0 || gx >= width || gy >= height) continue;

                const key = `${gx},${gy}`;
                if (seen.has(key)) continue;
                if (maze[gy][gx] !== 0) continue;
                if (apartments?.isCellBuilt(gx, gy)) continue;

                seen.add(key);
                queue.push({ gx, gy });
            }
        }

        // Milk lets the cat clear one wall, so a route that is one jump short
        // is not a dead end. Only call it sealed when the cat has no jump left.
        return player.jumpCount > 0;
    }

    /**
     * Whether that cell is frozen.
     *
     * A built-over cell is a building, not a street, so it is never ice
     * however it started: a slide has to stop at a tower like any wall.
     */
    isIce(gx: number, gy: number): boolean {
        if (this.ice.size === 0) return false;
        if (this.apartmentSystem?.isCellBuilt(gx, gy)) return false;
        return this.ice.has(`${gx},${gy}`);
    }

    /** Milliseconds until the next rent charge, for the HUD. */
    msUntilRent(): number {
        if (!this.rentTimer) return GameConfig.HEALTH.RENT.INTERVAL;
        return Math.max(0, this.rentTimer.getRemaining());
    }

    /**
     * Rent day.
     *
     * Deliberately loud: a red wash and a lump taken out at once, so it reads
     * as an event that happened *to* the player rather than as more drain.
     */
    chargeRent(): void {
        if (this.state.hasEnded() || this.narrativeActive) return;

        this.hud?.playRentFlash();
        this.cameraDirector?.shakeFrom(this.player?.x ?? 0, this.player?.y ?? 0, 0.005, 260);
        this.applyHealth(GameConfig.HEALTH.RENT.AMOUNT * currentDifficulty().costScale);
    }

    // ----------------------------------------------------------- pause/resume

    /**
     * Everything stops, and nothing is spent while it is stopped.
     *
     * `scene.pause()` halts the update loop and the scene's own clock, which
     * is what every cost in this game runs on — the health drain, rent day,
     * the towers, the enemy. The run's timer is on that clock too, so a
     * player who steps away pays nothing for it.
     *
     * The soundtrack is paused rather than stopped. Stopping it meant the
     * chase music was replaced by the main theme on the way back, so opening
     * a menu with the black cat two streets away returned you to a calm
     * screen.
     */
    private handlePauseRequest(): void {
        if (!this.state.pause()) return;

        // Before the scene stops updating: nothing will call this again
        // until it resumes, and a joystick left on screen over a menu can
        // still be dragged.
        this.controls?.setControlsVisible(false);

        // The loop keeps time while the scene does not; this is what the gap
        // gets measured against on the way back.
        this.pausedAtMs = this.game.loop.time;

        this.scene.pause();
        // Effects stop with the world; the music plays on under the menu, so
        // a player coming back to the app hears the game again straight away.
        this.sound.getAllPlaying().forEach((sound) => {
            if (sound.key !== 'mainBGM' && sound.key !== 'enemySound') sound.pause();
        });
    }

    private handleResumeRequest(): void {
        if (!this.state.resume()) return;

        this.pausedTotalMs += Math.max(0, this.game.loop.time - this.pausedAtMs);

        this.scene.resume();
        this.physics.resume();
        this.sound.resumeAll();

        if (this.input.keyboard) this.input.keyboard.enabled = true;
        this.input.enabled = true;
        this.controls?.setControlsVisible(this.state.is('playing') && !this.narrativeActive);
    }

    // ----------------------------------------------------------------- enemy

    private spawnEnemy(): void {
        if (this.state.hasEnded() || !this.maze || !this.player) return;

        const enemy = new Enemy(this, this.player, this.worldWidth, this.worldHeight, this.maze);
        this.enemy = enemy;
        this.enemies.push(enemy);
        if (this.enemies.length === 1) this.soundManager?.playEnemySound();

        if (this.walls) {
            // The jump is cooled down inside tryJumpToward, so bumping a wall
            // every frame can no longer spam it.
            this.physics.add.collider(enemy, this.walls, () => {
                enemy.tryJumpToward(this.player?.x ?? enemy.x, this.player?.groundY ?? enemy.groundY);
            });
        }

        if (this.apartmentSystem) {
            this.physics.add.collider(enemy, this.apartmentSystem.group, () => {
                enemy.tryJumpToward(this.player?.x ?? enemy.x, this.player?.groundY ?? enemy.groundY);
            });
        }

        this.physics.add.overlap(this.player, enemy, () => this.handleEnemyContact(enemy));

        // Only the first arrival is announced; the rest just turn up.
        if (this.enemies.length === 1) {
            enemy.announce();
            playEnemyEntrance(this, enemy);
        }
    }

    // ---------------------------------------------------------------- update

    update(_time: number, delta: number) {
        // Capped because a resumed scene can deliver one very large frame,
        // and a single stutter should not read as time played.
        if (this.clockRunning && this.state.is('playing') && !this.narrativeActive) {
            this.playedMs += Math.min(delta, 100);
        }

        this.dread?.update(Math.min(delta, 100));
        this.iceField?.update();
        this.worldFog?.update();

        this.debugOverlay?.update();

        // The on-screen stick and buttons are DOM elements stacked over the
        // canvas, so they cover whatever the game draws near the bottom of the
        // screen — which on a phone is the dialogue box, the ending's skip
        // prompt and the credits. Shown only while the player is the one
        // acting, which is also the only time they do anything.
        this.controls?.setControlsVisible(this.state.is('playing') && !this.narrativeActive);

        // Notes the cat's way in play; after it, keeps the stacked ending drawn.
        this.ending?.update();

        if (!this.player || this.state.hasEnded()) return;

        this.controls.update();

        // A scripted beat takes the controls away entirely, so a dropped
        // keypress cannot walk the cat into something while it is talking.
        const idle = new Phaser.Math.Vector2(0, 0);
        const moveIntent = this.narrativeActive ? idle : this.controls.move;

        // Runs during the jump arc too — the goal arrow, depth sort and
        // landing preview all have to keep up mid-air.
        this.player.update(moveIntent, !this.narrativeActive && this.controls.isJumpHeld);

        if (!this.narrativeActive) {
            if (this.controls.consumeJump()) this.player.tryJump(this.controls.move);
            if (this.controls.consumeDash()) this.player.tryDash(this.controls.move);

            for (const enemy of this.enemies) enemy.update();
        } else {
            for (const enemy of this.enemies) enemy.setVelocity(0, 0);
        }

        this.cameraDirector?.update(this.controls.move);
        this.stacks?.update();
        this.stackGround?.update();
        this.flashlight?.update();

        // After the actors move, so the silhouette matches this frame.
        this.occlusion?.update();

        const now = this.runNow;
        this.barks?.update(now);
        this.sweat?.update(now);
        this.apartmentSystem?.drawWarnings(now);
        this.apartmentSystem?.enforceClearance();
        this.atmosphere?.setDevelopment(this.apartmentSystem?.development ?? 0);
        // Refitted per frame: the jump's camera punch-out changes the zoom, and a
        // screen overlay sized for zoom 1 stops covering the screen.
        this.vignette?.resize();
        this.culling?.update(now);
        this.hud?.update(now);
        this.statusBar?.update();
        this.narrative?.update(now);
        this.threat?.update(now);
        this.checkTrapped(now);
        this.rememberSurroundings();
    }

    // ------------------------------------------------------------------ fog

    /**
     * Writes down what the cat can see from where it is standing.
     *
     * Only on a setting with fog, and only when it has changed cell — a line
     * of sight test against every cell in reach, every frame, for a map that
     * cannot have changed, is work for nothing.
     *
     * Sight, not touch. Revealing only the cell underfoot drew a one-cell
     * thread through the city and called it a map; an alley you walked past
     * the mouth of is an alley you have seen. Line of sight is what the enemy
     * cone already uses, so the two agree about what counts as visible.
     */
    private rememberSurroundings(): void {
        if (!this.fogOfWar || !this.player || !this.maze) return;

        const from = cellOf(this.player.x, this.player.groundY);
        const key = `${from.gx},${from.gy}`;
        const facing = this.player.facingAngle;

        // Recast on a new cell or a real turn. Standing still looking the same
        // way is the one case where the answer cannot have changed.
        const turned =
            Number.isNaN(this.revealedFacing) ||
            Math.abs(Phaser.Math.Angle.ShortestBetween(
                Phaser.Math.RadToDeg(this.revealedFacing),
                Phaser.Math.RadToDeg(facing)
            )) >= GameConfig.FOG.RECAST_DEG;

        if (key === this.revealedFrom && !turned) return;
        this.revealedFrom = key;
        this.revealedFacing = facing;

        const reach = GameConfig.FOG.SIGHT_CELLS;
        const here = worldOf(from);
        const size = this.maze.length;

        // Rebuilt rather than added to: what was in sight from the last corner
        // is not in sight from this one, and neither is what is behind you
        // after you turn round.
        this.visible.clear();

        const half = Phaser.Math.DegToRad(GameConfig.FOG.CONE_HALF_ANGLE_DEG);
        const near = GameConfig.FOG.NEAR_CELLS;

        for (let gy = from.gy - reach; gy <= from.gy + reach; gy++) {
            for (let gx = from.gx - reach; gx <= from.gx + reach; gx++) {
                if (gx < 0 || gy < 0 || gx >= size || gy >= size) continue;

                const dx = gx - from.gx;
                const dy = gy - from.gy;
                const away = Math.hypot(dx, dy);
                if (away > reach) continue;

                // Underfoot and within whiskers' reach is known whichever way
                // it is looking; past that, only what the cone covers.
                if (away > near) {
                    const bearing = Math.atan2(dy, dx);
                    const off = Math.abs(
                        Phaser.Math.Angle.Wrap(bearing - facing)
                    );
                    if (off > half) continue;
                }

                const there = worldOf({ gx, gy });
                // The cell underfoot is always known; a wall you are pressed
                // against fails its own line of sight test.
                const seen =
                    (gx === from.gx && gy === from.gy) ||
                    hasLineOfSight(this.maze, here.x, here.y, there.x, there.y);
                if (!seen) continue;

                const cell = `${gx},${gy}`;
                this.visible.add(cell);
                this.visited.add(cell);
            }
        }

        this.hud?.invalidateMap();
        this.worldFog?.invalidate();
    }

    /**
     * How near the nearest black cat is, 0 far off and 1 on top of the player.
     *
     * Lives here rather than in either of the two systems that want it. The red
     * wash and the chase music were the first; nightmare's warp and tearing are
     * the second, and two copies of the same falloff would have drifted apart
     * the first time either was tuned.
     */
    get nearestEnemyPx(): number {
        const player = this.player;
        if (!player || this.enemies.length === 0) return Infinity;

        let closest = Infinity;
        for (const enemy of this.enemies) {
            if (!enemy.active) continue;
            closest = Math.min(
                closest,
                Phaser.Math.Distance.Between(player.x, player.groundY, enemy.x, enemy.groundY)
            );
        }

        return closest;
    }

    /** That distance as 0 to 1 across a band. */
    private nearnessAcross(far: number): number {
        const closest = this.nearestEnemyPx;
        if (!Number.isFinite(closest)) return 0;

        const near = GameConfig.THREAT.NEAR;
        return 1 - Phaser.Math.Clamp((closest - near) / (far - near), 0, 1);
    }

    /** What the red wash and nightmare's warp answer to. */
    get enemyNearness(): number {
        return this.nearnessAcross(GameConfig.THREAT.FAR);
    }

    /**
     * What the chase music answers to, over a wider band.
     *
     * Sound carries round the corners the wash cannot, so the track starts
     * winding up well before there is anything on screen to explain it.
     */
    get enemyAudioNearness(): number {
        return this.nearnessAcross(GameConfig.THREAT.AUDIO.FAR);
    }

    /** Whether this run hides the parts of the city it has not been to. */
    get fogOfWar(): boolean {
        return currentDifficulty().fogOfWar;
    }

    // ------------------------------------------------------------- game over

    /**
     * Runs the death animation, then hands the result to React.
     * `reason` says which system killed the player; it shows up in the console
     * so an unexplained death can be traced without guesswork.
     */
    beginGameOver(reason: GameOverReason): void {
        if (!this.state.transitionTo('dying')) return;

        this.endReason = reason;
        console.info(`[GameScene] 게임오버 원인: ${reason} (health=${this.health}, t=${Math.round(this.elapsedMs)}ms)`);

        this.soundManager?.playDyingSound();
        this.soundManager?.stopMainBGM();
        // Whatever started the chase track, and whether or not anything is
        // still holding a handle to it. See SoundManager.activeEnemyTrack.
        this.soundManager?.stopEnemyTrack();

        this.apartmentSystem?.stopSpawning();

        // Once, for their end-of-run branch: update() stops calling them from
        // here, which left the red wash and the speech bubbles frozen on.
        this.threat?.update(this.runNow);
        this.barks?.update(this.runNow);

        const player = this.player;
        if (!player) {
            this.finishGameOver();
            return;
        }

        const cfg = GameConfig.GAME_OVER;

        // Before anything is tweened. See Player.beginDeath.
        player.beginDeath();
        this.statusBar?.setVisible(false);
        this.occlusion?.hide();
        // update() stops at the end of a run, so nothing would steer them: stop
        // them rather than let them coast and hop through the death.
        this.enemies.forEach((enemy) => enemy.setVelocity(0, 0));
        this.physics.world.resume();

        const groundY = player.groundY;

        // On the ground at the cat's feet, under the cat and over the road.
        // It carried no depth at all before, which put it behind every
        // building in the city and made the hole impossible to see.
        const hole = this.add.graphics().setDepth(sortDepth(groundY) - 1);
        hole.fillStyle(cfg.HOLE_COLOR, 1);
        hole.fillEllipse(0, 0, cfg.HOLE_RADIUS * 2, cfg.HOLE_RADIUS * 2 * cfg.HOLE_SQUASH);
        hole.setPosition(player.x, groundY).setScale(0);

        this.tweens.add({
            targets: hole,
            scale: 1,
            duration: cfg.HOLE_OPEN_MS,
            ease: 'Back.easeOut'
        });

        this.tweens.add({
            targets: player,
            y: groundY - cfg.RISE,
            angle: 180,
            duration: cfg.RISE_DURATION,
            ease: 'Back.easeOut',
            onComplete: () => {
                this.tweens.add({
                    targets: player,
                    y: groundY + cfg.FALL,
                    scale: player.scaleX * cfg.VANISH_SCALE,
                    alpha: 0,
                    duration: cfg.FALL_DURATION,
                    ease: 'Back.easeIn',
                    onComplete: () => {
                        this.tweens.add({
                            targets: hole,
                            scale: 0,
                            duration: cfg.HOLE_CLOSE_MS,
                            ease: 'Sine.easeIn',
                            onComplete: () => hole.destroy()
                        });

                        this.time.delayedCall(cfg.EMIT_DELAY, () => this.finishGameOver());
                    }
                });
            }
        });
    }

    private finishGameOver(): void {
        this.state.transitionTo('gameover');
        this.bus.emit('gameOver', {
            reason: this.endReason,
            // Districts carry, so a run that lost in the third one is credited
            // with the first two as well.
            survivedMs: Math.round(this.totalElapsedMs),
            healthLeft: Math.max(0, Math.round(this.health)),
            milkCount: this.registry.get('milkCount') || 0,
            fishCount: this.registry.get('fishCount') || 0
        });
        this.scene.pause();
    }

    // -------------------------------------------------------------- teardown

    private handleShutdown(): void {
        this.bus?.off('pauseGame', this.handlePauseRequest, this);
        // Scene events outlive a restart, so each district would count twice.
        this.events.off('collectMilk');
        this.events.off('collectFish');
        this.bus?.off('resumeGame', this.handleResumeRequest, this);

        this.debugOverlay?.destroy();
        this.debugOverlay = null;

        this.occlusion?.destroy();
        this.occlusion = null;

        this.vignette?.destroy();
        this.vignette = null;
        this.dread?.destroy();
        this.dread = null;
        this.worldFog?.destroy();
        this.worldFog = null;

        this.iceField?.destroy();
        this.iceField = null;
        this.ice = new Set();
        clearCitySize();

        this.hud?.destroy();
        this.hud = null;

        this.atmosphere?.destroy();
        this.atmosphere = null;

        this.culling?.destroy();
        this.culling = null;

        this.statusBar?.destroy();
        this.statusBar = null;

        this.narrative?.destroy();
        this.narrative = null;

        this.threat?.destroy();
        this.threat = null;

        this.occluders.clear();

        this.apartmentSystem?.destroy();
        this.apartmentSystem = null;
        this.flashlight?.destroy();
        this.flashlight = null;
        this.stackGround?.destroy();
        this.stackGround = null;
        this.stacks?.destroy();
        this.stacks = null;
        this.barks?.destroy();
        this.barks = null;

        this.sweat?.destroy();
        this.sweat = null;
        this.fx = null;
        this.ending = null;

        // Only the sounds need stopping — Phaser destroys the sprites with the
        // scene, and by the time this runs its plugins are already torn down.
        this.soundManager?.stopEnemyTrack();
        this.enemies.length = 0;
        this.enemy = null;

        this.soundManager?.destroy();
        this.cameraDirector = null;
    }
}
