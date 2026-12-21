import { copy } from '../copy';
import { CopyField } from './CopyField';
import styles from './DoorKeyPanel.module.css';

interface DoorKeyPanelProps {
  inviteUrl: string;
  closedAt: string | null;
}

export function DoorKeyPanel({ inviteUrl, closedAt }: DoorKeyPanelProps) {
  const isClosed = Boolean(closedAt);

  return (
    <section className={styles.panel} aria-labelledby="door-key-title">
      <div className={styles.heading}>
        <div>
          <p className="eyebrow">{copy.home.doorKey}</p>
          <h2 id="door-key-title">{copy.home.shareDoorKey}</h2>
        </div>
      </div>

      <CopyField value={inviteUrl} />
      <p role="status">{isClosed ? copy.home.doorKeyClosed : copy.home.doorKeyOpen}</p>
    </section>
  );
}
