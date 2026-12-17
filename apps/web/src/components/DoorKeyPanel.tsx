import { useState } from 'react';
import { type RoomInvite } from '../lib/api-client';
import { copy } from '../copy';
import {
  useActiveInvite,
  useCreateInvite,
  useRevokeInvite,
} from '../features/rooms/use-room-invites';
import { CopyField } from './CopyField';
import styles from './DoorKeyPanel.module.css';

interface DoorKeyPanelProps {
  roomId: string;
}

export function DoorKeyPanel({ roomId }: DoorKeyPanelProps) {
  const [createdInvite, setCreatedInvite] = useState<RoomInvite | null>(null);
  const activeInvite = useActiveInvite(roomId);
  const createMutation = useCreateInvite(roomId);
  const revokeMutation = useRevokeInvite(roomId);
  const hasActiveInvite = Boolean(createdInvite || activeInvite.data);
  const isNoActiveInvite = activeInvite.data === null;

  function createDoorKey() {
    createMutation.mutate(undefined, {
      onSuccess: (invite) => setCreatedInvite(invite),
    });
  }

  function turnOffDoorKey() {
    revokeMutation.mutate(undefined, {
      onSuccess: () => {
        setCreatedInvite(null);
        createMutation.reset();
      },
    });
  }

  return (
    <section className={styles.panel} aria-labelledby="door-key-title">
      <div className={styles.heading}>
        <div>
          <p className="eyebrow">{copy.home.doorKey}</p>
          <h2 id="door-key-title">{copy.home.shareDoorKey}</h2>
        </div>
      </div>

      {activeInvite.isPending && <p role="status">{copy.home.loadingDoorKey}</p>}

      {activeInvite.isError && !isNoActiveInvite && <p role="alert">{copy.home.doorKeyError}</p>}

      {hasActiveInvite && (
        <div className={styles.activeKey}>
          {createdInvite ? (
            <>
              <CopyField value={createdInvite.url} />
              <p>{copy.home.doorKeyShownOnce}</p>
              <p>
                {copy.home.doorKeyExpiry}{' '}
                <time dateTime={createdInvite.expiresAt}>
                  {new Date(createdInvite.expiresAt).toLocaleString()}
                </time>
              </p>
            </>
          ) : (
            <>
              <p>{copy.home.activeDoorKeyUnavailable}</p>
              <p>
                {copy.home.doorKeyExpiry}{' '}
                <time dateTime={activeInvite.data?.expiresAt}>
                  {activeInvite.data ? new Date(activeInvite.data.expiresAt).toLocaleString() : ''}
                </time>
              </p>
            </>
          )}
        </div>
      )}

      {!activeInvite.isPending && !hasActiveInvite && (isNoActiveInvite || !activeInvite.error) && (
        <p>{copy.home.noActiveDoorKey}</p>
      )}

      {(isNoActiveInvite || hasActiveInvite) && (
        <div className={styles.actions}>
          {isNoActiveInvite && !hasActiveInvite && (
            <button
              className="text-button"
              disabled={createMutation.isPending}
              onClick={createDoorKey}
              type="button"
            >
              {createMutation.isPending ? copy.home.creatingDoorKey : copy.home.createDoorKey}
            </button>
          )}

          {hasActiveInvite && (
            <button
              className="text-button"
              disabled={revokeMutation.isPending}
              onClick={turnOffDoorKey}
              type="button"
            >
              {revokeMutation.isPending ? copy.home.turningOffDoorKey : copy.home.turnOffDoorKey}
            </button>
          )}
        </div>
      )}

      {createMutation.isError && <p role="alert">{copy.home.doorKeyCreateError}</p>}
      {revokeMutation.isError && <p role="alert">{copy.home.doorKeyRevokeError}</p>}
    </section>
  );
}
