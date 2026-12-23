'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';

import { AlertIcon, EyeIcon, EyeOffIcon } from '../../components/icons';
import { ui } from '../../components/ui';
import { loginAction } from './actions';
import styles from './login.module.css';

function LoginSubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={`${ui.btn} ${ui.btnPrimary} ${styles.submit}`}
      disabled={pending}
      aria-disabled={pending}
    >
      {pending ? 'Signing in…' : 'Sign in'}
    </button>
  );
}

export function LoginForm({ nextPath }: { readonly nextPath: string }) {
  const [state, formAction] = useActionState(loginAction, { error: null });
  const [showPassword, setShowPassword] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (state.error) {
      passwordRef.current?.focus();
    }
  }, [state]);

  return (
    <>
      <h1 className={styles.heading}>Sign in</h1>

      <form action={formAction} className={styles.form}>
        <input type="hidden" name="next" value={nextPath} />
        <input
          type="text"
          name="username"
          value="operator"
          autoComplete="username"
          readOnly
          hidden
        />
        <div className={styles.field}>
          <label htmlFor="operator-password" className={styles.label}>
            Operator password
          </label>
          <div className={styles.passwordWrap}>
            <input
              ref={passwordRef}
              id="operator-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              className={styles.input}
              autoComplete="current-password"
              autoFocus
              required
              aria-invalid={state.error ? true : undefined}
              aria-describedby={state.error ? 'login-error' : undefined}
            />
            <button
              type="button"
              className={styles.reveal}
              onClick={() => setShowPassword((shown) => !shown)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
            >
              {showPassword ? <EyeOffIcon size={17} /> : <EyeIcon size={17} />}
            </button>
          </div>
        </div>

        {state.error ? (
          <p id="login-error" className={styles.error} role="alert">
            <AlertIcon size={16} />
            <span>{state.error}</span>
          </p>
        ) : null}

        <LoginSubmitButton />
      </form>
    </>
  );
}
