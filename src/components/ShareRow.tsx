import React from 'react';
import { Share2 } from 'lucide-react';
import { useTranslation } from '../i18n';
import type { RunOutcome } from '../platform/score';
import { inToss, shareGame } from '../platform/toss';
import NotifyButton from './NotifyButton';
import Pressable from './Pressable';
import { button } from './theme';

/**
 * Under a result: send it to a friend, and after today's city, ask to be
 * told when tomorrow's opens. Nothing here outside Toss.
 */
const ShareRow: React.FC<{ outcome: RunOutcome | null }> = ({ outcome }) => {
    const t = useTranslation();
    if (!inToss()) return null;

    const total = outcome?.breakdown.total ?? 0;
    const message = total > 0 ? t('share.score').replace('{n}', total.toLocaleString()) : t('share.plain');

    return (
        <>
            <Pressable
                style={button('quiet')}
                onClick={() => void shareGame(message)}
                whileHover={{ y: -1 }}
                whileTap={{ y: 0 }}
            >
                <Share2 size={13} />
                {t('share.button')}
            </Pressable>
            {outcome?.daily && <NotifyButton kind="daily" />}
        </>
    );
};

export default ShareRow;
