import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'

import './styles/app.css'
import FootballEntry from './football/FootballEntry'
import { installStaleBuildRecovery } from './lib/staleBuild'

const PokerEntry = lazy(() => import('./poker/PokerEntry'))
const path = window.location.pathname.replace(/\/$/, '')
const invitedTable = Number(new URLSearchParams(window.location.search).get('table'))
const legacyInvite = path === '' && Number.isSafeInteger(invitedTable) && invitedTable > 0
const isPoker = path === '/blind-bluff' || legacyInvite
if (legacyInvite) window.history.replaceState(null, '', `/blind-bluff${window.location.search}${window.location.hash}`)

installStaleBuildRecovery()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isPoker ? <Suspense fallback={<p role="status">Loading Blind Bluff</p>}><PokerEntry /></Suspense> : <FootballEntry />}
  </StrictMode>,
)
