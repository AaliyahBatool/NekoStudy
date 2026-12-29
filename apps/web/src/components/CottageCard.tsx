import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';

import { copy, text } from '../copy';
import type { CottageRoom } from '../lib/api-client';
import styles from './CottageCard.module.css';

interface CottageCardProps {
  room: CottageRoom;
  tinted?: boolean;
}

export function CottageCard({ room, tinted = false }: CottageCardProps) {
  return (
    <Link
      className={tinted ? `${styles.card} ${styles.tinted}` : styles.card}
      to={`/rooms/${room.id}`}
    >
      <img className={styles.thumbnail} src={room.scene.thumbnailUrl} alt="" loading="lazy" />
      <span className={styles.details}>
        <span className={styles.name}>{room.name}</span>
        <span className={styles.meta}>
          <span className={styles.memberCount}>{text.cottageMemberCount(room.memberCount)}</span>
          {room.closedAt && (
            <span className={styles.closedBadge}>{copy.home.closedCottageBadge}</span>
          )}
        </span>
      </span>
      <span aria-hidden="true" className={styles.arrow}>
        <ArrowUpRight size={18} />
      </span>
    </Link>
  );
}
