import { renderSVG } from 'uqr';

import styles from './qr-code.module.css';

/** The SVG is generated here from the value alone, so it is safe to inline. */
export function QrCode({ value, label }: { readonly value: string; readonly label: string }) {
  return (
    <div
      className={styles.qr}
      role="img"
      aria-label={label}
      dangerouslySetInnerHTML={{
        __html: renderSVG(value, {
          ecc: 'M',
          border: 2,
          blackColor: '#14161f',
          whiteColor: '#ffffff',
        }),
      }}
    />
  );
}
