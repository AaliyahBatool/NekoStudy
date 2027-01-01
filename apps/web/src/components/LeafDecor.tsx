import styles from './LeafDecor.module.css';

export function LeafDecor() {
  return (
    <div aria-hidden="true" className={styles.decor}>
      <svg className={`${styles.cluster} ${styles.left}`} viewBox="0 0 150 170" fill="none">
        <path d="M8 158C54 132 64 89 82 17M39 129C27 100 16 87 5 79M61 94C89 81 103 60 110 42M49 115C78 112 103 121 119 140" />
        <path d="M6 78C15 68 34 70 42 93C27 101 13 96 6 78ZM109 40C100 23 109 9 130 4C136 20 128 34 109 40ZM119 139C127 121 145 122 150 139C142 156 128 156 119 139ZM80 20C65 12 66 1 79 0C92 4 93 16 80 20Z" />
      </svg>
      <svg className={`${styles.cluster} ${styles.right}`} viewBox="0 0 150 170" fill="none">
        <path d="M144 162C99 133 89 91 68 19M111 131C124 103 136 89 147 82M91 95C64 84 49 63 42 44M102 117C75 114 49 124 32 142" />
        <path d="M146 81C136 71 118 72 109 95C124 103 138 99 146 81ZM43 42C52 26 43 12 22 6C16 22 24 36 43 42ZM33 141C25 124 7 124 2 141C10 158 24 158 33 141ZM70 21C85 13 84 2 71 1C58 5 57 17 70 21Z" />
      </svg>
    </div>
  );
}
