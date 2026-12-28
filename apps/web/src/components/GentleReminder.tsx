import nekoAvatar from '../assets/neko-avatar.png';
import { copy } from '../copy';
import styles from './GentleReminder.module.css';

export function GentleReminder() {
  return (
    <aside className={styles.card}>
      <img className={styles.avatar} src={nekoAvatar} alt={copy.home.reminder.avatarAlt} />
      <div className={styles.body}>
        <p className={styles.eyebrow}>{copy.home.reminder.eyebrow}</p>
        <p className={styles.quote}>{copy.home.reminder.text}</p>
      </div>
    </aside>
  );
}
