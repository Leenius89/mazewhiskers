import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Film, Home, Moon, RotateCcw, Trophy } from 'lucide-react';
import { getSettings, setSettings } from '../settings';
import { DIFFICULTIES } from '../game/core/difficulty';
import { isStackEnabled } from '../game/systems/SpriteStack';
import { useTranslation } from '../i18n';
import ScoreSlip from './ScoreSlip';
import EnergyBar from './EnergyBar';
import { useEnergy } from '../platform/energy';
import type { RunOutcome } from '../platform/score';
import { formatClock } from '../platform/format';
import Pressable from './Pressable';
import {
    button,
    buttonRow,
    eyebrow,
    hazardEdge,
    headline,
    overlayBackdrop,
    overlayBackdropSoft,
    panel,
    statCell,
    statGrid,
    statHero,
    statHeroValue,
    statLabel,
    statValue,
    theme
} from './theme';

interface VictoryProps {
    onRetry: () => void;
    onMainMenu: () => void;
    onShowLeaderboard: () => void;
    /** Shows the chosen ad; resolves true when the milk is earned. */
    onWatchAd: () => Promise<boolean>;
    onShowCredits: () => void;
    timeMs: number;
    milkCount: number;
    fishCount: number;
    /** Scored and sent by the time this is shown; see App's `settle`. */
    outcome: RunOutcome | null;
}

const MotionButton = Pressable;

/** A clear this quick, on normal or hard, earns a dare to try it in the dark. */
const DARE_MS = 45_000;

const Victory: React.FC<VictoryProps> = ({
    onRetry,
    onMainMenu,
    onShowLeaderboard,
    onWatchAd,
    onShowCredits,
    timeMs,
    milkCount,
    fishCount,
    outcome
}) => {
    const t = useTranslation();
    // No jelly, no run: Retry waits for one to grow back or an ad.
    const broke = useEnergy().count < 1;

    const played = getSettings().difficulty;
    const [dared, setDared] = useState((played === 'normal' || played === 'hard') && timeMs <= DARE_MS);
    const acceptDare = () => {
        if (broke) return;
        setSettings({ difficulty: 'nightmare' });
        onRetry();
    };

    // In the stacked (3D) city the results are staged behind this (see
    // StackEnding): a lighter scrim, and the panel beside them on a wide screen,
    // under them on a narrow one, where the top of the screen is left clear.
    const stacked = isStackEnabled();
    const beside = stacked && window.innerWidth >= 960;
    const backdrop = !stacked
        ? overlayBackdrop
        : beside
          ? { ...overlayBackdropSoft, background: 'rgba(6, 8, 12, 0.3)', justifyContent: 'flex-end' }
          : { ...overlayBackdropSoft, background: 'linear-gradient(to bottom, rgba(6, 8, 12, 0.08) 30%, rgba(6, 8, 12, 0.72) 45%)' };
    const panelStyle = !stacked ? panel : { ...panel, margin: beside ? 'auto 6vw auto auto' : 'auto auto 0' };
    return (
        <div style={backdrop}>
            <motion.div
                style={panelStyle}
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.28, ease: 'easeOut' }}
            >
                <div style={hazardEdge} />

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <p style={eyebrow}>ARRIVED</p>
                    <h2 style={headline(theme.good)}>{t('win.title')}</h2>
                    <p style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.65, color: theme.inkMuted }}>
                        {t('win.body')}
                    </p>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={statHero}>
                        <span style={statLabel}>CLEAR TIME</span>
                        <span style={{ ...statHeroValue, color: theme.good }}>{formatClock(timeMs)}</span>
                    </div>
                    <div style={statGrid}>
                        <div style={statCell}>
                            <span style={statLabel}>🐟 FISH</span>
                            <span style={statValue}>{fishCount}</span>
                        </div>
                        <div style={statCell}>
                            <span style={statLabel}>🥛 MILK</span>
                            <span style={statValue}>{milkCount}</span>
                        </div>
                    </div>
                </div>

                <ScoreSlip outcome={outcome} color={theme.accent} />

                {dared && (
                    <div
                        style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px',
                            padding: '10px 12px',
                            border: `2px solid ${DIFFICULTIES.nightmare.color}`,
                            background: 'rgba(160, 108, 213, 0.12)'
                        }}
                    >
                        <p style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.5, color: theme.ink }}>
                            {t('dare.line')}
                            <span style={{ display: 'block', fontSize: '0.72rem', color: DIFFICULTIES.nightmare.color }}>
                                {t('dare.speaker')}
                            </span>
                        </p>
                        <div style={buttonRow}>
                            <MotionButton
                                style={{ ...button('primary', broke), background: DIFFICULTIES.nightmare.color }}
                                onClick={acceptDare}
                                whileHover={{ y: -1 }}
                                whileTap={{ y: 0 }}
                            >
                                <Moon size={13} />
                                {t('dare.yes')}
                            </MotionButton>
                            <MotionButton
                                style={button('quiet')}
                                onClick={() => setDared(false)}
                                whileHover={{ y: -1 }}
                                whileTap={{ y: 0 }}
                            >
                                {t('dare.no')}
                            </MotionButton>
                        </div>
                    </div>
                )}

                <EnergyBar onWatch={onWatchAd} />

                <div style={buttonRow}>
                    <MotionButton style={button('primary', broke)} onClick={onRetry} whileHover={{ y: -1 }} whileTap={{ y: 0 }}>
                        <RotateCcw size={13} />
                        {t('over.retry')}
                    </MotionButton>
                    <MotionButton
                        style={button('quiet')}
                        onClick={onShowLeaderboard}
                        whileHover={{ y: -1 }}
                        whileTap={{ y: 0 }}
                    >
                        <Trophy size={13} />
                        {t('over.ranking')}
                    </MotionButton>
                </div>

                <div style={buttonRow}>
                    <MotionButton
                        style={button('quiet')}
                        onClick={onShowCredits}
                        whileHover={{ y: -1 }}
                        whileTap={{ y: 0 }}
                    >
                        <Film size={13} />
                        {t('win.credits')}
                    </MotionButton>
                    <MotionButton
                        style={button('quiet')}
                        onClick={onMainMenu}
                        whileHover={{ y: -1 }}
                        whileTap={{ y: 0 }}
                    >
                        <Home size={13} />
                        {t('win.menu')}
                    </MotionButton>
                </div>
            </motion.div>
        </div>
    );
};

export default Victory;
