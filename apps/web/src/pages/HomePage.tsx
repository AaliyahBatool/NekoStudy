import { useId, useState } from 'react';
import { House, Leaf, Plus, RotateCw } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { MAX_OWNED_ROOMS } from '@nekostudy/shared';

import { AppHeader } from '../components/AppHeader';
import { CalendarWidget } from '../components/CalendarWidget';
import { CottageCard } from '../components/CottageCard';
import { CreateCottageModal } from '../components/CreateCottageModal';
import { LeafDecor } from '../components/LeafDecor';
import { NoticeBanner } from '../components/NoticeBanner';
import { SceneCard } from '../components/SceneCard';
import { copy, text } from '../copy';
import { useAuth } from '../features/auth/use-auth';
import { useMyCottages } from '../features/rooms/use-my-cottages';
import { useScenes } from '../features/scenes/use-scenes';
import { heroGreeting } from '../lib/hero-greeting';
import heroBg from '../assets/hero-bg.jpg';
import catCorner from '../assets/art/cat-corner.png.png';
import styles from './HomePage.module.css';

const SKELETON_CARDS = Array.from({ length: 6 }, (_, index) => index);

export function HomePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const auth = useAuth();
  const navigationState = location.state as { notice?: unknown } | null;
  const notice = typeof navigationState?.notice === 'string' ? navigationState.notice : null;
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [initialSceneId, setInitialSceneId] = useState<string | undefined>();
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [showAllScenes, setShowAllScenes] = useState(false);
  const limitMessageId = useId();

  const scenes = useScenes();
  const { rooms, ownedRooms, joinedRooms, defaultCottage } = useMyCottages();

  const limitReached = ownedRooms.length >= MAX_OWNED_ROOMS;
  const canCreate = !limitReached && scenes.isSuccess && scenes.data.length > 0;
  const categories = scenes.isSuccess
    ? [...new Set(scenes.data.map((scene) => scene.category))]
    : [];
  const filteredScenes =
    scenes.isSuccess && selectedCategory
      ? scenes.data.filter((scene) => scene.category === selectedCategory)
      : (scenes.data ?? []);
  const firstName = auth.data?.user.displayName.trim().split(/\s+/)[0] ?? '';

  function openCreateModal(sceneId?: string) {
    setInitialSceneId(sceneId);
    setIsCreateModalOpen(true);
  }

  return (
    <div className={styles.page}>
      <AppHeader />

      <main className={styles.main}>
        <div aria-hidden="true" className={styles.topbar} />

        <div className={styles.heroFrame}>
          <LeafDecor variant="home" />
          <section aria-labelledby="hero-title" className={styles.hero}>
            <img aria-hidden="true" className={styles.heroImage} src={heroBg} alt="" />
            <div aria-hidden="true" className={styles.heroScrim} />
            <div className={styles.heroContent}>
              <div className={styles.heroCopy}>
                <p className={styles.greeting}>{heroGreeting()}</p>
                <h1 className={styles.heroTitle} id="hero-title">
                  {firstName ? `${firstName}!` : copy.home.greeting}
                </h1>
                <p className={styles.heroSubtitle}>{copy.home.heroSubtitle}</p>
                {defaultCottage && (
                  <Link className={styles.continueLink} to={`/rooms/${defaultCottage.id}`}>
                    {copy.home.openCottage}
                  </Link>
                )}
              </div>
              <img aria-hidden="true" className={styles.catCorner} src={catCorner} alt="" />
            </div>
          </section>
        </div>

        <div className={styles.content}>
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

          <div className={styles.dashboardRow}>
            <div className={styles.cottagesPanel}>
              <section
                aria-labelledby="my-cottages-title"
                className={styles.cottageSection}
                id="cottages"
              >
                <div className={styles.sectionHeading}>
                  <div className={styles.headingTitle}>
                    <House aria-hidden="true" className={styles.sectionIcon} size={18} />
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
                      <Plus aria-hidden="true" size={16} />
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
                      <CottageCard
                        key={room.id}
                        room={room}
                        tinted={room.id === defaultCottage?.id}
                      />
                    ))}
                  </div>
                )}

                {rooms.isSuccess && ownedRooms.length === 0 && (
                  <div className={styles.emptyState}>
                    <span aria-hidden="true" className={styles.emptyIcon}>
                      <House size={18} />
                    </span>
                    <div>
                      <p className={styles.emptyTitle}>{copy.home.noRooms}</p>
                      <p className={styles.emptyHint}>{copy.home.startHere}</p>
                    </div>
                  </div>
                )}
              </section>

              <div aria-hidden="true" className={styles.divider} />

              <section aria-labelledby="joined-cottages-title" className={styles.joinedSection}>
                <h2 className={styles.joinedTitle} id="joined-cottages-title">
                  {copy.home.joinedRooms}
                </h2>
                {rooms.isSuccess && joinedRooms.length > 0 && (
                  <div className={styles.cottageGrid}>
                    {joinedRooms.map((room) => (
                      <CottageCard key={room.id} room={room} />
                    ))}
                  </div>
                )}
                {rooms.isSuccess && joinedRooms.length === 0 && (
                  <p className={styles.joinedEmpty}>{copy.home.noJoinedRooms}</p>
                )}
              </section>
            </div>

            <CalendarWidget />
          </div>

          <section
            aria-labelledby="window-views-title"
            className={`${styles.viewsPanel} ${styles.anchored}`}
            id="window-views"
          >
            <div className={styles.sectionHeading}>
              <div className={styles.headingTitle}>
                <Leaf aria-hidden="true" className={styles.sectionIcon} size={18} />
                <h2 className={styles.sectionTitle} id="window-views-title">
                  {copy.home.chooseScene}
                </h2>
              </div>
              {scenes.isSuccess && (
                <span className={styles.sceneCount}>
                  {copy.home.sceneCount(scenes.data.length)}
                </span>
              )}
            </div>

            <div className={styles.filterRow}>
              {scenes.isSuccess && scenes.data.length > 0 && (
                <div aria-label={copy.home.filterViews} className={styles.filters} role="group">
                  <button
                    aria-pressed={selectedCategory === null}
                    className={
                      selectedCategory === null
                        ? `${styles.filter} ${styles.filterActive}`
                        : styles.filter
                    }
                    onClick={() => setSelectedCategory(null)}
                    type="button"
                  >
                    {copy.home.filterAll}
                  </button>
                  {categories.map((category) => (
                    <button
                      aria-pressed={selectedCategory === category}
                      className={
                        selectedCategory === category
                          ? `${styles.filter} ${styles.filterActive}`
                          : styles.filter
                      }
                      key={category}
                      onClick={() => setSelectedCategory(category)}
                      type="button"
                    >
                      {category.charAt(0).toUpperCase() + category.slice(1)}
                    </button>
                  ))}
                </div>
              )}
              {filteredScenes.length > 1 && (
                <button
                  aria-expanded={showAllScenes}
                  className={styles.viewAll}
                  onClick={() => setShowAllScenes((shown) => !shown)}
                  type="button"
                >
                  {showAllScenes ? copy.home.showLess : copy.home.viewAll}
                </button>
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
              <div
                className={
                  showAllScenes
                    ? styles.sceneGrid
                    : `${styles.sceneGrid} ${styles.sceneGridCollapsed}`
                }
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
