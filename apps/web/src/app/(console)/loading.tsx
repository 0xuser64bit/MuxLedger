import { BrandLoader } from '../../components/brand';
import styles from './loading.module.css';

export default function ConsoleLoading() {
  return (
    <div className={styles.loading} role="status">
      <BrandLoader size={44} label={null} />
      <p className={styles.label}>Loading</p>
    </div>
  );
}
