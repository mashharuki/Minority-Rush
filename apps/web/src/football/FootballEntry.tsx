import { PrivyProvider, usePrivy, useWallets } from '@privy-io/react-auth'
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { sepolia } from 'viem/chains'
import type { Address, EIP1193Provider } from 'viem'
import { env } from '@/lib/env'
import { createWalletSession } from '@/lib/injectedSession'
import { PrivyBoundary } from '@/lib/PrivyBoundary'
import { usePwa, type PwaState } from '@/lib/pwa'
import './football-entry.css'

const Football = lazy(() => import('./Football'))

function PwaControls({pwa}: {pwa: PwaState}) {
  if (!pwa.isOffline && !pwa.canInstall && !pwa.isIosSafari && !pwa.hasUpdate) return null
  return <div className="football-pwa">
    {pwa.isOffline && <p role="status">オフラインです。ログインとSepoliaでのプレーには接続が必要です。</p>}
    {pwa.canInstall && <button type="button" onClick={() => void pwa.install()}>アプリをインストール</button>}
    {pwa.isIosSafari && <p>Safariの共有メニューから「ホーム画面に追加」</p>}
    {pwa.hasUpdate && !pwa.isOffline && <button type="button" onClick={() => void pwa.applyUpdate()}>最新版に更新</button>}
  </div>
}

function SignIn({children, pwa}: {children: ReactNode; pwa: PwaState}) {
  return <main className="football-entry">
    <section className="entry-hero" aria-label="後半アディショナルタイムのゴール前" />
    <section className="entry-card">
      <p className="entry-clock">90′ <span>+3</span></p>
      <h1>STRIKER <em>RUSH</em></h1>
      <p>後半ロスタイム。最後の一本を決めろ。</p>
      {children}
      <PwaControls pwa={pwa}/>
    </section>
  </main>
}

function AuthenticatedFootball({pwa}: {pwa: PwaState}) {
  const { ready, authenticated, login, logout, user } = usePrivy()
  const { wallets, ready: walletsReady } = useWallets()
  if (!ready) return <SignIn pwa={pwa}><p role="status">ログインを準備しています…</p></SignIn>
  if (!authenticated || !user) return <SignIn pwa={pwa}>
    <div className="entry-actions">
      <button onClick={() => login({loginMethods:['email']})}>メールでログイン</button>
      <button onClick={() => login({loginMethods:['wallet']})}>ウォレットでログイン</button>
    </div>
  </SignIn>

  const linked = wallets.filter(wallet => user.linkedAccounts.some(account =>
    account.type === 'wallet' && account.chainType === 'ethereum' &&
    account.address.toLowerCase() === wallet.address.toLowerCase()
  ))
  const wallet = walletsReady
    ? linked.find(item => item.address.toLowerCase() === user.wallet?.address.toLowerCase()) ?? linked[0]
    : undefined
  const connectWallet = wallet && (async () => {
    await wallet.switchChain(sepolia.id)
    const provider = (await wallet.getEthereumProvider()) as unknown as EIP1193Provider
    const { connectFootball } = await import('./liveFootball')
    return connectFootball(createWalletSession(wallet.address as Address, provider))
  })

  if(walletsReady && !wallet) return <SignIn pwa={pwa}>
    <p role="status">ログイン先のウォレットを接続してください。</p>
    <div className="entry-actions"><button onClick={() => void logout()}>ログインし直す</button></div>
  </SignIn>
  return <Suspense fallback={<SignIn pwa={pwa}><p role="status">ピッチを準備しています…</p></SignIn>}>
    <Football key={user.id + ':' + (wallet?.address ?? '')} connectWallet={connectWallet} onLogout={logout} pwaControls={<PwaControls pwa={pwa}/>}/>
  </Suspense>
}

export default function FootballEntry() {
  const pwa = usePwa()
  const [canStartAuth, setCanStartAuth] = useState(() => navigator.onLine)
  useEffect(() => {
    if (!pwa.isOffline) setCanStartAuth(true)
  }, [pwa.isOffline])
  if (!canStartAuth) return <SignIn pwa={pwa}>{null}</SignIn>
  if (!env.privyAppId) return <SignIn pwa={pwa}><p role="status">ログインの設定が必要です。</p></SignIn>
  return <PrivyBoundary fallback={<SignIn pwa={pwa}><p role="alert">ログインを読み込めませんでした。再読み込みしてください。</p></SignIn>}>
    <PrivyProvider appId={env.privyAppId} clientId={env.privyClientId || undefined} config={{
      loginMethods:['email','wallet'],
      defaultChain:sepolia,
      supportedChains:[sepolia],
      embeddedWallets:{showWalletUIs:true,ethereum:{createOnLogin:'users-without-wallets'}},
      appearance:{theme:'dark',accentColor:'#c6fc50'},
    }}>
      <AuthenticatedFootball pwa={pwa}/>
    </PrivyProvider>
  </PrivyBoundary>
}
