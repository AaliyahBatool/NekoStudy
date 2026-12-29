import styles from './NoticeBanner.module.css';

export function NoticeBanner({ message }: { message: string }) {
  return (
    <div className={styles.banner} role="status">
      <p>{message}</p>
    </div>
  );
}
