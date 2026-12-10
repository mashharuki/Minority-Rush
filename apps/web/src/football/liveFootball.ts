import { createPublicClient, encodeFunctionData, http, isAddress, type Abi, type Address, type Hex } from 'viem'
import { sepolia } from 'viem/chains'
import abi from '@/contracts/football-abi.json'
import abis from '@/contracts/abi.json'
import deployment from '@/contracts/football.sepolia.json'
import { env } from '@/lib/env'
import { createFheSdk } from '@/lib/fheSdk'
import type { Session } from '@/lib/session'

const address = import.meta.env.VITE_FOOTBALL_ADDRESS || deployment.football
const token = import.meta.env.VITE_FOOTBALL_CHIP_ADDRESS || deployment.rushChip
export const footballLive = !env.forceDemo && isAddress(address) && isAddress(token)
export const footballPhases = { funding: 1, wing: 2, cutting: 3, centre: 4, shooting: 5, ended: 6 } as const

export async function connectFootball(session: Session) {
  const rpc = createPublicClient({ chain:sepolia, transport:http(env.rpcUrl) })
  const sdk = await createFheSdk(session)
  const game = address as Address
  const chip = token as Address
  const read = <T,>(functionName:string,args:unknown[]=[]) =>
    rpc.readContract({address:game,abi:abi as Abi,functionName,args}) as Promise<T>
  const readChip = <T,>(functionName:string,args:unknown[]=[]) =>
    rpc.readContract({address:chip,abi:abis.rushChipAbi as Abi,functionName,args}) as Promise<T>
  const send = (to:Address, contract:Abi, functionName:string,args:unknown[]=[]) =>
    session.send([{to,data:encodeFunctionData({abi:contract,functionName,args})}],()=>{})
  const gameTx = (name:string,args:unknown[])=>send(game,abi as Abi,name,args)
  const chipTx = (name:string,args:unknown[]=[])=>send(chip,abis.rushChipAbi as Abi,name,args)
  const player = session.account
  if ((await read<Address>('chip')).toLowerCase() !== chip.toLowerCase()) throw new Error('RUSHアドレスの設定が一致しません。')

  async function current() {
    const id = await read<bigint>('latestPlay',[player])
    if (!id) return null
    const [,stake,deadline,phase,lane,,,check,dive,outcome,keeperLane] =
      await read<readonly [Address,bigint,bigint,number,number,Hex,Hex,Hex,Hex,number,number]>('plays',[id])
    return {id,stake:Number(stake),deadline,phase,lane,check,dive,outcome,keeperLane}
  }
  const flag = (v:unknown)=>v === true || v === 1n
  async function reconcile(name:string,args:unknown[],id:bigint,from:number) {
    try { await gameTx(name,args) }
    catch (error) {
      const changed=await current()
      if (changed?.id!==id || changed.phase===from) throw error
    }
  }

  return {
    player,
    current,
    async balance() {
      const handle=await readChip<Hex>('confidentialBalanceOf',[player])
      if (/^0x0+$/.test(handle)) return 0
      await sdk.permits.grantPermit([chip])
      const values=await sdk.decryption.decryptValues([{encryptedValue:handle,contractAddress:chip}])
      return Number(values[handle])
    },
    async faucet() { await chipTx('faucet') },
    async kickoff(stake:number) {
      if (!(await readChip<boolean>('isOperator',[player,game]))) {
        await chipTx('setOperator',[game,(await rpc.getBlock()).timestamp+86400n])
      }
      const prior=await current()
      if (!prior || prior.phase===footballPhases.ended) {
        await gameTx('kickoff',[BigInt(stake)])
      }
      return current()
    },
    async fund() {
      const p=await current()
      if (p?.phase===footballPhases.funding) {
        const result=await sdk.decryption.decryptPublicValues([p.check])
        await reconcile('confirmFunds',[p.id,flag(result.clearValues[p.check]),result.decryptionProof],p.id,p.phase)
      }
      return current()
    },
    async expire() {
      const p=await current()
      if (p && [1,2,4].includes(p.phase) && (await rpc.getBlock()).timestamp>p.deadline) {
        await reconcile('expire',[p.id],p.id,p.phase)
      }
      return current()
    },
    async cut() {
      let p=await current()
      if (p?.phase===footballPhases.wing) {
        await reconcile('cutInside',[p.id],p.id,p.phase)
        p=await current()
      }
      if (p?.phase===footballPhases.cutting) {
        const result=await sdk.decryption.decryptPublicValues([p.check])
        await reconcile('resolveCut',[p.id,flag(result.clearValues[p.check]),result.decryptionProof],p.id,p.phase)
      }
      const settled=await current()
      if (settled?.phase===footballPhases.centre) return true
      if (settled?.phase===footballPhases.ended && settled.outcome===3) return false
      throw new Error('切り込みの判定を取得できませんでした。')
    },
    async shoot(lane:number,signal:AbortSignal) {
      let p=await current()
      if (p && [footballPhases.wing,footballPhases.centre].some(phase=>phase===p!.phase)) {
        await reconcile('shoot',[p.id,lane],p.id,p.phase)
        p=await current()
      }
      if (!p || p.lane!==lane) throw new Error('確定済みのシュート方向と一致しません。再接続して再開してください。')
      if (p.phase===footballPhases.shooting) {
        const result=await sdk.decryption.decryptPublicValues([p.dive,p.check])
        signal.throwIfAborted()
        await reconcile('resolveShot',[p.id,Number(result.clearValues[p.dive]),flag(result.clearValues[p.check]),result.decryptionProof],p.id,p.phase)
        p=await current()
      }
      if (p?.phase!==footballPhases.ended || p.outcome>2) throw new Error('シュートの精算を確認できませんでした。')
      return {dive:p.keeperLane,wide:p.outcome===2}
    },
  }
}

export type LiveFootball = Awaited<ReturnType<typeof connectFootball>>
