import { type CSSProperties, type ReactNode, lazy, Suspense, useRef, useEffect, useState } from 'react'
import {matchSound} from './matchSound'
import {footballLive, footballPhases, type LiveFootball} from './liveFootball'
import './football.css'

const Stadium = lazy(() => import('./Stadium'))

const lanes = ['左', '中央', '右'] as const
type Phase = 'bet' | 'attack' | 'inside' | 'cutin' | 'flight' | 'result'

function roll(limit: number) {
  const sample = new Uint32Array(1)
  const bound = 2 ** 32 - (2 ** 32 % limit)
  do { crypto.getRandomValues(sample) } while (sample[0] >= bound)
  return sample[0] % limit
}

type Shot = { lane: number; inside: boolean }
type ShotResult = { dive: number; wide: boolean }

// Practice resolver. A chain-backed resolver can await settlement through the same interface.
async function practiceShot({lane,inside}:Shot, _signal:AbortSignal):Promise<ShotResult> {
  const dive=roll(3)
  return {dive,wide:dive!==lane && !inside && roll(2)===0}
}

export default function Football({resolveShot=practiceShot,connectWallet,onLogout,pwaControls}:{
  connectWallet?:()=>Promise<LiveFootball>
  onLogout?:()=>Promise<void>
  pwaControls?:ReactNode
  resolveShot?:(shot:Shot,signal:AbortSignal)=>Promise<ShotResult>
}={}) {
  const sepoliaMode = footballLive && !new URLSearchParams(window.location.search).has('practice')
  const [live, setLive] = useState<LiveFootball | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [refunded,setRefunded]=useState(false)
  const [balance, setBalance] = useState(sepoliaMode ? 0 : 30)
  const [stake, setStake] = useState(2)
  const [phase, setPhase] = useState<Phase>('bet')
  const [message, setMessage] = useState('')
  const [keeper, setKeeper] = useState(1)
  const [target, setTarget] = useState<number | null>(null)
  const [goal, setGoal] = useState(false)
  const gesture = useRef<{id:number,x:number,y:number} | null>(null)
  const playing = phase === 'attack' || phase === 'inside'

  const audio=useRef<ReturnType<typeof matchSound> | null>(null)
  const [muted,setMuted]=useState(false)
  function enableAudio() {
    try {
      audio.current ??= matchSound()
      audio.current.mute(muted)
      void audio.current.resume()
    } catch { /* Audio may be unavailable on this browser. */ }
  }
  useEffect(()=>()=>audio.current?.close(),[])
  useEffect(()=>{
    const sound=audio.current
    sound?.crowd(playing)
    if(playing){
      const timers=[60,320,580,860].map(ms=>window.setTimeout(()=>sound?.step(),ms))
      return ()=>timers.forEach(clearTimeout)
    }
    if(phase==='flight'){
      const impact=setTimeout(()=>sound?.kick(),185)
      const gloves=setTimeout(()=>{if(target===keeper) sound?.save()},785)
      return ()=>{clearTimeout(impact);clearTimeout(gloves)}
    }
    if(phase==='result' && goal) sound?.cheer()
  },[phase,playing,goal,keeper,target])

  function finish(scored: boolean, detail: string) {
    setGoal(scored)
    setMessage(detail)
    if (scored) setBalance(b => b + 2 * stake)
    setPhase('result')
  }
  useEffect(() => {
    if (phase !== 'flight') return
    
    const timer = window.setTimeout(() => {
      if (goal && !live) setBalance(b => b + 2 * stake)
      setPhase('result')
    }, 940)
    return () => window.clearTimeout(timer)
  }, [phase, goal, stake, live])

  useEffect(()=>{const art=new Image(); art.src='/football-focus.webp'},[])
  const request=useRef<AbortController | null>(null)
  const [lockedShot,setLockedShot]=useState<Shot | null>(null)
  const [retry,setRetry]=useState(false)
  const [waiting,setWaiting]=useState(false)
  useEffect(()=>()=>request.current?.abort(),[])

  async function startShot(shot:Shot,chain=live) {
    if(request.current) return
    const controller=new AbortController()
    request.current=controller
    setLockedShot(shot)
    setPhase('cutin')
    setRetry(false)
    setWaiting(false)
    const waitingTimer=setTimeout(()=>setWaiting(true),1800)
    let beatTimer:ReturnType<typeof setTimeout> | undefined
    try {
      const beat=new Promise<void>(done=>{
        beatTimer=setTimeout(done,matchMedia('(prefers-reduced-motion: reduce)').matches?120:750)
      })
      const [{dive,wide}]=await Promise.all([chain ? chain.shoot(shot.lane,controller.signal) : resolveShot(shot,controller.signal),beat])
      if(controller.signal.aborted) return
      const saved=dive===shot.lane
      setTarget(shot.lane)
      setKeeper(dive)
      setGoal(!saved && !wide)
      setMessage(saved ? 'GKが'+lanes[dive]+'に飛び、シュートをセーブ。'
        : wide ? 'GKの逆を突いた！ でも角度が浅く、ポストの外へ。'
        : lanes[shot.lane]+'へシュート！ GKは'+lanes[dive]+'に飛んだ。')
      setPhase('flight')
    } catch {
      if(!controller.signal.aborted) setRetry(true)
    } finally {
      clearTimeout(beatTimer)
      clearTimeout(waitingTimer)
      request.current=null
    }
  }

  const actionLock=useRef(false)
  async function run(action:()=>Promise<void>) {
    if(actionLock.current || request.current) return
    actionLock.current=true
    setBusy(true)
    setError('')
    try { await action() }
    catch (err) { setError(err instanceof Error ? (err as Error & {shortMessage?:string}).shortMessage || err.message : '通信に失敗しました。') }
    finally { actionLock.current=false; setBusy(false) }
  }

  async function restore(chain:LiveFootball,showEnded=false) {
    let play=await chain.expire()
    if(play?.phase===footballPhases.funding) play=await chain.fund()
    if(!play || (play.phase===footballPhases.ended && !showEnded)) return
    setStake(play.stake)
    if(play.phase===footballPhases.shooting){
      await startShot({lane:play.lane,inside:false},chain)
    } else if(play.phase===footballPhases.cutting){
      if(await chain.cut()) setPhase('inside')
      else finish(false,'あと一歩のところでDFに奪われた。')
    } else if(play.phase===footballPhases.ended){
      const returned=play.outcome===4
      setRefunded(returned)
      setGoal(play.outcome===0)
      setTarget(play.outcome<3 ? play.lane : null)
      setKeeper(play.keeperLane)
      setMessage(returned ? '残高不足または操作期限切れにより、預けたチップは返金されました。' : 'Sepoliaで精算済みです。')
      setPhase('result')
    } else {
      setTarget(null)
      setKeeper(1)
      setPhase(play.phase===footballPhases.centre ? 'inside' : 'attack')
    }
  }

  function kickoff() {
    enableAudio()
    setRefunded(false)
    setGoal(false)
    setTarget(null)
    setKeeper(1)
    if(!live){
      setBalance(b=>b-stake)
      setPhase('attack')
      return
    }
    void run(async()=>{
      await live.kickoff(stake)
      await restore(live,true)
    })
  }

  function cutInside() {
    const apply=(passed:boolean)=>passed ? setPhase('inside') : finish(false,'あと一歩のところでDFに奪われた。')
    if(live) void run(async()=>apply(await live.cut()))
    else apply(roll(3)!==0)
  }

  function shoot(lane:number) {
    if(playing && !busy) void startShot({lane,inside:phase==='inside'})
  }
  const wide = target !== null && !goal && keeper !== target
  const resultTitle = refunded ? '返金済み' : goal ? 'ゴール！' : target === null ? 'ボールを奪われた' : wide ? '枠の外へ' : 'GKがセーブ'
  const verdict = refunded ? 'REFUNDED' : goal ? 'GOAL!' : target === null ? 'TACKLED' : wide ? 'WIDE!' : 'SAVED!'
  return <main className={phase === 'bet' ? "football" : "football match-live"}>
    <header className="matchbar"><strong><i>↗</i> STRIKER <em>RUSH</em></strong><span className="wallet">{live ? 'Sepolia' : sepoliaMode ? 'Sepolia・未接続' : '練習残高'}　{!live && !sepoliaMode && <><b>{balance}</b> RUSH</>}</span>
      {onLogout && phase==='bet' && <button className="football-logout" disabled={busy} onClick={()=>void run(onLogout)}>ログアウト</button>}
    </header>
    <div className="matchgrid">
    <section className={'arena phase-' + phase + (phase === 'result' && goal ? ' scored' : '')} aria-label="ゴール前のピッチ">
      <div className="poster" />
      <Suspense fallback={null}><Stadium phase={phase} target={target} wide={wide} keeper={keeper} goal={goal}/></Suspense>
      {playing && <div className="kick-surface" aria-hidden="true"
        onPointerDown={event=>{
          if(!event.isPrimary || event.button!==0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          gesture.current={id:event.pointerId,x:event.clientX,y:event.clientY}
        }}
        onPointerCancel={()=>{gesture.current=null}}
        onPointerUp={event=>{
          const start=gesture.current
          gesture.current=null
          if(!start || start.id!==event.pointerId) return
          const dx=event.clientX-start.x, rise=start.y-event.clientY
          if(rise<24) return
          shoot(Math.abs(dx)<rise*.33?1:dx<0?0:2)
        }}/>}
      <button className="sound-switch" aria-pressed={muted} aria-label="ミュート" onClick={()=>{enableAudio();audio.current?.mute(!muted);setMuted(!muted)}}>{muted?'音 OFF':'音 ON'}</button>
      {phase==='flight' && <div className="shot-pressure" aria-hidden="true"/>}
      {phase==='cutin' && lockedShot && <div className="shot-cutin">
        <div className="cutin-strip"><div className="cutin-eyes"/></div>
        <div className="cutin-call" role="status"><b>{lanes[lockedShot.lane]}を狙う</b>
          {retry ? <span>判定を取得できませんでした</span> : waiting && <span>シュート判定を待っています…</span>}
        </div>
      </div>}
      <div className="clock"><b>90′</b><span>+3</span></div>
      {phase === 'bet' ? <div className="cover"><span>後半アディショナルタイム</span><h1>LAST<br/><em>SHOT.</em></h1><b>最後のワンチャンス</b></div> : <>
        <div className={'goalframe' + (phase === 'result' && goal ? ' net-hit' : '')}>
          <div className={'guardian ' + (target === null ? 'ready' : 'dive lane-' + keeper)} style={{left: (keeper * 30 + 20) + '%'}}>
            <img src="/football-keeper.webp" alt="装甲グローブを広げて構えるロボットGK" />
          </div>
        </div>
        <div className={'matchball ' + (target !== null ? 'shot' : '')} style={target !== null ? {left: (wide ? (target === 0 ? 15 : 85) : target * 18 + 32) + '%'} : undefined}>⚽</div>
        {phase === 'result' && goal && <div className="goal-salute" aria-hidden="true">
          {Array.from({length:36},(_,i)=><i key={i} style={{
            left: ((i*37)%100)+'%', '--drift': ((i%7-3)*23)+'px',
            '--delay': ((i%9)*.035)+'s', '--spin': (i%2?350:-280)+'deg'
          } as CSSProperties}/>)}
        </div>}
        <div className="playcaption">{phase === 'result' ? verdict : phase === 'flight' ? 'SHOT!' : phase === 'inside' ? 'ONE ON ONE' : 'BREAKAWAY'}</div>
      </>}
    </section>
    <article className="console">
    <div className="stage">{phase === 'bet' ? 'KICK OFF' : phase === 'result' ? 'FULL TIME' : 'SHOOT'}</div>
    {phase === 'bet' && <>
      <h2>ベットを選ぶ</h2>
      {!busy && pwaControls}
      {footballLive && <a className="football-mode" href={sepoliaMode ? '/football?practice=1' : '/football'}>{sepoliaMode ? '練習モード' : 'Sepoliaでプレイ'}</a>}
      {sepoliaMode && !live && connectWallet && <button disabled={busy} onClick={()=>void run(async()=>{
        const chain=await connectWallet()
        setLive(chain)
        await restore(chain,true)
        setBalance(await chain.balance())
      })}>Sepoliaを開始</button>}
      {sepoliaMode && !connectWallet && <p role="status">ログイン情報からウォレットを準備しています…</p>}
      {live && <div className="football-funds">
        <span>残高 {balance} RUSH</span>
        <button disabled={busy} onClick={()=>void run(async()=>{await live.faucet();setBalance(await live.balance())})}>RUSHを受け取る</button>
        <button disabled={busy} onClick={()=>void run(async()=>{await restore(live,true);setBalance(await live.balance())})}>状態を更新</button>
      </div>}
      <div className="controls">{[1,2,5].map(n => <button key={n} disabled={balance < n} aria-pressed={n === stake} onClick={() => setStake(n)}><strong>{n}</strong><small>RUSH</small></button>)}</div>
      <details className="shot-rules"><summary>シュートと切り込みのルール</summary>
        <p>右サイドからはGKの逆を突いても、枠に入る確率は50%。中央への切り込みは3回に2回成功し、成功後はGKの逆を突けばゴールです。</p>
      </details>
      <div className="receipt"><span>ゴール配当 <small>元本込み</small></span><b>{stake * 2} RUSH</b><span>失敗時の損失</span><b>−{stake} RUSH</b></div>
      <button disabled={busy || (sepoliaMode && !live) || balance < stake} onClick={kickoff}>キックオフ　→</button>
    </>}
    {phase==='cutin' && retry && lockedShot && <button onClick={()=>void startShot(lockedShot)}>判定を再試行</button>}
    {busy && <p role="status">Sepoliaで処理中…</p>}
    {error && <p role="alert">{error}</p>}
    {error && live && playing && <button disabled={busy} onClick={()=>void run(async()=>{await restore(live,true)})}>状態を更新</button>}
    {phase === 'flight' && <h2 role="status">シュート！</h2>}
    {playing && <>
      <p className="kick-tip">上にフリックしてシュート</p>
      <div className="controls aim-buttons">{lanes.map((name,i) => <button key={name} aria-label={name + 'へ打つ'} onClick={() => shoot(i)}><strong>{['↖','↑','↗'][i]}</strong><small>{name}</small></button>)}</div>
      {phase === 'attack' && <button disabled={busy} onClick={cutInside}><span>↖　中央へ切り込む</span><small>成功率 2/3</small></button>}
    </>}
    {phase === 'inside' && <p className="inside-note">枠内は確実。GKの逆を狙え。</p>}
    {phase === 'result' && <section aria-live="polite"><h2>{resultTitle}</h2><p>{message}</p><p className={goal ? 'return-win' : 'return-loss'}>{refunded ? '0' : (goal ? '+' : '−')+stake} RUSH</p>
      <dl className="shot-ledger"><div><dt>ベット</dt><dd>{stake} RUSH</dd></div><div><dt>受取額</dt><dd>{refunded ? stake : goal ? stake * 2 : 0} RUSH</dd></div></dl><button disabled={busy} onClick={() => {if(live){void run(async()=>{
        setBalance(await live.balance());setPhase('bet');setTarget(null)
      });return} if (!balance) setBalance(30); setStake(balance === 0 ? 2 : Math.min(stake, balance >= 5 ? 5 : balance >= 2 ? 2 : 1)); setKeeper(1); setPhase('bet')}}>{live || balance ? 'もう一度挑戦' : '30枚で練習を再開'}</button></section>}
    </article></div>
  </main>
}
