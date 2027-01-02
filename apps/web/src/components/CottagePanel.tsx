import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';

import { copy } from '../copy';
import styles from './CottagePanel.module.css';

export type CottagePanelId = 'neighbours' | 'timer' | 'chat';
export type CottagePanelState = 'open' | 'collapsed' | 'closed';

interface CottagePanelProps {
  id: CottagePanelId;
  title: string;
  icon: LucideIcon;
  state: CottagePanelState;
  mobileActive: boolean;
  onCollapse: () => void;
  onClose: () => void;
  children: ReactNode;
}

export function CottagePanel({
  id,
  title,
  icon: Icon,
  state,
  mobileActive,
  onCollapse,
  onClose,
  children,
}: CottagePanelProps) {
  const isCollapsed = state === 'collapsed';

  return (
    <section
      aria-label={title}
      className={`${styles.panel} ${styles[id]}`}
      data-collapsed={isCollapsed}
      data-mobile-active={mobileActive}
      data-panel={id}
      data-state={state}
    >
      <header className={styles.header}>
        <Icon aria-hidden="true" className={styles.icon} size={16} />
        <h2 className={styles.title}>{title}</h2>
        <button
          aria-label={
            isCollapsed ? copy.cottage.expandPanel(title) : copy.cottage.collapsePanel(title)
          }
          className={styles.headerButton}
          onClick={onCollapse}
          type="button"
        >
          {isCollapsed ? (
            <ChevronUp aria-hidden="true" size={15} />
          ) : (
            <ChevronDown aria-hidden="true" size={15} />
          )}
        </button>
        <button
          aria-label={copy.cottage.closePanel(title)}
          className={styles.headerButton}
          onClick={onClose}
          type="button"
        >
          <X aria-hidden="true" size={15} />
        </button>
      </header>
      {!isCollapsed && <div className={styles.body}>{children}</div>}
    </section>
  );
}
