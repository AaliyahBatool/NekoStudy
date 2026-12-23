import { Link } from 'react-router-dom';
import { copy, text } from '../copy';
import type { CottageRoom } from '../lib/api-client';
import styles from './CottageCard.module.css';

export function CottageCard({ room }: { room: CottageRoom }) {
  return (
    <Link className={styles.card} to={`/rooms/${room.id}`}>
      <img className={styles.thumbnail} src={room.scene.thumbnailUrl} alt="" loading="lazy" />
      <span className={styles.details}>
        <span className={styles.name}>{room.name}</span>
        <span className={styles.memberCount}>{text.cottageMemberCount(room.memberCount)}</span>
        {room.closedAt && (
          <span className={styles.closedBadge}>{copy.home.closedCottageBadge}</span>
        )}
      </span>
    </Link>
  );
}
