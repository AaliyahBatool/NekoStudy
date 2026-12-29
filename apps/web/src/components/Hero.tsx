import { ArrowRight, Sun } from 'lucide-react';
import { Link } from 'react-router-dom';

import heroBg from '../assets/hero-bg.jpg';
import { copy } from '../copy';
import styles from './Hero.module.css';

export function Hero({ cottageId }: { cottageId: string | null }) {
  return (
    <section aria-labelledby="hero-title" className={styles.hero}>
      <img className={styles.image} src={heroBg} alt={copy.home.heroImageAlt} />
      <div aria-hidden="true" className={styles.scrim} />

      <div className={styles.content}>
        <p className={styles.pill}>
          <Sun aria-hidden="true" size={14} />
          {copy.home.welcomeBack}
        </p>
        <h1 className={styles.title} id="hero-title">
          {copy.home.greeting}
        </h1>
        <p className={styles.subtitle}>{copy.home.subtitle}</p>
        {cottageId && (
          <div className={styles.actions}>
            <Link className={styles.button} to={`/rooms/${cottageId}`}>
              {copy.home.openCottage}
              <ArrowRight aria-hidden="true" size={18} />
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
