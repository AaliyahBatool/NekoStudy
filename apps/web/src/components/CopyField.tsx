import { useId, useState } from 'react';
import { copy } from '../copy';
import styles from './CopyField.module.css';

interface CopyFieldProps {
  value: string;
}

export function CopyField({ value }: CopyFieldProps) {
  const inputId = useId();
  const [message, setMessage] = useState('');

  async function copyValue() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(value);
      setMessage(copy.home.doorKeyCopied);
    } catch {
      setMessage(copy.home.doorKeyCopyFailed);
    }
  }

  return (
    <div className={styles.field}>
      <label htmlFor={inputId}>{copy.home.doorKeyUrl}</label>
      <div className={styles.controls}>
        <input
          id={inputId}
          onFocus={(event) => event.currentTarget.select()}
          readOnly
          value={value}
        />
        <button className="text-button" onClick={() => void copyValue()} type="button">
          {copy.home.copyDoorKey}
        </button>
      </div>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
