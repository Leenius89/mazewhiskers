import React, { useState } from 'react';
import { PawPrint, Tv } from 'lucide-react';
import { useTranslation } from '../i18n';
import { useAds } from '../platform/ads';
import { ENERGY, roomForReward, useEnergy } from '../platform/energy';
import { button, theme } from './theme';
import Pressable from './Pressable';
import NotifyButton from './NotifyButton';

interface EnergyBarProps {
    /** Shows the rewarded ad. Resolves true when it was watched through. */
    onWatch: () => Promise<boolean>;
    /** Over the title's city rather than on a panel: carries its own backing. */
    floating?: boolean;
}

const MotionButton = Pressable;

const clock = (ms: number): string => {
    const total = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

/**
 * Paw jellies left, when the next grows back, and — once there is room for
 * the whole reward — the ad the player may choose to watch for more.
 *
 * Says plainly that it is an ad and what it pays before anything is tapped,
 * and never opens by itself. Draws no ad button where ads cannot run (an old
 * Toss, a browser); while the ad is still loading the button keeps its place,
 * hidden, so nothing jumps under a thumb on its way to Retry.
 */
const EnergyBar: React.FC<EnergyBarProps> = ({ onWatch, floating = false }) => {
    const t = useTranslation();
    const { count, nextInMs } = useEnergy();
    const { supported, rewardedReady } = useAds();
    const [busy, setBusy] = useState(false);

    const empty = count === 0;
    const offer = supported && roomForReward(count);
    const waiting = !rewardedReady && !busy;
    const ink = floating ? '#F4EEE2' : theme.ink;
    const muted = floating ? 'rgba(244, 238, 226, 0.75)' : theme.inkMuted;

    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                width: '100%',
                ...(floating && {
                    padding: '8px 12px',
                    background: 'rgba(10, 12, 16, 0.86)',
                    border: '2px solid rgba(244, 238, 226, 0.18)',
                    boxSizing: 'border-box'
                })
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: ink }}>
                <span style={{ display: 'flex', gap: '3px' }} aria-label={`${count}/${ENERGY.MAX}`}>
                    {Array.from({ length: ENERGY.MAX }, (_, i) => (
                        <PawPrint
                            key={i}
                            size={15}
                            color={i < count ? '#F4A6B8' : muted}
                            fill={i < count ? '#F4A6B8' : 'none'}
                            style={{ opacity: i < count ? 1 : 0.6 }}
                        />
                    ))}
                </span>
                <span
                    style={{
                        fontFamily: "'Pretendard', sans-serif",
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        fontVariantNumeric: 'tabular-nums',
                        color: empty ? (floating ? '#FF8A80' : theme.bad) : muted,
                        marginLeft: 'auto',
                        whiteSpace: 'nowrap'
                    }}
                >
                    {empty && !floating ? `${t('energy.empty')} · ` : ''}
                    {nextInMs === null ? t('energy.full') : t('energy.next').replace('{t}', clock(nextInMs))}
                </span>
            </div>

            {/* Worth asking only while there is something to wait for. */}
            {nextInMs !== null && <NotifyButton kind="jelly" floating={floating} />}

            {offer && (
                <MotionButton
                    style={{
                        ...button(empty ? 'primary' : 'quiet', busy),
                        ...(floating && !empty && { color: ink, borderColor: 'rgba(244, 238, 226, 0.35)' }),
                        visibility: waiting ? 'hidden' : 'visible'
                    }}
                    onClick={() => {
                        if (busy) return;
                        setBusy(true);
                        void onWatch().finally(() => setBusy(false));
                    }}
                    whileHover={{ y: -1 }}
                    whileTap={{ y: 0 }}
                >
                    <Tv size={13} />
                    {t('energy.offer').replace('{n}', String(ENERGY.AD_REWARD))}
                </MotionButton>
            )}
        </div>
    );
};

export default EnergyBar;
