import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Send } from 'lucide-react';

import type { ChatMessage } from '@nekostudy/shared';
import { copy } from '../copy';
import styles from './ChatPanel.module.css';

export type ChatSendResult = { ok: true } | { ok: false; message: string };

interface ChatPanelProps {
  messages: ChatMessage[];
  ownUserId?: string;
  connected: boolean;
  onSend: (text: string) => Promise<ChatSendResult>;
  embedded?: boolean;
}

function formatMessageTime(createdAt: string): string {
  const date = new Date(createdAt);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function ChatPanel({
  messages,
  ownUserId,
  connected,
  onSend,
  embedded = false,
}: ChatPanelProps) {
  const [text, setText] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const logRef = useRef<HTMLOListElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const shouldScrollRef = useRef(true);
  const forceScrollRef = useRef(false);
  const [scrollToLatestVersion, setScrollToLatestVersion] = useState(0);

  useEffect(() => {
    const log = logRef.current;
    if (log && (shouldScrollRef.current || forceScrollRef.current)) {
      log.scrollTop = log.scrollHeight;
      forceScrollRef.current = false;
    }
  }, [messages, scrollToLatestVersion]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = text.trim();
    if (!connected || pending || !trimmed) return;

    setPending(true);
    setNotice(null);
    try {
      const result = await onSend(trimmed);
      if (result.ok) {
        setText('');
        shouldScrollRef.current = true;
        forceScrollRef.current = true;
        setScrollToLatestVersion((version) => version + 1);
        inputRef.current?.focus();
      } else {
        setNotice(result.message);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      aria-labelledby="cottage-chat-title"
      className={embedded ? `${styles.panel} ${styles.embedded}` : styles.panel}
    >
      <h2 className={styles.title} id="cottage-chat-title">
        {copy.chat.title}
      </h2>
      <ol
        aria-label={copy.chat.title}
        aria-live="polite"
        className={styles.messages}
        onScroll={(event) => {
          const log = event.currentTarget;
          shouldScrollRef.current = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
        }}
        ref={logRef}
        role="log"
      >
        {messages.length === 0 ? (
          <li className={styles.empty}>{copy.chat.empty}</li>
        ) : (
          messages.map((message) => (
            <li
              className={`${styles.message} ${message.userId === ownUserId ? styles.ownMessage : ''}`}
              key={message.id}
            >
              <div className={styles.messageMeta}>
                <span aria-hidden="true" className={styles.messageAvatar}>
                  {message.displayName.trim().slice(0, 1).toLocaleUpperCase() || 'N'}
                </span>
                <span className={styles.displayName}>{message.displayName}</span>
                <time dateTime={message.createdAt}>{formatMessageTime(message.createdAt)}</time>
              </div>
              <p className={styles.messageText}>{message.text}</p>
            </li>
          ))
        )}
      </ol>
      <form className={styles.form} onSubmit={(event) => void submit(event)}>
        <label className={styles.srOnly} htmlFor="cottage-chat-input">
          {copy.chat.placeholder}
        </label>
        <input
          autoComplete="off"
          disabled={!connected}
          id="cottage-chat-input"
          maxLength={500}
          onChange={(event) => {
            setText(event.target.value);
            setNotice(null);
          }}
          placeholder={copy.chat.placeholder}
          ref={inputRef}
          type="text"
          value={text}
        />
        <button
          aria-label={copy.chat.send}
          disabled={!connected || pending || !text.trim()}
          type="submit"
        >
          <Send aria-hidden="true" size={16} />
        </button>
      </form>
      {text.length > 450 && (
        <p className={styles.counter}>{copy.chat.characterCount(text.length)}</p>
      )}
      {notice && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}
    </section>
  );
}
