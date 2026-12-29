import { truncateMiddle } from '../lib/amount';
import ui from './ui.module.css';

/**
 * Who paid. A payment from another chain is handed over by our receiver contract,
 * whose address says nothing about the payer, so that one is named instead.
 */
export function Sender({
  address,
  cctpReceiverId,
}: {
  readonly address: string;
  readonly cctpReceiverId: string | undefined;
}) {
  return address === cctpReceiverId ? (
    <span title="Paid from another chain. The transaction shows by whom.">Circle CCTP</span>
  ) : (
    <span className={ui.cellMono} title={address}>
      {truncateMiddle(address, 4, 4)}
    </span>
  );
}
