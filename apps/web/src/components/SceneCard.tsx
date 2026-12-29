import { ArrowUpRight } from 'lucide-react';

import { copy } from '../copy';
import type { Scene } from '../lib/api-client';
import styles from './SceneCard.module.css';

interface SceneCardProps {
  scene: Scene;
  onSelect: (sceneId: string) => void;
}

export function SceneCard({ scene, onSelect }: SceneCardProps) {
  return (
    <button
      aria-label={copy.home.createWithView(scene.name)}
      className={styles.card}
      onClick={() => onSelect(scene.id)}
      type="button"
    >
      <span className={styles.thumbnailWrap}>
        <img className={styles.thumbnail} src={scene.thumbnailUrl} alt="" loading="lazy" />
        <span className={styles.category}>{scene.category}</span>
      </span>
      <span className={styles.footer}>
        <span className={styles.name}>{scene.name}</span>
        <span aria-hidden="true" className={styles.arrow}>
          <ArrowUpRight size={18} />
        </span>
      </span>
    </button>
  );
}
