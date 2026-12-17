import { useState } from 'react';
import { Activity, ArrowUpRight, House, LogOut, PanelsTopLeft } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { copy, text } from '../copy';
import { useLogout } from '../features/auth/use-auth';
import { useScenes } from '../features/scenes/use-scenes';
import { getHealth } from '../lib/api-client';
import { CottageCard } from '../components/CottageCard';
import { CreateCottageModal } from '../components/CreateCottageModal';
import { useRooms } from '../features/rooms/use-rooms';
import styles from './HomePage.module.css';

const MAX_OWNED_COTTAGES = 5;

export function HomePage() {
  const navigate = useNavigate();
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [initialSceneId, setInitialSceneId] = useState<string | undefined>();
  const location = useLocation();
  const navigationState = location.state as { notice?: unknown } | null;
  const notice = typeof navigationState?.notice === 'string' ? navigationState.notice : null;
  const logoutMutation = useLogout();

  const scenes = useScenes();
  const health = useQuery({
    queryKey: ['health'],
    queryFn: getHealth,
    refetchInterval: 30_000,
    retry: 1,
  });

  const rooms = useRooms();
  const ownedRooms = rooms.data?.rooms.filter((room) => room.isOwner) ?? [];
  const joinedRooms = rooms.data?.rooms.filter((room) => !room.isOwner) ?? [];

  function handleLogout() {
    logoutMutation.mutate(undefined, {
      onSuccess: () => {
        void navigate('/login', { replace: true });
      },
    });
  }

  function openCreateModal(sceneId?: string) {
    setInitialSceneId(sceneId);
    setIsCreateModalOpen(true);
  }

  const servicesConnected =
    health.data?.status === 'ok' &&
    health.data.database === 'connected' &&
    health.data.redis === 'connected';

  return (
    <main className="page">
      <header className="topbar">
        <Link className="brand" to="/" aria-label={copy.brand.name}>
          <span className="brand-mark">
            <House size={19} strokeWidth={2.2} />
          </span>
          <span>{copy.brand.name}</span>
        </Link>

        <div className="topbar-actions">
          <div
            className="service-status"
            title={
              servicesConnected
                ? copy.status.connected
                : health.isLoading
                  ? copy.status.checking
                  : copy.status.unavailable
            }
            role="status"
            aria-live="polite"
          >
            <span className={`status-dot ${servicesConnected ? 'is-online' : 'is-offline'}`} />
            <span>
              {health.isLoading
                ? copy.status.checking
                : servicesConnected
                  ? copy.status.connected
                  : copy.status.unavailable}
            </span>
          </div>

          <button
            className="text-button sign-out-button"
            disabled={logoutMutation.isPending}
            onClick={handleLogout}
            type="button"
          >
            <LogOut size={15} />
            {logoutMutation.isPending ? copy.auth.loggingOut : copy.auth.logoutButton}
          </button>
        </div>
      </header>
      {logoutMutation.isError && (
        <p className="auth-error" role="alert">
          {copy.auth.logoutError}
        </p>
      )}

      {notice && (
        <div className="feedback-card" role="status">
          <p>{notice}</p>
        </div>
      )}

      {rooms.isPending && <p role="status">{copy.home.loadingRooms}</p>}

      {rooms.isError && (
        <div className="feedback-card" role="alert">
          <p>{copy.home.roomsError}</p>
          <button className="text-button" onClick={() => void rooms.refetch()} type="button">
            {copy.home.retry}
            <ArrowUpRight size={15} />
          </button>
        </div>
      )}

      <section className="welcome">
        <div>
          <p className="eyebrow">{copy.home.eyebrow.studySpace}</p>
          <h1>{copy.home.greeting}</h1>
          <p className="welcome-subtitle">{copy.home.subtitle}</p>
        </div>
        <div className="welcome-decoration" aria-hidden="true">
          <span>☁</span>
          <span>✳</span>
        </div>
      </section>

      <section className="section">
        <div className="section-heading">
          <div>
            <p className="eyebrow">{copy.home.eyebrow.spaces}</p>
            <h2>{copy.home.myRooms}</h2>
          </div>
          <button
            className="text-button"
            disabled={
              ownedRooms.length >= MAX_OWNED_COTTAGES ||
              !scenes.isSuccess ||
              scenes.data.length === 0
            }
            onClick={() => openCreateModal()}
            type="button"
          >
            {text.createRoom}
          </button>
        </div>

        {rooms.isSuccess && ownedRooms.length > 0 ? (
          <div className={styles.cottageGrid}>
            {ownedRooms.map((room) => (
              <CottageCard key={room.id} room={room} />
            ))}
          </div>
        ) : rooms.isSuccess ? (
          <div className="empty-card">
            <span className="empty-icon">
              <House size={22} />
            </span>
            <p>{copy.home.noRooms}</p>
          </div>
        ) : null}
      </section>

      <section className="section">
        <div className="section-heading">
          <div>
            <p className="eyebrow">{copy.home.eyebrow.together}</p>
            <h2>{copy.home.joinedRooms}</h2>
          </div>
        </div>

        {rooms.isSuccess && joinedRooms.length > 0 ? (
          <div className={styles.cottageGrid}>
            {joinedRooms.map((room) => (
              <CottageCard key={room.id} room={room} />
            ))}
          </div>
        ) : rooms.isSuccess ? (
          <div className="empty-card">
            <span className="empty-icon">
              <PanelsTopLeft size={22} />
            </span>
            <p>{copy.home.noJoinedRooms}</p>
          </div>
        ) : null}
      </section>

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

      <section className="section scene-section">
        <div className="section-heading">
          <div>
            <p className="eyebrow">{copy.home.eyebrow.setMood}</p>
            <h2>{copy.home.chooseScene}</h2>
            <p className="section-description">{copy.home.chooseSceneDescription}</p>
          </div>
          <span className="scene-count">
            <Activity size={15} />
            {scenes.data?.length ?? 0}
          </span>
        </div>

        {scenes.isPending && (
          <div className="scene-grid" aria-live="polite">
            {Array.from({ length: 4 }, (_, index) => (
              <div className="scene-skeleton" key={index} />
            ))}
          </div>
        )}

        {scenes.isError && (
          <div className="feedback-card" role="alert">
            <p>{copy.home.sceneError}</p>
            <button className="text-button" onClick={() => void scenes.refetch()} type="button">
              {copy.home.retry}
              <ArrowUpRight size={15} />
            </button>
          </div>
        )}

        {scenes.isSuccess && scenes.data.length === 0 && (
          <div className="feedback-card">
            <p>{copy.home.emptyScenes}</p>
          </div>
        )}

        {scenes.isSuccess && scenes.data.length > 0 && (
          <div className="scene-grid">
            {scenes.data.map((scene) => (
              <button
                aria-label={copy.home.createWithView(scene.name)}
                className={'scene-card ' + styles.sceneCardButton}
                key={scene.id}
                onClick={() => openCreateModal(scene.id)}
                type="button"
              >
                <span className="scene-image-wrap">
                  <img className="scene-image" src={scene.thumbnailUrl} alt="" loading="lazy" />
                  <span className="scene-category">{scene.category}</span>
                </span>
                <span className="scene-card-footer">
                  <span className={styles.sceneName}>{scene.name}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <footer className="footer">
        <span>{copy.brand.name}</span>
        <span>{copy.brand.tagline}</span>
      </footer>
    </main>
  );
}
