import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { Landing } from './pages/Landing'
import { Markets } from './pages/Markets'
import { MarketDetail } from './pages/MarketDetail'
import { Verify } from './pages/Verify'
import { HowItWorks } from './pages/HowItWorks'
import { Portfolio } from './pages/Portfolio'
import { Creators } from './pages/Creators'
import { NotFound } from './pages/NotFound'
import { Leaderboard } from './pages/Leaderboard'
import { Blinks } from './pages/Blinks'

const DevnetMarket = lazy(() => import('./devnet/DevnetMarket'))
const AmmMarket = lazy(() => import('./devnet/AmmMarket'))

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Landing />} />
        <Route path="markets" element={<Markets />} />
        <Route path="markets/:id" element={<MarketDetail />} />
        <Route path="verify" element={<Verify />} />
        <Route path="how" element={<HowItWorks />} />
        <Route path="portfolio" element={<Portfolio />} />
        <Route path="creators" element={<Creators />} />
        <Route path="leaderboard" element={<Leaderboard />} />
        <Route path="blinks" element={<Blinks />} />
        <Route
          path="devnet/:address"
          element={
            <Suspense fallback={<main className="page mk-wrap muted">Loading devnet…</main>}>
              <DevnetMarket />
            </Suspense>
          }
        />
        <Route
          path="amm/:address"
          element={
            <Suspense fallback={<main className="page mk-wrap muted">Loading devnet…</main>}>
              <AmmMarket />
            </Suspense>
          }
        />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
