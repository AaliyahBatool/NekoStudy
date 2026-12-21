import { useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { copy } from '../copy';
import {
  useCloseRoom,
  useDeleteRoom,
  useLeaveRoom,
  useReopenRoom,
} from '../features/rooms/use-room-lifecycle';
import { Modal } from './Modal';
import styles from './CottageActions.module.css';

type CottageAction = 'close' | 'delete' | 'leave';

interface CottageActionsProps {
  roomId: string;
  roomName: string;
  isOwner: boolean;
  closedAt: string | null;
}

export function CottageActions({ roomId, roomName, isOwner, closedAt }: CottageActionsProps) {
  const navigate = useNavigate();
  const [action, setAction] = useState<CottageAction | null>(null);
  const [typedRoomName, setTypedRoomName] = useState('');
  const nameInputId = useId();
  const closeMutation = useCloseRoom(roomId);
  const deleteMutation = useDeleteRoom(roomId);
  const leaveMutation = useLeaveRoom(roomId);
  const reopenMutation = useReopenRoom(roomId);
  const isPending =
    closeMutation.isPending ||
    deleteMutation.isPending ||
    leaveMutation.isPending ||
    reopenMutation.isPending;
  const errorMessage = closeMutation.isError
    ? copy.home.closeCottageError
    : deleteMutation.isError
      ? copy.home.deleteCottageError
      : leaveMutation.isError
        ? copy.home.leaveCottageError
        : reopenMutation.isError
          ? copy.home.reopenCottageError
          : null;

  function openConfirmation(nextAction: CottageAction) {
    closeMutation.reset();
    deleteMutation.reset();
    leaveMutation.reset();
    reopenMutation.reset();
    setTypedRoomName('');
    setAction(nextAction);
  }

  function finishAtHome(notice: string) {
    void navigate('/', { replace: true, state: { notice } });
  }

  function confirmAction() {
    if (action === 'close') {
      closeMutation.mutate(undefined, {
        onSuccess: () => finishAtHome(copy.home.cottageClosedNotice),
      });
    } else if (action === 'delete') {
      deleteMutation.mutate(undefined, {
        onSuccess: () => finishAtHome(copy.home.cottageDeletedNotice),
      });
    } else if (action === 'leave') {
      leaveMutation.mutate(undefined, {
        onSuccess: () => finishAtHome(copy.home.cottageLeftNotice),
      });
    }
  }

  const title =
    action === 'close'
      ? copy.home.confirmCloseTitle
      : action === 'delete'
        ? copy.home.confirmDeleteTitle
        : copy.home.confirmLeaveTitle;
  const description =
    action === 'close'
      ? copy.home.confirmCloseDescription
      : action === 'delete'
        ? copy.home.confirmDeleteDescription
        : copy.home.confirmLeaveDescription;
  const canConfirm = action !== 'delete' || typedRoomName === roomName;

  return (
    <>
      <section className={styles.panel} aria-label={copy.home.cottageActionsTitle}>
        <h2>{copy.home.cottageActionsTitle}</h2>
        <div className={styles.actions}>
          {isOwner ? (
            <>
              {closedAt ? (
                <button
                  className="text-button"
                  disabled={reopenMutation.isPending}
                  onClick={() => reopenMutation.mutate()}
                  type="button"
                >
                  {reopenMutation.isPending ? copy.home.reopeningCottage : copy.home.reopenCottage}
                </button>
              ) : (
                <button
                  className="text-button"
                  onClick={() => openConfirmation('close')}
                  type="button"
                >
                  {copy.home.closeCottage}
                </button>
              )}
              <button
                className={styles.deleteButton}
                onClick={() => openConfirmation('delete')}
                type="button"
              >
                {copy.home.deleteCottage}
              </button>
            </>
          ) : (
            <button className="text-button" onClick={() => openConfirmation('leave')} type="button">
              {copy.home.leaveCottage}
            </button>
          )}
        </div>
        {errorMessage && !action && <p role="alert">{errorMessage}</p>}
      </section>

      {action && (
        <Modal title={title} closeLabel={copy.home.cancel} onClose={() => setAction(null)}>
          <div className={styles.confirmation}>
            <p>{description}</p>

            {action === 'delete' && (
              <>
                <label htmlFor={nameInputId}>{copy.home.confirmDeleteName(roomName)}</label>
                <input
                  autoComplete="off"
                  className={styles.nameInput}
                  id={nameInputId}
                  onChange={(event) => setTypedRoomName(event.target.value)}
                  value={typedRoomName}
                />
              </>
            )}

            {errorMessage && <p role="alert">{errorMessage}</p>}

            <div className={styles.confirmActions}>
              <button className="text-button" onClick={() => setAction(null)} type="button">
                {copy.home.cancel}
              </button>
              <button
                className={styles.confirmButton}
                disabled={isPending || !canConfirm}
                onClick={confirmAction}
                type="button"
              >
                {isPending ? copy.auth.working : copy.home.confirmAction}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
