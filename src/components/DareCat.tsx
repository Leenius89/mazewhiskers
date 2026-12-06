import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Moon } from 'lucide-react';
import { DIFFICULTIES } from '../game/core/difficulty';
import { useTranslation } from '../i18n';
import Pressable from './Pressable';
import { button, buttonRow } from './theme';

interface DareCatProps {
    onAccept: () => void;
    onDecline: () => void;
    /** Shown, but not to be taken (Toss: no paw jelly left to pay for the run). */
    locked?: boolean;
}

const PURPLE = DIFFICULTIES.nightmare.color;

/** When each part turns up, in seconds after the results do. */
const AT = { open: 0.4, eyes: 0.95, cat: 1.8, buttons: 2.1 };

/**
 * One of the black cat's eyes, where the sprite draws it: three texels wide,
 * one high, the middle one the slit (enemy1.png is a 20×20 grid).
 */
const Eye: React.FC<{ left: string }> = ({ left }) => (
    <motion.span
        style={{
            position: 'absolute',
            left,
            top: '35%',
            width: '15%',
            height: '10%',
            background: 'linear-gradient(90deg, #FFD36B 33%, #120A1C 33% 66%, #FFD36B 66%)',
            boxShadow: '0 0 10px 3px rgba(255, 196, 80, 0.75)',
            transformOrigin: '50% 50%'
        }}
        initial={{ opacity: 0, scaleY: 0 }}
        // Open slowly, look, blink twice: something in the dark has noticed you.
        animate={{ opacity: [0, 1, 1, 1, 1, 1, 1], scaleY: [0, 1, 1, 0.08, 1, 0.08, 1] }}
        transition={{ delay: AT.eyes, duration: 1.5, times: [0, 0.25, 0.55, 0.62, 0.72, 0.8, 0.9] }}
    />
);

/**
 * The nightmare dare, from the cat that chases you.
 *
 * Nothing is there at first: the box opens out of the results, dark, and a
 * pair of eyes opens in it as the line is spoken. The rest of the cat comes
 * out of the dark after, Cheshire-fashion, and then the choice.
 */
const DareCat: React.FC<DareCatProps> = ({ onAccept, onDecline, locked = false }) => {
    const t = useTranslation();
    const [stage, setStage] = useState<'dark' | 'speaking' | 'asking'>('dark');

    useEffect(() => {
        const speak = window.setTimeout(() => setStage('speaking'), AT.eyes * 1000);
        const ask = window.setTimeout(() => setStage('asking'), AT.buttons * 1000);
        return () => {
            window.clearTimeout(speak);
            window.clearTimeout(ask);
        };
    }, []);

    return (
        <motion.div
            style={{
                overflow: 'hidden',
                border: `2px solid ${PURPLE}`,
                background: 'radial-gradient(circle at 22% 45%, #1B0F2A 0%, #07050B 70%)'
            }}
            // Opens out of the results like a door left ajar.
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            transition={{ delay: AT.open, duration: 0.5, ease: [0.3, 0, 0.2, 1] }}
        >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{ position: 'relative', width: '84px', height: '84px', flexShrink: 0 }}>
                        <motion.div
                            style={{ width: '100%', height: '100%' }}
                            initial={{ opacity: 0, filter: 'blur(4px)' }}
                            animate={{ opacity: 1, filter: 'blur(0px)' }}
                            transition={{ delay: AT.cat, duration: 0.9, ease: 'easeOut' }}
                        >
                            <img
                                src="sources/enemy1.png"
                                alt=""
                                style={{ width: '100%', height: '100%', imageRendering: 'pixelated', display: 'block' }}
                            />
                        </motion.div>
                        <Eye left="60%" />
                        <Eye left="80%" />
                    </div>

                    <motion.p
                        style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.5, color: '#EDE6F5' }}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: stage === 'dark' ? 0 : 1 }}
                        transition={{ duration: 0.4 }}
                    >
                        {t('dare.line')}
                        <span style={{ display: 'block', fontSize: '0.72rem', color: PURPLE }}>{t('dare.speaker')}</span>
                    </motion.p>
                </div>

                {/* Kept in the layout from the start, so the box opens to its
                    full height once and nothing jumps when the choice arrives. */}
                <motion.div
                    style={{ ...buttonRow, visibility: stage === 'asking' ? 'visible' : 'hidden' }}
                    initial={{ opacity: 0, y: 6 }}
                    animate={stage === 'asking' ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
                    transition={{ duration: 0.3 }}
                >
                    <Pressable
                        style={{ ...button('primary', locked), background: PURPLE, borderColor: PURPLE }}
                        onClick={onAccept}
                        whileHover={{ y: -1 }}
                        whileTap={{ y: 0 }}
                    >
                        <Moon size={13} />
                        {t('dare.yes')}
                    </Pressable>
                    <Pressable
                        style={{ ...button('quiet'), color: '#B9AFC8', borderColor: 'rgba(160, 108, 213, 0.4)' }}
                        onClick={onDecline}
                        whileHover={{ y: -1 }}
                        whileTap={{ y: 0 }}
                    >
                        {t('dare.no')}
                    </Pressable>
                </motion.div>
            </div>
        </motion.div>
    );
};

export default DareCat;
