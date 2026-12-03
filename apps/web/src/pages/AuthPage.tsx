import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { copy } from '../copy';
import { useLogin, useSignup } from '../features/auth/use-auth';
import { ApiError } from '../lib/api-client';

type AuthMode = 'login' | 'signup';

interface AuthPageProps {
  mode: AuthMode;
}

interface RedirectState {
  from?: {
    pathname?: string;
  };
}

export function AuthPage({ mode }: AuthPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');

  const loginMutation = useLogin();
  const signupMutation = useSignup();
  const location = useLocation();
  const navigate = useNavigate();

  const isSignup = mode === 'signup';
  const mutation = isSignup ? signupMutation : loginMutation;
  const redirectState = location.state as RedirectState | null;
  const requestedPath = redirectState?.from?.pathname;
  const destination =
    requestedPath?.startsWith('/') && !requestedPath.startsWith('//') ? requestedPath : '/';

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSignup) {
      signupMutation.mutate(
        {
          email,
          password,
          displayName,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        },
        {
          onSuccess: () => {
            void navigate(destination, { replace: true });
          },
        },
      );
      return;
    }

    loginMutation.mutate(
      { email, password },
      {
        onSuccess: () => {
          void navigate(destination, { replace: true });
        },
      },
    );
  }

  const errorMessage =
    mutation.error instanceof ApiError
      ? mutation.error.message
      : mutation.error
        ? copy.errors.unexpected
        : null;

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="auth-title">
        <Link className="auth-brand" to="/" aria-label={copy.brand.name}>
          <span className="auth-brand-mark" aria-hidden="true">
            N
          </span>
          <span>{copy.brand.name}</span>
        </Link>

        <p className="eyebrow">{copy.auth.eyebrow}</p>
        <h1 id="auth-title">{isSignup ? copy.auth.signupTitle : copy.auth.loginTitle}</h1>
        <p className="auth-description">
          {isSignup ? copy.auth.signupDescription : copy.auth.loginDescription}
        </p>

        <form className="auth-form" onSubmit={handleSubmit}>
          {isSignup && (
            <label className="auth-field">
              <span>{copy.auth.displayName}</span>
              <input
                autoComplete="name"
                maxLength={50}
                name="displayName"
                onChange={(event) => setDisplayName(event.target.value)}
                required
                value={displayName}
              />
            </label>
          )}

          <label className="auth-field">
            <span>{copy.auth.email}</span>
            <input
              autoComplete="email"
              maxLength={254}
              name="email"
              onChange={(event) => setEmail(event.target.value)}
              required
              type="email"
              value={email}
            />
          </label>

          <label className="auth-field">
            <span>{copy.auth.password}</span>
            <input
              autoComplete={isSignup ? 'new-password' : 'current-password'}
              minLength={isSignup ? 8 : 1}
              maxLength={128}
              name="password"
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
            {isSignup && <span className="auth-field-hint">{copy.auth.passwordHint}</span>}
          </label>

          {errorMessage && (
            <p className="auth-error" role="alert">
              {errorMessage}
            </p>
          )}

          <button className="auth-submit" disabled={mutation.isPending} type="submit">
            {mutation.isPending
              ? copy.auth.working
              : isSignup
                ? copy.auth.signupButton
                : copy.auth.loginButton}
          </button>
        </form>

        <p className="auth-switch">
          {isSignup ? copy.auth.haveAccount : copy.auth.needAccount}{' '}
          <Link to={isSignup ? '/login' : '/signup'}>
            {isSignup ? copy.auth.loginLink : copy.auth.signupLink}
          </Link>
        </p>

        <p className="auth-tagline">{copy.brand.tagline}</p>
      </section>
    </main>
  );
}
