// Generated stadium ambience and contact sounds; no audio downloads on kickoff.
export function matchSound() {
  const ctx = new AudioContext()
  const master = ctx.createGain()
  master.gain.value = .7
  master.connect(ctx.destination)
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const samples = buffer.getChannelData(0)
  for (let i=0; i<samples.length; i++) samples[i] = Math.random()*2-1
  function noise(frequency:number, level:number, duration:number, delay=0) {
    const start=ctx.currentTime+delay
    const source=ctx.createBufferSource(), filter=ctx.createBiquadFilter(), env=ctx.createGain()
    source.buffer=buffer
    filter.type='bandpass'
    filter.frequency.value=frequency
    env.gain.setValueAtTime(.0001,start)
    env.gain.exponentialRampToValueAtTime(level,start+Math.min(.08,duration/4))
    env.gain.exponentialRampToValueAtTime(.0001,start+duration)
    source.connect(filter).connect(env).connect(master)
    source.start(start); source.stop(start+duration)
  }
  const crowd=ctx.createBufferSource(), rumble=ctx.createBiquadFilter(), bed=ctx.createGain()
  crowd.buffer=buffer; crowd.loop=true
  rumble.type='lowpass'; rumble.frequency.value=850
  bed.gain.value=0
  crowd.connect(rumble).connect(bed).connect(master); crowd.start()
  return {
    resume:()=>ctx.resume().catch(()=>{}),
    mute:(value:boolean)=>master.gain.setTargetAtTime(value?0:.7,ctx.currentTime,.012),
    crowd:(active:boolean)=>bed.gain.setTargetAtTime(active?.11:0,ctx.currentTime,.035),
    step:()=>noise(2100,.18,.095),
    kick:()=>{
      const thump=ctx.createOscillator(), envelope=ctx.createGain()
      const now=ctx.currentTime
      thump.frequency.setValueAtTime(155,now)
      thump.frequency.exponentialRampToValueAtTime(52,now+.14)
      envelope.gain.setValueAtTime(.32,now)
      envelope.gain.exponentialRampToValueAtTime(.001,now+.18)
      thump.connect(envelope).connect(master)
      thump.start(now); thump.stop(now+.18)
      noise(145,.8,.15); noise(1600,.68,.07); noise(2400,.26,.32,.05)
    },
    save:()=>noise(460,.9,.15),
    cheer:()=>{noise(770,.82,1.8);noise(1540,.4,1.45,.1)},
    close:()=>{void ctx.close()}
  }
}
