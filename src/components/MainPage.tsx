import React, { useState, useEffect, useRef, useCallback } from 'react';
import { BookOpen, CalendarDays, Settings as SettingsIcon, Trophy } from 'lucide-react';
import { getSettings, subscribe, useSettings } from '../settings';
import type { Appearance } from '../settings';
import { energyNow, useEnergy } from '../platform/energy';
import EnergyBar from './EnergyBar';
import { useTranslation } from '../i18n';
import { difficultyOf } from '../game/core/difficulty';
import { theme } from './theme';
import MenuCats from './MenuCats';
import { VERSION_LABEL } from '../version';
import { SEEN_INTRO_KEY } from '../platform/boot';
import { isBackgrounded, onBackground } from '../platform/lifecycle';
import { ENDING_KEYS, useRecords } from '../platform/records';
import { kindForDay, shortDate, todayKey } from '../game/core/daily';
import { remember } from '../platform/toss';
import { motion } from 'framer-motion';
import { calm } from '../game/core/comfort';
import Pressable from './Pressable';

interface MainPageProps {
    onShowLeaderboard: () => void;
    onShowSettings: () => void;
    onStartGame: () => void;
    /** Today's city: the same seed for everyone until the day turns. */
    onStartDaily: () => void;
    onShowEndings: () => void;
    /** The rewarded ad, for paw jellies. Resolves true when watched through. */
    onWatchAd: () => Promise<boolean>;
    gameSize: { width: number | string; height: number | string };
}

/**
 * How far short of the picture's top edge the climb stops.
 *
 * Ending flush with the top put more sky on screen than the shot wanted; fifty
 * pixels down keeps the skyline in frame under the logo.
 */
const PAN_END_OFFSET = 50;
/**
 * Drags the menu track flat and slow, or puts it back.
 *
 * `preservesPitch` is the whole point: left on, a slower rate is just a
 * slower tune, and the browser works quite hard to keep it sounding correct.
 * Turned off, the pitch falls with the speed, which is the sound of a tape
 * running down — and that is what nightmare is supposed to sound like.
 *
 * Prefixed spellings for the browsers that still only have those.
 */
const bendAudio = (audio: HTMLAudioElement, bent: boolean): void => {
    const target = audio as HTMLAudioElement & {
        preservesPitch?: boolean;
        mozPreservesPitch?: boolean;
        webkitPreservesPitch?: boolean;
    };

    target.preservesPitch = !bent;
    target.mozPreservesPitch = !bent;
    target.webkitPreservesPitch = !bent;
    audio.playbackRate = bent ? 0.86 : 1;
};


const MotionClickable = Pressable;

/**
 * Whether the opening has been seen, on this device, ever.
 *
 * This was a per-session flag, which suits a web page: every visit is an
 * arrival. Inside Toss every launch is a new session, so the same flag made
 * a returning player sit through six and a half seconds of fly-over before
 * each and every game. It is remembered for good here, and the first one can
 * be cut short by touching the screen.
 */
const hasSeenIntro = (): boolean => {
    try {
        return window.localStorage.getItem(SEEN_INTRO_KEY) !== null;
    } catch {
        return false;
    }
};

/**
 * The one button design this screen has.
 *
 * The menu buttons were originally a quieter style so GAME START would still
 * read as the way in; size does that on its own, and two visual languages on
 * one screen read as two different screens.
 */
/**
 * Face colour and the darker edge it is cut from, in each light.
 *
 * The dark set was pure red, pure green, pure amber — three fully saturated
 * hues at equal weight, which is a toybox rather than a menu and left the
 * one button that matters no louder than the other two. These are the same
 * three signals pulled back into the game's own range: the way in keeps the
 * hazard red, the other two step down to where they read as choices rather
 * than alarms.
 *
 * The light set is not the dark one lightened. On a pale ground a bright
 * face has nothing to push against, so the faces darken and the text on them
 * turns to paper.
 */
const BUTTON_COLORS = {
    dark: {
        start: { face: '#D93A2B', edge: '#7C1D14', ink: '#FFF3EF' },
        ranking: { face: '#2C7A62', edge: '#164034', ink: '#EAF7F2' },
        settings: { face: '#C08A1E', edge: '#6B4A08', ink: '#FFF8E8' }
    },
    light: {
        start: { face: '#C0392C', edge: '#7A1F16', ink: '#FFF3EF' },
        ranking: { face: '#1B7A66', edge: '#0E4437', ink: '#EAF7F2' },
        settings: { face: '#A96B00', edge: '#6B4200', ink: '#FFF8E8' }
    }
} as const;

type ButtonKind = keyof (typeof BUTTON_COLORS)['dark'];

/**
 * One button, three colours, one size.
 *
 * They share every measurement so the stack reads as one control panel; only
 * the colour separates them, which is also what makes them findable at a
 * glance from across a room.
 */
const pixelButton = (
    isMobile: boolean,
    kind: ButtonKind,
    appearance: Appearance
): React.CSSProperties => {
    const { face, edge, ink } = BUTTON_COLORS[appearance][kind];

    return {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        // Tight on a phone: '설정 / SETTINGS' otherwise squeezes its icon to nothing.
        gap: isMobile ? '8px' : '10px',
        width: isMobile ? '260px' : '380px',
        boxSizing: 'border-box',
        backgroundColor: face,
        color: ink,
        border: `4px solid ${edge}`,
        padding: isMobile ? '12px 10px' : '15px 20px',
        fontSize: isMobile ? '1.05rem' : '1.35rem',
        fontFamily: "'Press Start 2P', 'Pretendard', sans-serif",
        cursor: 'pointer',
        imageRendering: 'pixelated',
        boxShadow: `6px 6px 0px ${edge}`,
        whiteSpace: 'nowrap',
        maxWidth: '90%'
    };
};

/** Half of a row: the same button, smaller type, no fixed width. */
const halfButton = (isMobile: boolean): React.CSSProperties => ({
    flex: '1 1 0',
    width: 'auto',
    minWidth: 0,
    maxWidth: 'none',
    gap: '7px',
    padding: isMobile ? '11px 6px' : '14px 10px',
    fontSize: isMobile ? '0.72rem' : '0.95rem'
});

const MainPage: React.FC<MainPageProps> = ({
    onStartGame,
    onStartDaily,
    onWatchAd,
    onShowEndings,
    onShowLeaderboard,
    onShowSettings,
    gameSize
}) => {
    const [showButton, setShowButton] = useState(false);
    const [showTitle, setShowTitle] = useState(false);
    const [isMobile] = useState(/iPhone|iPad|iPod|Android/i.test(navigator.userAgent));
    const t = useTranslation();
    // Re-renders the menu when the light changes, which is also what makes the
    // palette below read the new values.
    const [settings] = useSettings();
    const records = useRecords();

    // The same subscription is what makes nightmare arrive the instant it is
    // picked, rather than when the run starts.
    const dread = difficultyOf(settings.difficulty).dread;
    // Less flash: nightmare's menu keeps its colour but stops moving.
    const still = calm();

    /**
     * The picture's own proportions, learned before anything is drawn.
     *
     * Measuring the rendered <img> in its `onLoad` was too late: Framer reads
     * `initial` once, at mount, and at that point the distance was still zero —
     * so the climb was set up to travel nowhere and never played at all.
     * Loading the image separately means the travel is known on the first
     * render that matters.
     */
    const [aspect, setAspect] = useState(0);

    useEffect(() => {
        const probe = new Image();
        probe.onload = () => setAspect(probe.naturalHeight / probe.naturalWidth);
        probe.src = 'sources/main.png';
    }, []);

    const [viewportHeight, setViewportHeight] = useState(window.innerHeight);

    useEffect(() => {
        const onResize = () => setViewportHeight(window.innerHeight);
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);

    const containerWidth = typeof gameSize.width === 'number' ? gameSize.width : window.innerWidth;
    const imageHeight = aspect ? containerWidth * aspect : 0;
    /** How far there is to climb: the image's height beyond the screen's. */
    /** The whole picture: the climb starts at its bottom edge. */
    const panDistance = Math.max(0, imageHeight - viewportHeight);
    const audioRef = useRef<HTMLAudioElement | null>(null);
    /**
     * Guards the opening against running twice.
     *
     * Autoplay and the first-touch fallback can both reach `startMusic`, and
     * each call used to build a fresh Audio and overwrite the reference to the
     * previous one — which kept playing with nothing left able to stop it. That
     * is the doubled soundtrack: two copies of the same track, one orphaned.
     */
    const startedRef = useRef(false);

    const stopMusic = useCallback(() => {
        const audio = audioRef.current;
        if (!audio) return;
        audio.pause();
        audio.currentTime = 0;
        audio.src = '';
        audioRef.current = null;
    }, []);

    /**
     * Starts the soundtrack, or arranges to start it at the first touch.
     *
     * Browsers refuse to play audio until the page has been interacted with,
     * which is the only reason the opening ever had a black "PRESS ENTER"
     * screen in front of it. The screen is gone; the rule is not. So the
     * sequence plays regardless and the music joins it either immediately —
     * when the browser allows it, as on a return visit — or on the first
     * thing the player does.
     */
    const startMusic = useCallback(async () => {
        if (startedRef.current) return;
        startedRef.current = true;

        try {
            stopMusic();
            const audio = new Audio('sources/main.mp3');
            audio.loop = true;
            audio.volume = 0.5;
            audio.muted = getSettings().muted;
            bendAudio(audio, difficultyOf(getSettings().difficulty).dread);
            audioRef.current = audio;
            await audio.play();
        } catch {
            // Autoplay refused. Try again the moment the player touches anything.
            startedRef.current = false;
        }
    }, [stopMusic]);

    const { count: jellies } = useEnergy();
    const broke = jellies < 1;

    /** The title's music would otherwise play on under the ad. */
    const watchAd = useCallback(async () => {
        audioRef.current?.pause();
        try {
            return await onWatchAd();
        } finally {
            audioRef.current?.play().catch(() => undefined);
        }
    }, [onWatchAd]);

    const handleStartGame = useCallback(() => {
        // No jelly, no run; the music plays on over the offer to get one.
        if (energyNow().count < 1) return;
        // The game brings its own copy of this track, so this one has to be
        // released rather than merely paused.
        stopMusic();
        onStartGame();
    }, [onStartGame, stopMusic]);

    const handleStartDaily = useCallback(() => {
        if (energyNow().count < 1) return;
        stopMusic();
        onStartDaily();
    }, [onStartDaily, stopMusic]);

    // Only today's numbers belong on today's button.
    const today = todayKey();
    const kind = kindForDay(today);
    const dailyToday = records.daily.date === today ? records.daily : null;
    const endingsSeen = ENDING_KEYS.filter((key) => records.endings[key]).length;

    // The fly-over runs the moment the page is up. No gate in front of it.
    useEffect(() => {
        startMusic();

        /*
         * The opening is a first impression, and only the first one.
         *
         * Title at 4.5s and buttons at 6.5s is the right pace for someone
         * who has just arrived. It is the wrong pace for the exhibition's
         * own idle timer dropping the previous player back here: the next
         * visitor walks up to a screen with nothing on it and no reason to
         * believe anything will appear. After the first visit the menu is
         * simply there.
         */
        const firstVisit = !hasSeenIntro();
        remember(SEEN_INTRO_KEY, '1');

        const titleAt = setTimeout(() => setShowTitle(true), firstVisit ? 4500 : 0);
        const buttonAt = setTimeout(() => setShowButton(true), firstVisit ? 6500 : 0);

        // Nobody is made to wait for a camera move. The first touch brings the
        // menu up; the shot carries on behind it.
        const skip = () => {
            setShowTitle(true);
            setShowButton(true);
        };
        window.addEventListener('pointerdown', skip);
        window.addEventListener('keydown', skip);

        return () => {
            clearTimeout(titleAt);
            clearTimeout(buttonAt);
            window.removeEventListener('pointerdown', skip);
            window.removeEventListener('keydown', skip);
        };
    }, [startMusic]);

    /**
     * The title track stops with the page and comes back with it.
     *
     * It is a bare Audio element, outside Phaser and outside anything that
     * would notice the app being put away — left alone it plays on under the
     * phone's home screen. Coming back, the browser may refuse to restart it
     * without a touch; the unlock listener below covers that.
     */
    useEffect(
        () =>
            onBackground({
                onHide: () => audioRef.current?.pause(),
                onShow: () => {
                    void audioRef.current?.play().catch(() => undefined);
                }
            }),
        []
    );

    // Whatever the player touches first also unblocks the audio.
    useEffect(() => {
        const unlock = () => {
            startMusic();

            // Paused by a trip to the background and refused on the way back.
            const audio = audioRef.current;
            if (audio && audio.paused && !isBackgrounded()) void audio.play().catch(() => undefined);
        };
        window.addEventListener('pointerdown', unlock);
        window.addEventListener('keydown', unlock);

        return () => {
            window.removeEventListener('pointerdown', unlock);
            window.removeEventListener('keydown', unlock);
        };
    }, [startMusic]);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if ((e.key === 'Enter' || e.key === ' ') && showButton) {
                e.preventDefault();
                handleStartGame();
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [showButton, handleStartGame]);

    // The title track is a detached Audio element, so the global Phaser mute
    // never reaches it. Muting while it is playing has to mute it too — and so
    // does choosing nightmare, which bends this track flat without restarting
    // it. That immediacy is the point: the setting answers back on the same
    // screen it was chosen on, while the player still has the panel open.
    useEffect(
        () =>
            subscribe(({ muted, difficulty }) => {
                const audio = audioRef.current;
                if (!audio) return;
                audio.muted = muted;
                bendAudio(audio, difficultyOf(difficulty).dread);
            }),
        []
    );

    useEffect(() => stopMusic, [stopMusic]);

    return (
        <div style={{
            width: '100%',
            // The viewport as it stands, not the taller one that exists only
            // while a phone's address bar is out of the way.
            height: '100dvh',
            display: 'flex',
            justifyContent: 'center',
            // The letterbox either side of the picture. Part of the room,
            // so it follows the room's light rather than staying slate.
            backgroundColor: theme.ground,
            overflow: 'hidden'
        }}>
            <div style={{
                width: gameSize.width,
                height: '100%',
                position: 'relative',
                overflow: 'hidden'
            }}>
                {/*
                    The climb, measured rather than guessed.
                  *
                  * This was a box twice the height of the screen sliding half its
                  * own height, with the image inside it cropped to fit. That
                  * happened to land on the sky while the window was narrow; once
                  * the canvas filled the browser the crop took the top off and the
                  * pan stopped somewhere in the middle of the towers.
                  *
                  * The image now keeps its own proportions and the travel is the
                  * difference between its height and the screen's, in pixels — so
                  * it ends on the top edge of the picture at any window size, and
                  * stops there.
                */}
                {aspect > 0 && (
                    <motion.div
                        style={{
                            width: '100%',
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            zIndex: 1
                        }}
                        initial={{ y: -panDistance }}
                        animate={{ y: -Math.min(PAN_END_OFFSET, panDistance) }}
                        transition={{ duration: 4, ease: 'linear' }}
                    >
                        <img
                            src="sources/main.png"
                            alt="Background"
                            className={dread && !still ? 'mw-dread-sway' : undefined}
                            style={{
                                width: '100%',
                                height: 'auto',
                                display: 'block',
                                // Graded rather than covered: the city itself
                                // goes wrong, instead of a purple sheet being
                                // held up in front of an ordinary one.
                                filter: dread
                                    ? 'hue-rotate(-38deg) saturate(1.5) contrast(1.12) brightness(0.82)'
                                    : undefined,
                                animation: dread && !still ? 'mw-dread-sway 3.1s ease-in-out infinite' : undefined,
                                willChange: dread ? 'transform, filter' : undefined
                            }}
                        />
                    </motion.div>
                )}

                {/*
                    The same street, two hours of the day.
                  *
                  * There is one photograph and it is not going to be repainted,
                  * so the light comes from a veil over it rather than from a
                  * second asset. Dark mode is the picture as shot — dusk, which
                  * is what the game is about. Light mode lays a warm haze over
                  * it and lifts the whole menu into the afternoon.
                  *
                  * Deliberately weak. Enough to change the room, not enough to
                  * turn the city into a watercolour.
                */}
                {settings.appearance === 'light' && (
                    <div
                        style={{
                            position: 'absolute',
                            inset: 0,
                            zIndex: 1,
                            pointerEvents: 'none',
                            background:
                                'linear-gradient(180deg, rgba(255,250,238,0.34) 0%, rgba(255,247,232,0.22) 55%, rgba(255,244,226,0.30) 100%)'
                        }}
                    />
                )}

                {/*
                    Nightmare, laid over the menu.
                  *
                  * The violet throbs on one cycle and the tear fires on a much
                  * longer one, so the two never line up and the screen never
                  * settles into a pattern. Both sit under the title and the
                  * buttons: the menu has to stay readable, because the player
                  * still has to be able to turn this back off.
                */}
                {dread && (
                    <>
                        <div
                            style={{
                                position: 'absolute',
                                inset: 0,
                                zIndex: 1,
                                pointerEvents: 'none',
                                mixBlendMode: 'multiply',
                                background:
                                    'radial-gradient(120% 90% at 50% 40%, rgba(150,92,255,0.55) 0%, rgba(78,26,140,0.82) 65%, rgba(24,6,44,0.95) 100%)',
                                // The throb's middle, held.
                                opacity: still ? 0.43 : undefined,
                                animation: still ? undefined : 'mw-dread-throb 2.3s ease-in-out infinite'
                            }}
                        />
                        {!still && (
                            <div
                                className="mw-dread-tear"
                                style={{
                                    position: 'absolute',
                                    inset: 0,
                                    zIndex: 1,
                                    pointerEvents: 'none',
                                    background:
                                        'repeating-linear-gradient(180deg, rgba(180,123,255,0.5) 0px, rgba(180,123,255,0.5) 3px, transparent 3px, transparent 26px, rgba(45,225,194,0.35) 26px, rgba(45,225,194,0.35) 30px, transparent 30px, transparent 74px)',
                                    animation: 'mw-dread-tear 6.5s steps(1, end) infinite'
                                }}
                            />
                        )}
                    </>
                )}

                {/* 타이틀 */}
                <motion.div
                    style={{
                        // Centred in the sky, which is the part of the window
                        // the buttons do not use. Centring on the whole window
                        // put the title 36px into the RANKING button on a
                        // 1150x720 screen, and further in on anything shorter.
                        // Flexbox does the centring so the idle wobble below can
                        // keep the transform to itself.
                        //
                        // Desktop sits higher than the phone does. A phone has
                        // the title and the buttons filling one narrow column
                        // with nothing to spare; a desktop window is mostly sky,
                        // and 42% left the title floating in the middle of it
                        // rather than sitting up in the part of the picture that
                        // is actually empty.
                        position: 'fixed',
                        // Under the status bar and Toss's buttons; zero in a browser.
                        top: 'calc(var(--mw-top, 0px) + var(--mw-nav, 0px))',
                        left: 0,
                        right: 0,
                        bottom: isMobile ? '42%' : '48%',
                        zIndex: 2,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: isMobile ? '12px' : '16px',
                        justifyContent: 'center',
                        alignItems: 'center',
                        // The sky is the backdrop, not a target.
                        pointerEvents: 'none'
                    }}
                    animate={{
                        x: [0, 10, 0, -10, 0],
                        y: [0, -10, 0, -10, 0]
                    }}
                    transition={{
                        duration: 4,
                        ease: "easeInOut",
                        repeat: Infinity
                    }}
                >
                    <motion.h1
                        style={{
                            /*
                             * The floor used to be 2.6rem, which sets WHISKERS
                             * 333px wide — wider than a 320px phone, so the last
                             * letter fell off the right edge. 9.6vw is the size
                             * that actually fits there; the floor is only left to
                             * stop it collapsing on something tiny.
                             *
                             * Desktop is capped against the viewport for the same
                             * reason at the other end.
                             *
                             * And against the height on a touch screen held wide —
                             * an opened fold, a tablet on its side — where the
                             * width alone set the title so large it took the top
                             * half of the screen.
                             */
                            fontSize: isMobile
                                ? 'clamp(1.9rem, min(9.6vw, 7vh), 5.85rem)'
                                : 'min(5.85rem, 9.2vw)',
                            fontFamily: "'Press Start 2P', 'Pretendard', sans-serif",
                            textShadow: '4px 4px 0px rgba(0, 0, 0, 0.2)',
                            margin: 0,
                            textAlign: 'center',
                            lineHeight: '1.2',
                            imageRendering: 'pixelated',
                            width: '100%',
                            padding: '0 20px'
                        }}
                        initial={{ opacity: 0 }}
                        animate={{
                            opacity: showTitle ? 1 : 0,
                            color: [
                                '#000000',
                                '#202020',
                                '#404040',
                                '#606060',
                                '#808080',
                                '#a0a0a0',
                                '#ffffff',
                                '#a0a0a0',
                                '#808080',
                                '#606060',
                                '#404040',
                                '#202020',
                                '#000000'
                            ]
                        }}
                        transition={{
                            opacity: {
                                duration: 0.5,
                                ease: "easeInOut"
                            },
                            color: {
                                duration: 4,
                                repeat: Infinity,
                                ease: "linear"
                            }
                        }}
                    >
                        MAZE WHISKERS
                    </motion.h1>

                    {/*
                        The name the game is listed under.

                        Toss shows this app as 메이즈 위스커스, and the rating
                        certificate carries the same words. A title screen that
                        only ever says it in English is a mismatch a reviewer is
                        entitled to bounce, so the listed name is on the logo.
                    */}
                    <motion.p
                        style={{
                            margin: 0,
                            fontFamily: theme.body,
                            fontWeight: 700,
                            fontSize: isMobile ? '1.05rem' : '1.3rem',
                            letterSpacing: '0.42em',
                            color: '#F4EEE2',
                            // A plate behind it: the skyline is all windows, and
                            // thin Hangul over windows is camouflage.
                            background: 'rgba(12, 14, 18, 0.62)',
                            padding: '5px 10px 5px calc(10px + 0.42em)',
                            borderRadius: '3px'
                        }}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: showTitle ? 0.92 : 0 }}
                        transition={{ duration: 0.5, ease: 'easeInOut' }}
                    >
                        메이즈 위스커스
                    </motion.p>
                </motion.div>

                {/*
                    Something living under the menu.

                    Placed after the buttons in the tree but pinned below them
                    on screen, so it never covers a control. It waits for the
                    opening to finish for the same reason the buttons do: the
                    fly-over is a shot, and a cat wandering through it is a cat
                    wandering through a shot.
                */}
                {showButton && <MenuCats size={76} />}

                {/*
                    The build, in the corner.

                    Bottom right and quiet: it is for the person setting the
                    machine up in the morning, not for the person playing it.
                    Above the cats' layer so a passing cat cannot sit on it,
                    and it takes no clicks.
                */}
                {showButton && (
                    <span
                        style={{
                            position: 'fixed',
                            right: 'calc(14px + var(--mw-right, 0px))',
                            bottom: 'calc(10px + var(--mw-bottom, 0px))',
                            zIndex: 3,
                            pointerEvents: 'none',
                            fontFamily: theme.display,
                            fontSize: '0.5rem',
                            letterSpacing: '0.08em',
                            color: 'rgba(244,238,226,0.42)',
                            textShadow: '0 1px 2px rgba(0,0,0,0.6)'
                        }}
                    >
                        {VERSION_LABEL}
                    </span>
                )}

                {/*
                    The player's best, in the opposite corner.

                    Proof that the game remembers them, which is half of what
                    Toss's checklist asks of the player key, and the number a
                    returning player is here to beat. Nothing until there is
                    a run to show.
                */}
                {showButton && records.bestScore > 0 && (
                    <span
                        style={{
                            position: 'fixed',
                            left: 'calc(14px + var(--mw-left, 0px))',
                            bottom: 'calc(10px + var(--mw-bottom, 0px))',
                            zIndex: 3,
                            pointerEvents: 'none',
                            fontFamily: theme.display,
                            fontSize: '0.5rem',
                            letterSpacing: '0.08em',
                            color: 'rgba(244,238,226,0.72)',
                            textShadow: '0 1px 2px rgba(0,0,0,0.6)',
                            fontVariantNumeric: 'tabular-nums'
                        }}
                    >
                        BEST {records.bestScore.toLocaleString()}
                    </span>
                )}

                {/* GAME START 버튼 */}
                {showButton && (
                    <div style={{
                        position: 'fixed',
                        // Lifted a long way on desktop. At 12% the buttons sat
                        // on the floor of a tall window with 29% of the screen
                        // of empty city between them and the title — the two
                        // halves of the screen read as unrelated. They belong
                        // under the logo, not at the bottom of the frame.
                        bottom: isMobile ? 'calc(9% + var(--mw-bottom, 0px))' : '26%',
                        left: '50%',
                        transform: 'translateX(-50%)',
                        width: typeof gameSize.width === 'number' ? `${gameSize.width}px` : gameSize.width,
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        // The way in first, then today's city, then the
                        // things to look at — the order they are reached for.
                        gap: isMobile ? '10px' : '12px',
                        zIndex: 2
                    }}>
                        <div style={{ width: isMobile ? '260px' : '380px', maxWidth: '90%' }}>
                            <EnergyBar onWatch={watchAd} floating />
                        </div>

                        <MotionClickable
                            style={pixelButton(isMobile, 'start', settings.appearance)}
                            initial={{ scale: 0, opacity: 0 }}
                            animate={{ scale: 1, opacity: broke ? 0.45 : 1 }}
                            transition={{
                                duration: 0.3,
                                type: "steps",
                                steps: 5
                            }}
                            whileHover={{ y: -2, transition: { duration: 0.1 } }}
                            whileTap={{
                                y: 4,
                            }}
                            onClick={handleStartGame}
                        >
                            GAME START
                        </MotionClickable>

                        {/*
                            Today's city. The day is on the button because the
                            day is the point: it is this one, it is everybody's,
                            and tomorrow it is gone.
                        */}
                        <MotionClickable
                            style={{
                                ...pixelButton(isMobile, 'settings', settings.appearance),
                                flexDirection: 'column',
                                gap: '6px',
                                opacity: broke ? 0.45 : 1
                            }}
                            onClick={handleStartDaily}
                            whileHover={{ y: -2 }}
                            whileTap={{ y: 3 }}
                        >
                            <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <CalendarDays size={isMobile ? 13 : 15} style={{ flexShrink: 0 }} />
                                {t('menu.daily')} {shortDate(today)}
                            </span>
                            <span
                                style={{
                                    fontFamily: "'Pretendard', sans-serif",
                                    fontSize: isMobile ? '0.72rem' : '0.82rem',
                                    fontWeight: 700,
                                    letterSpacing: '0.02em'
                                }}
                            >
                                {kind.label[settings.language]}
                            </span>
                            {dailyToday && (
                                <span
                                    style={{
                                        fontFamily: "'Pretendard', sans-serif",
                                        fontSize: isMobile ? '0.68rem' : '0.78rem',
                                        fontWeight: 600,
                                        opacity: 0.85,
                                        fontVariantNumeric: 'tabular-nums'
                                    }}
                                >
                                    {t('daily.best')} {dailyToday.best.toLocaleString()}
                                    {dailyToday.streak > 1
                                        ? ` · ${t('daily.streak').replace('{n}', String(dailyToday.streak))}`
                                        : ''}
                                </span>
                            )}
                        </MotionClickable>

                        {/* Two things to look at rather than do, sharing a row:
                            a fifth full-width button would push the way in
                            off the bottom of a phone inside Toss. */}
                        <div
                            style={{
                                display: 'flex',
                                gap: '10px',
                                width: isMobile ? '260px' : '380px',
                                maxWidth: '90%'
                            }}
                        >
                            <MotionClickable
                                style={{ ...pixelButton(isMobile, 'ranking', settings.appearance), ...halfButton(isMobile) }}
                                onClick={onShowLeaderboard}
                                whileHover={{ y: -2 }}
                                whileTap={{ y: 3 }}
                            >
                                <Trophy size={isMobile ? 12 : 14} style={{ flexShrink: 0 }} />
                                {t('menu.rankingShort')}
                            </MotionClickable>
                            <MotionClickable
                                style={{ ...pixelButton(isMobile, 'ranking', settings.appearance), ...halfButton(isMobile) }}
                                onClick={onShowEndings}
                                whileHover={{ y: -2 }}
                                whileTap={{ y: 3 }}
                            >
                                <BookOpen size={isMobile ? 12 : 14} style={{ flexShrink: 0 }} />
                                {t('menu.endings')} {endingsSeen}/{ENDING_KEYS.length}
                            </MotionClickable>
                        </div>

                        <MotionClickable
                            style={pixelButton(isMobile, 'settings', settings.appearance)}
                            onClick={onShowSettings}
                            whileHover={{ y: -2 }}
                            whileTap={{ y: 3 }}
                        >
                            <SettingsIcon size={isMobile ? 13 : 15} style={{ flexShrink: 0 }} />
                            {t('menu.settings')}
                        </MotionClickable>
                    </div>
                )}
            </div>
        </div>
    );
};

export default MainPage;
