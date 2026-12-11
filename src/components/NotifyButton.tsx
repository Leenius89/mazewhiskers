import React, { useState } from 'react';
import { Bell } from 'lucide-react';
import { canAsk, subscribe, subscribed, type AlertKind } from '../platform/alerts';
import { useTranslation } from '../i18n';
import Pressable from './Pressable';
import { theme } from './theme';

interface NotifyButtonProps {
    kind: AlertKind;
    /** Light ink, for the title's dark backing rather than a panel. */
    floating?: boolean;
}

/**
 * A quiet line that opens Toss's own consent sheet for one alert.
 *
 * Drawn only inside Toss, and only until the player has said yes; a no
 * leaves it where it was, since the sheet can be asked for again.
 */
const NotifyButton: React.FC<NotifyButtonProps> = ({ kind, floating = false }) => {
    const t = useTranslation();
    const [done, setDone] = useState(() => subscribed(kind));
    const [busy, setBusy] = useState(false);

    if (done || !canAsk()) return null;

    const ink = floating ? 'rgba(244, 238, 226, 0.85)' : theme.inkMuted;

    return (
        <Pressable
            style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                padding: '8px 10px',
                background: 'transparent',
                border: 'none',
                color: ink,
                fontFamily: "'Pretendard', sans-serif",
                fontSize: '0.78rem',
                fontWeight: 600,
                textDecoration: 'underline',
                textUnderlineOffset: '3px',
                cursor: busy ? 'default' : 'pointer',
                opacity: busy ? 0.6 : 1
            }}
            onClick={() => {
                if (busy) return;
                setBusy(true);
                void subscribe(kind)
                    .then((result) => setDone(result === 'agreed'))
                    .finally(() => setBusy(false));
            }}
        >
            <Bell size={12} />
            {t(`alert.${kind}`)}
        </Pressable>
    );
};

export default NotifyButton;
