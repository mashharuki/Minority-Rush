import * as T from 'three'

// Local -Z is the direction of attack. Each limb rotates at its joint.
export function runner(kit: number, assets: T.Texture[], sheet: T.Texture) {
  const body = new T.Group()
  const shirt = new T.MeshStandardMaterial({color:kit})
  const shorts = new T.MeshStandardMaterial({color:0x142134})
  const socks = new T.MeshStandardMaterial({color:0xf4efe1})
  const skin = new T.MeshStandardMaterial({color:0xab7555})
  function shape(parent:T.Group, material:T.Material,x:number,y:number,z:number,w:number,h:number,d:number) {
    const mesh=new T.Mesh(new T.SphereGeometry(1,12,10),material)
    mesh.scale.set(w,h,d)
    mesh.position.set(x,y,z)
    parent.add(mesh)
  }
  function joint(parent:T.Group,x:number,y:number,z:number) {
    const pivot=new T.Group()
    pivot.position.set(x,y,z)
    parent.add(pivot)
    return pivot
  }
  shape(body,shirt,0,1.08,-.04,.25,.34,.16)
  shape(body,shorts,0,.82,0,.22,.16,.15)
  shape(body,skin,0,1.55,-.09,.135,.16,.13)
  shape(body,shorts,0,1.65,-.075,.14,.085,.14)
  const attacking=kit===0x216bff
  const trim=new T.MeshStandardMaterial({color:attacking?0xc9ff38:0xffd9ab,roughness:.42})
  const hair=new T.MeshStandardMaterial({color:attacking?0x202946:0x422d25})
  for(let i=-2;i<=2;i++){
    const lock=new T.Mesh(new T.ConeGeometry(.066,.16,4),hair)
    lock.position.set(i*.043,1.71-Math.abs(i)*.014,-.06)
    lock.rotation.set(.65,0,-.52)
    body.add(lock)
  }
  // Raised shirt printing follows the back-facing match camera.
  const segments=[[0,.08,.062,.016],[.029,.04,.015,.075],[.029,-.04,.015,.075],
    [0,-.08,.062,.016],[-.029,-.04,.015,.075],[-.029,.04,.015,.075],[0,0,.062,.016]]
  const digits=attacking?[[0,1,2,3,4,5],[0,1,2,3,5,6]]:[[0,1,2,3,4,5],[1,2,5,6]]
  digits.forEach((digit,index)=>digit.forEach(id=>{
    const [x,y,w,h]=segments[id]
    const mark=new T.Mesh(new T.BoxGeometry(w,h,.012),socks)
    mark.position.set(x+(index-.5)*.086,1.13+y,.12)
    body.add(mark)
  }))
  const limbs=[-1,1].map(side=>{
    const hip=joint(body,side*.13,.81,0)
    shape(hip,shorts,0,-.14,0,.105,.19,.11)
    const knee=joint(hip,0,-.36,0)
    shape(knee,socks,0,-.17,0,.065,.18,.07)
    shape(knee,trim,0,-.34,-.055,.085,.065,.15)
    const shoulder=joint(body,side*.225,1.29,-.04)
    shape(shoulder,shirt,side*.025,-.09,0,.085,.125,.09)
    shape(shoulder,trim,side*.03,-.145,0,.085,.032,.088)
    shape(shoulder,skin,side*.04,-.25,-.05,.06,.12,.07)
    shape(shoulder,skin,side*.04,-.31,-.14,.055,.06,.115)
    return {hip,knee,shoulder,side}
  })
  const fallback = new T.Group()
  fallback.add(...body.children.slice())
  body.add(fallback)
  const loader = new T.TextureLoader()
  function figure(file:string) {
    const map = loader.load('/football-' + file + '.webp')
    map.colorSpace = T.SRGBColorSpace
    assets.push(map)
    const material = new T.MeshBasicMaterial({map, transparent:true, alphaTest:.06, side:T.DoubleSide})
    const mesh = new T.Mesh(new T.PlaneGeometry(1,1),material)
    mesh.visible=false
    body.add(mesh)
    return {mesh,map}
  }
  const dribble=figure(attacking?'forward':'marker')
  // All cels share the same ground line. Keep the plant foot at that line
  // while interpolating the weight transfer between drawn poses.
  const animationMaterial=new T.MeshBasicMaterial({map:sheet,transparent:true,alphaTest:.06,side:T.DoubleSide})
  const drawing=new T.Mesh(new T.PlaneGeometry(1,1,1,8),animationMaterial)
  const vertices=drawing.geometry.getAttribute('position')
  const rest=new Float32Array(vertices.array)
  const uv=drawing.geometry.getAttribute('uv')
  const baseUV=new Float32Array(uv.array)
  let lastCell=-1
  body.add(drawing)
  function pose(stride:number,effort:number,kick:number,shotMs=-1) {
    const height=attacking?1.95:1.86
    const shooting=attacking && shotMs>=0 && shotMs<710
    const useSheet=Boolean(sheet.image)
    fallback.visible=!useSheet && !dribble.map.image
    drawing.visible=useSheet
    dribble.mesh.visible=!fallback.visible && !useSheet
    if(useSheet){
      // Preserve the contact cel at 185 ms, in sync with the ball and kick sound.
      let frame=Math.floor(stride*16/(2*Math.PI))%16
      if(shooting){
        if(shotMs<85) frame=Math.floor(4*shotMs/85)
        else if(shotMs<185) frame=4+Math.floor(4*(shotMs-85)/100)
        else if(shotMs<300) frame=8+Math.floor(4*(shotMs-185)/115)
        else frame=12+Math.floor(4*T.MathUtils.smoothstep(shotMs,300,710))
        frame=Math.min(15,frame)
      }
      const cell=(shooting?16:attacking?0:32)+frame
      if(cell!==lastCell){
        for(let i=0;i<uv.count;i++){
          uv.setXY(i,(cell%8+baseUV[2*i])/8,(5-Math.floor(cell/8)+baseUV[2*i+1])/6)
        }
        uv.needsUpdate=true
        lastCell=cell
      }
      drawing.scale.set(height,height,1)
      drawing.position.y=height/2+Math.abs(Math.sin(stride))*.018*effort
      // Keep the back number readable at oblique angles while retaining
      // the player's heading. The upper body leads over the planted boot.
      drawing.rotation.y=-.28*body.rotation.y
      // Upper body leads the turn; the planted boot stays anchored.
      for(let i=0;i<vertices.count;i++){
        const weight=rest[i*3+1]+.5
        vertices.setX(i,rest[i*3]+weight*weight*(Math.sin(stride)*.024*effort-Math.sin(body.rotation.y)*(.14+.035*kick)))
      }
      vertices.needsUpdate=true
      return
    }
    if(dribble.mesh.visible){
      dribble.mesh.scale.set(height*dribble.map.image.width/dribble.map.image.height,height,1)
      dribble.mesh.position.y=height*.5
      dribble.mesh.rotation.y=-.28*body.rotation.y
      return
    }
    for(const {hip,knee,shoulder,side} of limbs){
      const swing=Math.sin(stride)*side*effort
      hip.rotation.x= .55*swing+(side===1?kick*1.6:-.16*Math.abs(kick))
      knee.rotation.x=-Math.max(0,-swing)*.9+(side===1?Math.min(kick,0)*1.1:0)
      shoulder.rotation.x=-.66*swing-side*kick*.65
      shoulder.rotation.z=side*Math.abs(kick)*.72
    }
  }
  return {body,pose}
}
