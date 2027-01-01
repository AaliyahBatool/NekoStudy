import { useId, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { MAX_OWNED_ROOMS } from '@nekostudy/shared';

import { AppHeader } from '../components/AppHeader';
import { CottageCard } from '../components/CottageCard';
import { CreateCottageModal } from '../components/CreateCottageModal';
import { Hero } from '../components/Hero';
import { NoticeBanner } from '../components/NoticeBanner';
import { SceneCard } from '../components/SceneCard';
import { CottageIcon, PlusIcon, RetryIcon, WindowViewsIcon } from '../components/icons';
import { copy, text } from '../copy';
import { useMyCottages } from '../features/rooms/use-my-cottages';
import { useScenes } from '../features/scenes/use-scenes';
import styles from './HomePage.module.css';

const SKELETON_CARDS = Array.from({ length: 6 }, (_, index) => index);

export function HomePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const navigationState = location.state as { notice?: unknown } | null;
  const notice = typeof navigationState?.notice === 'string' ? navigationState.notice : null;
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [initialSceneId, setInitialSceneId] = useState<string | undefined>();
  const [activeCategory, setActiveCategory] = useState<string>(copy.home.allCategories);
  const [showAllViews, setShowAllViews] = useState(false);
  const limitMessageId = useId();

  const scenes = useScenes();
  const { rooms, ownedRooms, joinedRooms, defaultCottage } = useMyCottages();
  const limitReached = ownedRooms.length >= MAX_OWNED_ROOMS;
  const canCreate = !limitReached && scenes.isSuccess && scenes.data.length > 0;
  const categories = useMemo(() => {
    const preferredOrder = copy.home.categoryOrder;

    return [...new Set(scenes.data?.map((scene) => scene.category) ?? [])].sort((a, b) => {
      const aIndex = preferredOrder.indexOf(a as (typeof preferredOrder)[number]);
      const bIndex = preferredOrder.indexOf(b as (typeof preferredOrder)[number]);

      if (aIndex === -1 && bIndex === -1) return a.localeCompare(b);
      if (aIndex === -1) return 1;
      if (bIndex === -1) return -1;
      return aIndex - bIndex;
    });
  }, [scenes.data]);
  const filteredScenes = (scenes.data ?? []).filter(
    (scene) => activeCategory === copy.home.allCategories || scene.category === activeCategory,
  );

  function openCreateModal(sceneId?: string) {
    setInitialSceneId(sceneId);
    setIsCreateModalOpen(true);
  }

  return (
    <div className={styles.page}>
      <AppHeader />
      <main className={styles.main}>
        <Hero cottageId={defaultCottage?.id ?? null} />
        <div className={styles.container}>
          {notice && <NoticeBanner message={notice} />}

          {rooms.isPending && (
            <p className={styles.status} role="status">
              {copy.home.loadingRooms}
            </p>
          )}
          {rooms.isError && (
            <div className={styles.errorPanel} role="alert">
              <p>{copy.home.roomsError}</p>
              <button
                className={styles.retryButton}
                onClick={() => void rooms.refetch()}
                type="button"
              >
                <RetryIcon width={14} height={14} />
                {copy.home.retry}
              </button>
            </div>
          )}

          <section
            aria-labelledby="my-cottages-title"
            className={`${styles.section} ${styles.cottageSection}`}
            id="cottages"
          >
            <div className={styles.sectionHeading}>
              <div className={styles.titleLine}>
                <CottageIcon className={styles.headingIcon} width={18} height={18} />
                <h2 className={styles.sectionTitle} id="my-cottages-title">
                  {copy.home.myRooms}
                </h2>
              </div>
              <div className={styles.createGroup}>
                <button
                  aria-describedby={limitReached ? limitMessageId : undefined}
                  className={styles.primaryButton}
                  disabled={!canCreate}
                  onClick={() => openCreateModal()}
                  type="button"
                >
                  <PlusIcon width={16} height={16} />
                  {text.createRoom}
                </button>
                {limitReached && (
                  <p className={styles.limitMessage} id={limitMessageId}>
                    {copy.home.roomLimitReached}
                  </p>
                )}
              </div>
            </div>

            {rooms.isSuccess && ownedRooms.length > 0 && (
              <div className={styles.cottageGrid}>
                {ownedRooms.map((room) => (
                  <CottageCard key={room.id} room={room} tinted={room.id === defaultCottage?.id} />
                ))}
              </div>
            )}
            {rooms.isSuccess && ownedRooms.length === 0 && (
              <div className={styles.emptyState}>
                <span aria-hidden="true" className={styles.emptyIcon}>
                  <CottageIcon width={18} height={18} />
                </span>
                <div>
                  <p className={styles.emptyTitle}>{copy.home.noRooms}</p>
                  <p className={styles.emptyHint}>{copy.home.startHere}</p>
                </div>
              </div>
            )}
          </section>

          {rooms.isSuccess && joinedRooms.length > 0 && (
            <section
              aria-labelledby="joined-cottages-title"
              className={`${styles.section} ${styles.joinedSection}`}
            >
              <div className={styles.joinedHeading}>
                <h3 className={styles.subsectionTitle} id="joined-cottages-title">
                  {copy.home.joinedRooms}
                </h3>
              </div>
              <div className={styles.cottageGrid}>
                {joinedRooms.map((room) => (
                  <CottageCard key={room.id} room={room} />
                ))}
              </div>
            </section>
          )}
          {rooms.isSuccess && joinedRooms.length === 0 && (
            <p aria-live="polite" className={styles.visuallyHidden} role="status">
              {copy.home.noJoinedRooms}
            </p>
          )}

          <section
            aria-labelledby="window-views-title"
            className={`${styles.section} ${styles.anchored}`}
            id="window-views"
          >
            <div className={styles.sectionHeading}>
              <div className={styles.titleLine}>
                <WindowViewsIcon className={styles.headingIcon} width={18} height={18} />
                <h2 className={styles.sectionTitle} id="window-views-title">
                  {copy.home.chooseScene}
                </h2>
              </div>
              {scenes.isSuccess && (
                <span className={styles.visuallyHidden}>
                  {copy.home.sceneCount(scenes.data.length)}
                </span>
              )}
            </div>

            {scenes.isSuccess && scenes.data.length > 0 && (
              <div className={styles.filterRow}>
                <div aria-label={copy.home.filterViews} className={styles.filters} role="group">
                  {[copy.home.allCategories, ...categories].map((category) => (
                    <button
                      aria-pressed={activeCategory === category}
                      className={
                        activeCategory === category
                          ? `${styles.filterChip} ${styles.filterActive}`
                          : styles.filterChip
                      }
                      key={category}
                      onClick={() => {
                        setActiveCategory(category);
                        setShowAllViews(false);
                      }}
                      type="button"
                    >
                      {category === copy.home.allCategories ? copy.home.allCategories : category}
                    </button>
                  ))}
                </div>
                {filteredScenes.length > 4 && (
                  <button
                    aria-expanded={showAllViews}
                    className={styles.viewAll}
                    onClick={() => setShowAllViews((shown) => !shown)}
                    type="button"
                  >
                    {showAllViews ? copy.home.viewFewer : copy.home.viewAll}
                  </button>
                )}
              </div>
            )}

            {scenes.isPending && (
              <div aria-live="polite" className={styles.sceneGrid}>
                {SKELETON_CARDS.map((index) => (
                  <div aria-hidden="true" className={styles.skeleton} key={index} />
                ))}
              </div>
            )}
            {scenes.isError && (
              <div className={styles.errorPanel} role="alert">
                <p>{copy.home.sceneError}</p>
                <button
                  className={styles.retryButton}
                  onClick={() => void scenes.refetch()}
                  type="button"
                >
                  <RetryIcon width={14} height={14} />
                  {copy.home.retry}
                </button>
              </div>
            )}
            {scenes.isSuccess && scenes.data.length === 0 && (
              <div className={styles.emptyState}>
                <p className={styles.emptyTitle}>{copy.home.emptyScenes}</p>
              </div>
            )}
            {scenes.isSuccess && scenes.data.length > 0 && (
              <div
                className={`${styles.sceneGrid} ${showAllViews ? '' : styles.sceneGridCollapsed}`}
              >
                {filteredScenes.map((scene) => (
                  <SceneCard key={scene.id} onSelect={openCreateModal} scene={scene} />
                ))}
              </div>
            )}
          </section>
        </div>
      </main>

      {isCreateModalOpen && (
        <CreateCottageModal
          scenes={scenes.data ?? []}
          initialSceneId={initialSceneId}
          onClose={() => setIsCreateModalOpen(false)}
          onCreated={(roomId) => {
            setIsCreateModalOpen(false);
            void navigate('/rooms/' + roomId);
          }}
        />
      )}
    </div>
  );
}
