import { Link, useLocation } from 'react-router-dom'

/** 404: a page that never settled. Also used for unknown market ids. */
export function NotFound({ what = 'page' }: { what?: 'page' | 'market' }) {
  const { pathname } = useLocation()
  return (
    <main className="nf">
      <div className="wrap nf-inner">
        <div className="nf-top label">
          <span className="live-dot red" />
          <span>404 · no evidence found</span>
        </div>
        <div className="nf-digits num" aria-hidden>
          00:00:00
        </div>
        <h1>
          This {what} missed <span className="serif">its deadline.</span>
        </h1>
        <p className="muted">
          Nothing settled at <code className="mono">{pathname}</code>. No reserve backs this address, so there is nothing to
          claim here.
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
