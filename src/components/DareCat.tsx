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
    /** Shown, but not to be taken: no paw jelly left to pay for the run. */
    locked?: boolean;
}

const PURPLE = DIFFICULTIES.nightmare.color;

/** When each part of the cat turns up, in seconds after the results do. */
const AT = { eyes: 0.7, cat: 2.2, words: 2.7 };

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
        // Open, hold, blink, hold, blink: something in the dark has noticed you.
        animate={{ opacity: [0, 1, 1, 1, 1, 1, 1], scaleY: [0, 1, 1, 0.08, 1, 0.08, 1] }}
        transition={{ delay: AT.eyes, duration: 1.4, times: [0, 0.2, 0.55, 0.62, 0.72, 0.8, 0.9] }}
    />
);

/**
 * The nightmare dare, from the cat that chases you: first only its eyes,
 * blinking in the dark, then the rest of it, Cheshire-fashion, and then what
 * it has to say.
 */
const DareCat: React.FC<DareCatProps> = ({ onAccept, onDecline, locked = false }) => {
    const t = useTranslation();
    const [speaking, setSpeaking] = useState(false);

    useEffect(() => {
        const timer = window.setTimeout(() => setSpeaking(true), AT.words * 1000);
        return () => window.clearTimeout(timer);
    }, []);

    return (
        <motion.div
            style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                padding: '12px',
                border: `2px solid ${PURPLE}`,
                background: 'radial-gradient(circle at 22% 45%, #1B0F2A 0%, #07050B 70%)',
                overflow: 'hidden'
            }}
            initial={{ opacity: 0, borderColor: 'rgba(160, 108, 213, 0)' }}
            animate={{ opacity: 1, borderColor: PURPLE }}
            transition={{ opacity: { delay: 0.3, duration: 0.4 }, borderColor: { delay: AT.cat, duration: 0.6 } }}
        >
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
                    initial={{ opacity: 0, x: -6 }}
                    animate={speaking ? { opacity: 1, x: 0 } : { opacity: 0, x: -6 }}
                    transition={{ duration: 0.35 }}
                >
                    {t('dare.line')}
                    <span style={{ display: 'block', fontSize: '0.72rem', color: PURPLE }}>{t('dare.speaker')}</span>
                </motion.p>
            </div>

            {speaking && (
                <motion.div
                    style={buttonRow}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3, delay: 0.15 }}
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
            )}
        </motion.div>
    );
};

export default DareCat;
