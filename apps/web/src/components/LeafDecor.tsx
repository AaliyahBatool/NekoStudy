import vineLeft from '../assets/art/vine-left.png';
import leafTwo from '../assets/art/leaf-2.png';
import styles from './LeafDecor.module.css';

export function LeafDecor({ variant }: { variant: 'home' | 'cottage' }) {
  const isHome = variant === 'home';

  return (
    <div aria-hidden="true" className={`${styles.decor} ${isHome ? styles.home : styles.cottage}`}>
      <img className={styles.vine} src={isHome ? vineLeft : leafTwo} alt="" />

      <img className={styles.stem} src={vineLeft} alt="" />

      {!isHome && (
        <>
          <span className={`${styles.drift} ${styles.driftOne}`} />
          <span className={`${styles.drift} ${styles.driftTwo}`} />
          <span className={`${styles.drift} ${styles.driftThree}`} />
          <span className={`${styles.drift} ${styles.driftFour}`} />
        </>
      )}
    </div>
  );
}
