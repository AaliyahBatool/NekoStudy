import vineLeft from '../assets/art/vine-left.png';
import vineRight from '../assets/art/vine-right.png';
import leafOne from '../assets/art/leaf-1.png';
import leafTwo from '../assets/art/leaf-2.png';
import leafThree from '../assets/art/leaf-3.png';
import styles from './LeafDecor.module.css';

const driftingLeaves = [leafOne, leafTwo, leafThree, leafOne];

export function LeafDecor({ variant = 'home' }: { variant?: 'home' | 'cottage' }) {
  return (
    <div aria-hidden="true" className={styles.decor}>
      <img className={`${styles.vine} ${styles.left}`} src={vineLeft} alt="" />
      <img className={`${styles.vine} ${styles.right}`} src={vineRight} alt="" />
      {variant === 'cottage' && (
        <div className={styles.driftingLeaves}>
          {driftingLeaves.map((leaf, index) => (
            <img
              className={`${styles.driftingLeaf} ${styles[`leaf${index + 1}`]}`}
              key={`${leaf}-${index}`}
              src={leaf}
              alt=""
            />
          ))}
        </div>
      )}
    </div>
  );
}
