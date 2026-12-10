import { useEffect, useRef } from 'react'
import * as T from 'three'
import { runner } from './Runner'

interface MatchView {
  phase: string
  target: number | null
  keeper: number
  wide: boolean
  goal: boolean
}

function makeTurf() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const brush = canvas.getContext('2d')!
  brush.fillStyle = '#285d35'
  brush.fillRect(0, 0, 512, 512)
  brush.fillStyle = '#316a3e'
  brush.fillRect(0, 0, 512, 256)
  for (let i = 0; i < 65000; i++) {
    brush.fillStyle = i % 2 ? '#a3c97855' : '#08261655'
    brush.fillRect(Math.random() * 512, Math.random() * 512, .8, 1 + Math.random() * 3)
  }
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.repeat.set(10, 4)
  return texture
}

export default function Stadium(props: MatchView) {
  const host = useRef<HTMLDivElement>(null)
  const state = useRef(props)
  useEffect(() => { state.current = props }, [props])

  useEffect(() => {
    const el = host.current!
    let renderer: T.WebGLRenderer
    try { renderer = new T.WebGLRenderer({ alpha: true, antialias: true }) }
    catch { return }
    el.appendChild(renderer.domElement)
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75))
    const scene = new T.Scene()
    scene.fog = new T.FogExp2(0x315468, .022)
    const camera = new T.PerspectiveCamera(42, 1, .05, 100)
    const turf = makeTurf()
    const assets: T.Texture[] = [turf]
    turf.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy())
    const standMap=new T.TextureLoader().load('/football-endstand.webp')
    standMap.colorSpace=T.SRGBColorSpace
    assets.push(standMap)
    // Anchor the front barrier at pitch level, so the stand moves in perspective.
    const stand=new T.Mesh(new T.PlaneGeometry(48,22),new T.MeshBasicMaterial({map:standMap,fog:false}))
    stand.position.set(0,11,-19)
    scene.add(stand)
    const ground = new T.Mesh(new T.PlaneGeometry(72, 48), new T.MeshStandardMaterial({map:turf, roughness:.93}))
    ground.rotation.x = -Math.PI / 2
    ground.position.z = 3
    scene.add(ground)
    scene.add(new T.HemisphereLight(0xd9e8ff, 0x627747, 1.35))
    const flood = new T.DirectionalLight(0xfff4db, 2.2)
    flood.position.set(7, 10, -6)
    scene.add(flood)

    const white = new T.MeshStandardMaterial({color:0xecf8fa, metalness:.25, roughness:.4})
    function bar(x:number,y:number,z:number,w:number,h:number,d:number) {
      const mesh = new T.Mesh(new T.BoxGeometry(w,h,d), white)
      mesh.position.set(x,y,z)
      scene.add(mesh)
    }
    const halfWidth = 4.45, goalHeight = 2.97
    for (const x of [-halfWidth,halfWidth]) bar(x,goalHeight/2,0,.11,goalHeight,.11)
    bar(0,goalHeight,0,2*halfWidth+.11,.11,.11)
    bar(0,.007,0,40,.012,.065)
    bar(0,.007,5.5,18.3,.012,.065)
    for (const x of [-9.15,9.15]) bar(x,.007,2.75,.065,.012,5.5)
    const vertices:number[] = []
    for(let i=0;i<=48;i++){
      const x=(i/48-.5)*2*halfWidth
      vertices.push(x,0,-1.4,x,goalHeight,-.85,x,goalHeight,-.85,x,goalHeight,0)
    }
    for(let i=0;i<=16;i++){
      const y=i/16*goalHeight, z=-1.4+.55*i/16
      vertices.push(-halfWidth,y,z,halfWidth,y,z)
      for(const x of [-halfWidth,halfWidth]) vertices.push(x,y,z,x,y,0)
    }
    const net = new T.LineSegments(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(vertices,3)),new T.LineBasicMaterial({color:0xe0eeff,transparent:true,opacity:.48}))
    scene.add(net)

    const keeperTexture = new T.TextureLoader().load('/football-keeper.webp')
    keeperTexture.colorSpace = T.SRGBColorSpace
    assets.push(keeperTexture)
    const guard = new T.Sprite(new T.SpriteMaterial({map:keeperTexture,depthWrite:false}))
    guard.scale.set(2.7,2.25,1)
    scene.add(guard)
    const motionSheet=new T.TextureLoader().load('/football-motion-smooth.webp')
    motionSheet.colorSpace=T.SRGBColorSpace
    assets.push(motionSheet)
    const striker=runner(0x216bff,assets,motionSheet)
    const defender=runner(0xc52e40,assets,motionSheet)
    scene.add(striker.body,defender.body)
    const ball = new T.Group()
    const shell = new T.Mesh(new T.SphereGeometry(.19,32,24),new T.MeshStandardMaterial({color:0xf7f5e7,roughness:.48}))
    ball.add(shell)
    const panel = new T.CircleGeometry(.067,5)
    const leather = new T.MeshStandardMaterial({color:0x132135})
    const golden = (1+Math.sqrt(5))/2
    for(const a of [-1,1]) for(const b of [-golden,golden]) {
      for(const direction of [[0,a,b],[a,b,0],[b,0,a]]){
        const patch = new T.Mesh(panel,leather)
        const normal = new T.Vector3(...direction).normalize()
        patch.position.copy(normal).multiplyScalar(.185)
        patch.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),normal)
        ball.add(patch)
      }
    }
    scene.add(ball)
    // Tapered strips share the ball trajectory, including shots outside the posts.
    const trails = [0x2280ff,0x96fbff].map(color => {
      const geometry = new T.BufferGeometry()
      geometry.setAttribute('position',new T.Float32BufferAttribute(new Float32Array(16*6),3))
      const indices:number[]=[]
      for(let i=0;i<15;i++){const a=2*i;indices.push(a,a+1,a+2,a+1,a+3,a+2)}
      geometry.setIndex(indices)
      const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({color,side:T.DoubleSide,transparent:true,depthWrite:false,blending:T.AdditiveBlending}))
      mesh.frustumCulled=false
      scene.add(mesh)
      return mesh
    })
    const burst=new T.Group()
    const sparkMaterial=new T.MeshBasicMaterial({color:0x94fcff,transparent:true,depthWrite:false})
    const spike=new T.ConeGeometry(.037,.48,4)
    for(let i=0;i<12;i++){
      const shard=new T.Mesh(spike,sparkMaterial)
      const angle=i*Math.PI/6
      shard.rotation.z=-angle
      shard.position.set(Math.sin(angle)*.39,Math.cos(angle)*.39,.08*(i%3))
      burst.add(shard)
    }
    scene.add(burst)
    const shockwave = new T.Mesh(
      new T.RingGeometry(.84,1,56),
      new T.MeshBasicMaterial({color:0xb4ffff,transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending})
    )
    scene.add(shockwave)
    const direction = new T.Vector3()
    const ringNormal = new T.Vector3(0,0,1)
    const shadeCanvas=document.createElement('canvas')
    shadeCanvas.width=shadeCanvas.height=64
    const shadeBrush=shadeCanvas.getContext('2d')!
    const falloff=shadeBrush.createRadialGradient(32,32,1,32,32,32)
    falloff.addColorStop(0,'rgba(6,18,15,.74)')
    falloff.addColorStop(.42,'rgba(6,18,15,.44)')
    falloff.addColorStop(1,'rgba(6,18,15,0)')
    shadeBrush.fillStyle=falloff
    shadeBrush.fillRect(0,0,64,64)
    const shadeMap=new T.CanvasTexture(shadeCanvas)
    assets.push(shadeMap)
    const shadow = new T.Mesh(new T.PlaneGeometry(.72,.72),new T.MeshBasicMaterial({map:shadeMap,transparent:true,depthWrite:false}))
    shadow.rotation.x=-Math.PI/2
    scene.add(shadow)
    const playerShadows=[striker,defender].map(()=>{
      const disc=shadow.clone()
      disc.scale.set(1.6,2.6,1)
      disc.rotation.z=-.5
      scene.add(disc)
      return disc
    })
    const keeperShadow=shadow.clone()
    keeperShadow.scale.set(3.1,1.25,1)
    scene.add(keeperShadow)
    const resize = new ResizeObserver(() => {
      const {clientWidth:w,clientHeight:h}=el
      if(!w || !h) return
      camera.aspect=w/h
      camera.fov=T.MathUtils.radToDeg(2*Math.atan(Math.tan(T.MathUtils.degToRad(21))*Math.max(1,1.16/camera.aspect)))
      camera.updateProjectionMatrix()
      renderer.setSize(w,h,false)
    })
    resize.observe(el)
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let previous='', launch=0, originX=2.5, originZ=6.6
    let entered=0, startX=0, startZ=0, stride=0
    let lastFrame=0
    let disposed=false
    renderer.setAnimationLoop(now => {
      if(disposed || document.hidden) return
      const dt=Math.min(.08,(now-lastFrame)/1000)
      lastFrame=now
      const {phase,target,keeper,wide,goal}=state.current
      if(phase!==previous && phase==='flight') launch=now
      if(phase!==previous){
        entered=now
        startX=phase==='attack'?3.5:originX
        startZ=phase==='attack'?9:originZ
      }
      previous=phase
      const active=phase==='inside' || phase==='attack'
      const progress=motion.matches?1:Math.min(1,(now-entered)/1100)
      const ease=T.MathUtils.smoothstep(progress,0,1)
      if(active){
        originX=T.MathUtils.lerp(startX,phase==='inside'?.15:2.5,ease)
        originZ=T.MathUtils.lerp(startZ,phase==='inside'?4.8:6.6,ease)
        stride=motion.matches?0:4*Math.PI*ease
      }
      const shot=target!==null && (phase==='flight' || phase==='result')
      const elapsed=now-launch
      // Hold contact for 50 ms, then accelerate away while preserving the glove cue at 785 ms.
      const flight=T.MathUtils.clamp((elapsed-235)/550,0,1)
      const t=shot ? (phase==='result' || motion.matches ? 1 : 1-(1-flight)**1.4) : 0
      const endX=wide ? (target===0?-halfWidth-.85:halfWidth+.85) : ((target??1)-1)*halfWidth*.74
      ball.position.set(T.MathUtils.lerp(originX,endX,t),.19+Math.sin(t*Math.PI)*.85+t*1.12,T.MathUtils.lerp(originZ,goal?-1:.3,t))
      const effects=phase==='flight' && !motion.matches && elapsed>=185 && t<1
      burst.visible=effects && t<.28
      const pulse=T.MathUtils.clamp((elapsed-185)/290,0,1)
      shockwave.visible=effects && pulse<1
      if(shockwave.visible){
        direction.set(endX-originX,1.2,-originZ).normalize()
        shockwave.quaternion.setFromUnitVectors(ringNormal,direction)
        shockwave.position.set(originX,.3,originZ).addScaledVector(direction,pulse*.55)
        shockwave.scale.setScalar(.18+1.25*(1-(1-pulse)**2))
        shockwave.material.opacity=(1-pulse)*.92
      }
      if(burst.visible){
        burst.position.set(originX,.24,originZ)
        burst.quaternion.copy(camera.quaternion)
        burst.scale.setScalar(.55+t*5)
        sparkMaterial.opacity=1-t/.28
      }
      if(shot && !goal && !wide && !motion.matches && elapsed>=775 && elapsed<925){
        burst.visible=true
        burst.position.copy(ball.position)
        burst.scale.setScalar(.5+(elapsed-775)/200)
        sparkMaterial.opacity=1-(elapsed-775)/150
      }
      trails.forEach((trail,layer)=>{
        trail.visible=effects
        if(!effects) return
        const positions=trail.geometry.getAttribute('position')
        for(let i=0;i<16;i++){
          const fraction=i/15
          const age=Math.max(0,t-(1-fraction)*(.38-layer*.06))
          const x=T.MathUtils.lerp(originX,endX,age)
          const y=.19+Math.sin(age*Math.PI)*.85+age*1.12
          const z=T.MathUtils.lerp(originZ,goal?-1:.3,age)
          const radius=(layer?.045:.14)*fraction
          positions.setXYZ(2*i,x,y-radius,z)
          positions.setXYZ(2*i+1,x,y+radius,z)
        }
        positions.needsUpdate=true
        trail.material.opacity=Math.min(1,(1-t)*8)
      })
      const running=active && progress<1 && !motion.matches
      const effort=running?Math.sin(Math.PI*progress):0
      const touch=Math.abs(Math.sin(stride))*.18*effort
      ball.position.z-=touch
      ball.position.y+=touch*.28
      ball.rotation.x=-t*10-(running?stride:0)
      striker.body.visible=defender.body.visible=phase!=='bet'
      // Local forward is -Z. Turn towards the run or shot, with the ball
      // just ahead of the right boot in the player's own coordinate system.
      const carryX=phase==='inside'?.15:2.5
      const carryZ=phase==='inside'?4.8:6.6
      const runYaw=Math.atan2(startX-carryX,startZ-carryZ)
      const goalYaw=Math.atan2(originX,originZ)
      const carryYaw=T.MathUtils.lerp(runYaw,goalYaw,T.MathUtils.smoothstep(progress,.7,1))
      const shotYaw=Math.atan2(originX-endX,originZ-(goal?-1:.3))
      const desiredYaw=shot?shotYaw:active?carryYaw:goalYaw
      const turn=motion.matches?1:1-Math.exp(-dt*(shot?22:11))
      striker.body.rotation.y=T.MathUtils.lerp(striker.body.rotation.y,desiredYaw,turn)
      const yaw=striker.body.rotation.y
      striker.body.position.set(
        originX-.24*Math.cos(yaw)+.4*Math.sin(yaw),.015+touch*.15,
        originZ+.24*Math.sin(yaw)+.4*Math.cos(yaw))
      let kick=0
      if(shot && !motion.matches && elapsed<710){
        if(elapsed<140) kick=-T.MathUtils.smoothstep(elapsed,0,140)
        else if(elapsed<235) kick=-1+2*T.MathUtils.smoothstep(elapsed,140,235)
        else kick=1-T.MathUtils.smoothstep(elapsed,235,710)
      }
      striker.body.rotation.z=-kick*.065
      const poseTime=elapsed<185 ? elapsed : elapsed<235 ? 185 : elapsed-50
      striker.pose(stride,effort,kick,shot && !motion.matches ? poseTime : -1)
      const tackled=phase==='result' && target===null
      defender.body.position.set(originX-(tackled?.28:1.65),.015,originZ+(tackled?0:.8))
      const chaseYaw=Math.atan2(defender.body.position.x-originX,defender.body.position.z-originZ)
      const defenderYaw=T.MathUtils.lerp(chaseYaw,carryYaw,effort*.7)
      defender.body.rotation.y=T.MathUtils.lerp(defender.body.rotation.y,defenderYaw,turn)
      defender.pose(stride+1,.9*effort,0)
      ;[striker,defender].forEach((player,i)=>{
        playerShadows[i].visible=player.body.visible
        playerShadows[i].position.set(player.body.position.x-.16,.02,player.body.position.z+.25)
      })
      shadow.position.set(ball.position.x,.017,ball.position.z)
      const dive=T.MathUtils.smoothstep(t,.16,.95)
      guard.position.set((keeper-1)*halfWidth*.72*dive,1.12+.34*dive,.38)
      keeperShadow.position.set(guard.position.x-.16,.015,guard.position.z+.22)
      guard.material.rotation=-(keeper-1)*.9*dive + (!shot && !motion.matches ? Math.sin(now*.003)*.035 : 0)
      net.scale.z=1+(goal && shot ? Math.sin(Math.PI*T.MathUtils.smoothstep(t,.8,1))*.23 : 0)
      camera.position.set(.65+originX*.54,2.2+touch*.11,originZ+4.8-t*1.4)
      const push=shot && !motion.matches ? T.MathUtils.smoothstep(t,0,.8) : 0
      const recoil=effects ? Math.sin(Math.PI*pulse)*(1-pulse) : 0
      camera.position.x+=recoil*.14+(endX*.20)*push
      camera.position.z-=push*2.1
      camera.position.y-=push*.25
      camera.lookAt(.25+endX*.37*push,1.15+recoil*.08,1.5-push)
      camera.rotateZ(-recoil*.035)
      renderer.render(scene,camera)
      if(keeperTexture.image && !el.dataset.ready) el.dataset.ready='true'
    })
    const lost=()=>{delete el.dataset.ready;renderer.setAnimationLoop(null)}
    renderer.domElement.addEventListener('webglcontextlost',lost)
    return () => {
      disposed=true
      renderer.setAnimationLoop(null)
      resize.disconnect()
      renderer.domElement.removeEventListener('webglcontextlost',lost)
      const geometries=new Set<T.BufferGeometry>(), materials=new Set<T.Material>()
      scene.traverse(node=>{
        if(node instanceof T.Mesh || node instanceof T.LineSegments){geometries.add(node.geometry);materials.add(node.material)}
      })
      geometries.forEach(g=>g.dispose())
      materials.forEach(m=>m.dispose())
      guard.material.dispose()
      assets.forEach(texture=>texture.dispose())
      renderer.dispose()
      renderer.domElement.remove()
      delete el.dataset.ready
    }
  }, [])
  return <div className="stadium-render" ref={host} aria-hidden="true"/>
}
