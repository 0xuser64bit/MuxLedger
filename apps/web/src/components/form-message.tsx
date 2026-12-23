import { AlertIcon } from './icons';
import styles from './ui.module.css';

export function FormError({ message }: { readonly message: string }) {
  return (
    <p data-form-error className={styles.formError} role="alert" tabIndex={-1}>
      <AlertIcon size={16} />
      <span>{message}</span>
    </p>
  );
}

export function FormSuccess({ message }: { readonly message: string }) {
  return (
    <p className={styles.formSuccess} role="status">
      <span>{message}</span>
    </p>
  );
}
