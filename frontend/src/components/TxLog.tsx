import type { TxRecord } from '../lib/types'
import { short } from '../lib/store'

export function TxLog({ txs, limit = 8 }: { txs: TxRecord[]; limit?: number }) {
  if (!txs.length)
    return <p className="muted txlog-empty">No transactions yet. Actions below send instructions to the program.</p>
  return (
    <ol className="txlog">
      {txs.slice(0, limit).map((t) => (
        <li key={t.sig} className={t.ok ? 'ok' : 'fail'}>
          <span className={`tag ${t.ok ? 'ok' : 'late'}`}>{t.ok ? 'Success' : 'Failed'}</span>
          <div className="txl-body">
            <div className="txl-ix mono">
              {t.ix}
              {t.error && <span className="txl-err"> · {t.error}</span>}
            </div>
            <div className="txl-detail">{t.detail}</div>
          </div>
          <span className="mono muted txl-sig" title={t.sig}>
            sim:{short(t.sig, 5)}
          </span>
        </li>
      ))}
    </ol>
  )
}
