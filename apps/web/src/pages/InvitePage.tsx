import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams, useNavigate } from 'react-router-dom';

import { copy } from '../copy';
import { useAuth } from '../features/auth/use-auth';
import { acceptInvite, ApiError, getInvitePreview } from '../lib/api-client';

export function InvitePage() {
  const { code = '' } = useParams();
  const location = useLocation();
  const auth = useAuth();

  const preview = useQuery({
    queryKey: ['invite-preview', code],
    queryFn: () => getInvitePreview(code),
    enabled: code.length > 0,
    retry: false,
  });
  const navigate = useNavigate();

  const acceptMutation = useMutation({
    mutationFn: () => acceptInvite(code),
    onSuccess: ({ roomId }) => {
      void navigate(`/rooms/${roomId}`, { replace: true });
    },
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

        <p className="eyebrow">{copy.auth.eyebrow}</p>

        {preview.isPending && <p role="status">{copy.invite.loading}</p>}

        {preview.isError && <p role="alert">{previewError}</p>}

        {preview.data && (
          <>
            <h1 id="invite-title">{preview.data.roomName}</h1>
            <p className="auth-description">{copy.invite.hostedBy(preview.data.ownerName)}</p>

            <img className="invite-scene-image" src={preview.data.sceneThumbnailUrl} alt="" />

            <p>{copy.invite.memberCount(preview.data.memberCount)}</p>

            {preview.data.state !== 'valid' && (
              <p role="alert">
                {preview.data.state === 'closed' ? copy.invite.closed : copy.invite.full}
              </p>
            )}

            {preview.data.state === 'valid' && auth.isPending ? (
              <p role="status">{copy.invite.checkingSignIn}</p>
            ) : preview.data.state === 'valid' && auth.isError ? (
              <p role="alert">{copy.invite.signInError}</p>
            ) : preview.data.state === 'valid' && !auth.data ? (
              <p className="auth-switch">
                <Link to="/login" state={{ from: location }}>
                  {copy.auth.loginLink}
                </Link>
                {copy.invite.or}
                <Link to="/signup" state={{ from: location }}>
                  {copy.auth.signupLink}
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
                  {acceptMutation.isPending ? copy.invite.joining : copy.invite.join}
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
