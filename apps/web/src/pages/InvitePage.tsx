import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router-dom';

import { copy } from '../copy';
import { useAuth } from '../features/auth/use-auth';
import { acceptInvite, ApiError, getInvitePreview } from '../lib/api-client';

export function InvitePage() {
  const { token = '' } = useParams();
  const location = useLocation();
  const auth = useAuth();

  const preview = useQuery({
    queryKey: ['invite-preview', token],
    queryFn: () => getInvitePreview(token),
    enabled: token.length > 0,
    retry: false,
  });

  const acceptMutation = useMutation({
    mutationFn: () => acceptInvite(token),
  });

  const previewError =
    preview.error instanceof ApiError ? preview.error.message : copy.errors.unexpected;
  const acceptError =
    acceptMutation.error instanceof ApiError
      ? acceptMutation.error.message
      : copy.errors.unexpected;

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="invite-title">
        <Link className="auth-brand" to="/" aria-label={copy.brand.name}>
          <span className="auth-brand-mark" aria-hidden="true">
            N
          </span>
          <span>{copy.brand.name}</span>
        </Link>

        <p className="eyebrow">A LITTLE SPACE TO FOCUS</p>

        {preview.isPending && <p role="status">Loading invite…</p>}

        {preview.isError && <p role="alert">{previewError}</p>}

        {preview.data && (
          <>
            <h1 id="invite-title">{preview.data.roomName}</h1>
            <p className="auth-description">Hosted by {preview.data.ownerName}</p>

            <img
              src={preview.data.sceneThumbnailUrl}
              alt=""
              style={{ width: '100%', borderRadius: '1rem' }}
            />

            <p>{preview.data.memberCount} neighbours in this cottage</p>

            {preview.data.state !== 'valid' && (
              <p role="alert">
                {preview.data.state === 'revoked'
                  ? 'This invite has been turned off.'
                  : preview.data.state === 'expired'
                    ? 'This invite has expired.'
                    : 'This cottage is full.'}
              </p>
            )}

            {acceptMutation.isSuccess ? (
              <>
                <h2>You’re in!</h2>
                <p>Your invite was accepted.</p>
                <Link to="/">Continue to NekoStudy</Link>
              </>
            ) : preview.data.state === 'valid' && auth.isPending ? (
              <p role="status">Checking your sign-in…</p>
            ) : preview.data.state === 'valid' && auth.isError ? (
              <p role="alert">We could not check your sign-in. Please try again.</p>
            ) : preview.data.state === 'valid' && !auth.data ? (
              <p className="auth-switch">
                <Link to="/login" state={{ from: location }}>
                  Sign in
                </Link>
                {' or '}
                <Link to="/signup" state={{ from: location }}>
                  Create an account
                </Link>
              </p>
            ) : preview.data.state === 'valid' ? (
              <>
                <button
                  className="auth-submit"
                  disabled={acceptMutation.isPending}
                  onClick={() => acceptMutation.mutate()}
                  type="button"
                >
                  {acceptMutation.isPending ? 'Joining…' : 'Join cottage'}
                </button>
                {acceptMutation.isError && <p role="alert">{acceptError}</p>}
              </>
            ) : null}
          </>
        )}
      </section>
    </main>
  );
}
