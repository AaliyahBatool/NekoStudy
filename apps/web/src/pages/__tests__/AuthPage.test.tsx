import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../lib/api-client';
import { AuthPage } from '../AuthPage';

const mocks = vi.hoisted(() => ({
  loginMutate: vi.fn(),
  signupMutate: vi.fn(),
  loginError: null as Error | null,
  signupError: null as Error | null,
}));

vi.mock('../../features/auth/use-auth', () => ({
  useLogin: () => ({
    mutate: mocks.loginMutate,
    isPending: false,
    error: mocks.loginError,
  }),
  useSignup: () => ({
    mutate: mocks.signupMutate,
    isPending: false,
    error: mocks.signupError,
  }),
}));

function renderAuthPage(mode: 'login' | 'signup') {
  cleanup();

  return render(
    <MemoryRouter>
      <AuthPage mode={mode} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loginError = null;
  mocks.signupError = null;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AuthPage', () => {
  it('renders and submits the login form', () => {
    renderAuthPage('login');

    expect(screen.getByRole('heading', { name: 'Welcome back.' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'student@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^Password/), {
      target: { value: 'correct-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(mocks.loginMutate).toHaveBeenCalledOnce();
  });

  it('renders and submits signup details with the browser timezone', () => {
    renderAuthPage('signup');

    expect(screen.getByRole('heading', { name: 'Make yourself at home.' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Your name'), {
      target: { value: 'Study Neighbour' },
    });
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'newstudent@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^Password/), {
      target: { value: 'strong-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(mocks.signupMutate).toHaveBeenCalledOnce();

    const [input] = mocks.signupMutate.mock.calls[0] as [
      {
        email: string;
        password: string;
        displayName: string;
        timezone: string;
      },
    ];

    expect(input).toMatchObject({
      email: 'newstudent@example.com',
      password: 'strong-password',
      displayName: 'Study Neighbour',
    });
    expect(input.timezone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  });

  it('displays an API error returned by login', () => {
    mocks.loginError = new ApiError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');

    renderAuthPage('login');

    expect(screen.getByRole('alert').textContent).toBe('Invalid email or password.');
  });
});
