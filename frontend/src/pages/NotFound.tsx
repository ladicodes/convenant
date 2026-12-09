import { Link, useLocation } from 'react-router-dom'

/** 404: a page that never settled. Also used for unknown market ids. */
export function NotFound({ what = 'page' }: { what?: 'page' | 'market' }) {
  const { pathname } = useLocation()
  return (
    <main className="nf">
      <div className="wrap nf-inner">
        <div className="nf-top label">
          <span className="live-dot red" />
          <span>{what === 'market' ? 'Not found on devnet' : '404 · not found'}</span>
        </div>
        <div className="nf-digits num" aria-hidden>
          00:00:00
        </div>
        <h1>
          {what === 'market' ? (
            <>
              No market <span className="serif">at this address.</span>
            </>
          ) : (
            <>
              This page <span className="serif">doesn’t exist.</span>
            </>
          )}
        </h1>
        <p className="muted">
          {what === 'market' ? (
            <>
              Covenant has no market at <code className="mono">{pathname}</code> on devnet. Check the address, or pick one from
              the markets list.
            </>
          ) : (
            <>
              There is nothing at <code className="mono">{pathname}</code>.
            </>
          )}
        </p>
        <div className="nf-ctas">
          <Link to={what === 'market' ? '/markets' : '/'} className="btn btn-primary">
            {what === 'market' ? 'Browse markets' : 'Back home'} <span className="arr">→</span>
          </Link>
          <Link to={what === 'market' ? '/' : '/markets'} className="btn">
            {what === 'market' ? 'Back home' : 'Open markets'}
          </Link>
        </div>
      </div>
    </main>
  )
}
