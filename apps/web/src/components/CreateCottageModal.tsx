import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { copy, text } from '../copy';
import { useCreateRoom } from '../features/rooms/use-create-room';
import { ApiError, type Scene } from '../lib/api-client';
import { Modal } from './Modal';
import styles from './CreateCottageModal.module.css';

interface CreateCottageModalProps {
  scenes: Scene[];
  initialSceneId?: string;
  onClose: () => void;
  onCreated: (roomId: string) => void;
}

export function CreateCottageModal({
  scenes,
  initialSceneId,
  onClose,
  onCreated,
}: CreateCottageModalProps) {
  const fieldId = useId();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [selectedSceneId, setSelectedSceneId] = useState(initialSceneId ?? scenes[0]?.id ?? '');
  const createRoom = useCreateRoom();
  const errorMessage =
    createRoom.error instanceof ApiError && createRoom.error.code === 'ROOM_LIMIT'
      ? copy.home.roomLimitReached
      : copy.home.createCottageError;

  useEffect(() => {
    nameInputRef.current?.focus();
  }, []);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedSceneId) return;

    createRoom.mutate(
      { name: name.trim(), sceneId: selectedSceneId },
      { onSuccess: ({ room }) => onCreated(room.id) },
    );
  }

  return (
    <Modal title={copy.home.createCottageTitle} closeLabel={copy.home.closeModal} onClose={onClose}>
      <form className={styles.form} onSubmit={handleSubmit}>
        <label className={styles.label} htmlFor={fieldId}>
          {copy.home.cottageName}
        </label>
        <input
          className={styles.nameInput}
          id={fieldId}
          maxLength={50}
          onChange={(event) => setName(event.target.value)}
          placeholder={copy.home.cottageNamePlaceholder}
          required
          ref={nameInputRef}
          value={name}
        />

        <fieldset className={styles.sceneFieldset}>
          <legend className={styles.label}>{copy.home.chooseScene}</legend>
          {scenes.length === 0 ? (
            <p>{copy.home.noScenesForCreate}</p>
          ) : (
            <div className={styles.sceneGrid}>
              {scenes.map((scene) => (
                <button
                  aria-pressed={selectedSceneId === scene.id}
                  className={[
                    styles.sceneOption,
                    selectedSceneId === scene.id ? styles.selectedScene : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  key={scene.id}
                  onClick={() => setSelectedSceneId(scene.id)}
                  type="button"
                >
                  <img src={scene.thumbnailUrl} alt="" />
                  <span>{scene.name}</span>
                </button>
              ))}
            </div>
          )}
        </fieldset>

        {createRoom.isError && <p role="alert">{errorMessage}</p>}

        <div className={styles.actions}>
          <button className="text-button" onClick={onClose} type="button">
            {copy.home.cancel}
          </button>
          <button
            className={styles.submitButton}
            disabled={createRoom.isPending || !selectedSceneId || !name.trim()}
            type="submit"
          >
            {createRoom.isPending ? copy.home.creatingCottage : text.createRoom}
          </button>
        </div>
      </form>
    </Modal>
  );
}
