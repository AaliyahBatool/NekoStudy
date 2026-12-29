import { useId, useState } from 'react';
import { House, Plus, RotateCw } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { MAX_OWNED_ROOMS } from '@nekostudy/shared';

import { AppHeader } from '../components/AppHeader';
import { CottageCard } from '../components/CottageCard';
import { CreateCottageModal } from '../components/CreateCottageModal';
import { GentleReminder } from '../components/GentleReminder';
import { Hero } from '../components/Hero';
import { NoticeBanner } from '../components/NoticeBanner';
import { SceneCard } from '../components/SceneCard';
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
  const limitMessageId = useId();

  const scenes = useScenes();
  const { rooms, ownedRooms, joinedRooms, defaultCottage } = useMyCottages();

  const limitReached = ownedRooms.length >= MAX_OWNED_ROOMS;
  const canCreate = !limitReached && scenes.isSuccess && scenes.data.length > 0;

  function openCreateModal(sceneId?: string) {
    setInitialSceneId(sceneId);
    setIsCreateModalOpen(true);
  }

  return (
    <div className={styles.page}>
      <AppHeader />

      <main>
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
                <RotateCw aria-hidden="true" size={14} />
                {copy.home.retry}
              </button>
            </div>
          )}

          <section aria-labelledby="my-cottages-title" className={styles.section}>
            <div className={styles.sectionHeading}>
              <div>
                <p className={styles.eyebrow}>{copy.home.eyebrow.spaces}</p>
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
                  <Plus aria-hidden="true" size={18} />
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
                  <House size={20} />
                </span>
                <div>
                  <p className={styles.emptyTitle}>{copy.home.noRooms}</p>
                  <p className={styles.emptyHint}>{copy.home.startHere}</p>
                </div>
              </div>
            )}
          </section>

          <section
            aria-labelledby="window-views-title"
            className={`${styles.section} ${styles.anchored}`}
            id="window-views"
          >
            <div className={styles.sectionHeading}>
              <div>
                <p className={styles.eyebrow}>{copy.home.eyebrow.setMood}</p>
                <h2 className={styles.sectionTitle} id="window-views-title">
                  {copy.home.chooseScene}
                </h2>
                <p className={styles.sectionSubtitle}>{copy.home.chooseSceneDescription}</p>
              </div>
              {scenes.isSuccess && (
                <span className={styles.sceneCount}>
                  {copy.home.sceneCount(scenes.data.length)}
                </span>
              )}
            </div>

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
                  <RotateCw aria-hidden="true" size={14} />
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
              <div className={styles.sceneGrid}>
                {scenes.data.map((scene) => (
                  <SceneCard key={scene.id} onSelect={openCreateModal} scene={scene} />
                ))}
              </div>
            )}
          </section>

          <div className={styles.twoColumn}>
            <section aria-labelledby="joined-cottages-title" className={styles.joinedPanel}>
              <p className={styles.eyebrow}>{copy.home.eyebrow.together}</p>
              <h2 className={styles.sectionTitle} id="joined-cottages-title">
                {copy.home.joinedRooms}
              </h2>

              {rooms.isSuccess && joinedRooms.length > 0 && (
                <div className={styles.joinedList}>
                  {joinedRooms.map((room) => (
                    <CottageCard key={room.id} room={room} />
                  ))}
                </div>
              )}

              {rooms.isSuccess && joinedRooms.length === 0 && (
                <p className={styles.joinedEmpty}>{copy.home.noJoinedRooms}</p>
              )}
            </section>

            <GentleReminder />
          </div>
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
