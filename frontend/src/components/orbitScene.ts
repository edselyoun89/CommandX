import * as T from 'three'
export function mountOrbit(
  host: HTMLDivElement,
  initialPause: boolean,
  pixels: Uint8ClampedArray,
  context: WebGL2RenderingContext,
) {
  const pi = Math.PI,
    TAU = 2 * pi,
    rad = 2.68
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(33, 1, 0.1, 80)
  camera.position.z = 12
  const a = new T.Group(),
    b = new T.Group()
  scene.add(a)
  a.add(b)
  const travellers: T.CatmullRomCurve3[] = []
  function mesh(parent: T.Group, geometry: T.BufferGeometry, material: T.Material, ...pos: number[]) {
    const obj = new T.Mesh(geometry, material)
    if (pos.length) obj.position.fromArray(pos)
    parent.add(obj)
    return obj
  }
  const xyz: number[] = [],
    sea: number[] = []
  function pt(lon: number, lat: number, r = rad) {
    let x = (lon * pi) / 180,
      y = (lat * pi) / 180
    return new T.Vector3(r * Math.sin(x) * Math.cos(y), r * Math.sin(y), r * Math.cos(x) * Math.cos(y))
  }
  const count = host.clientWidth < 540 ? 53000 : 92000
  for (let i = 0; i < count; i++) {
    let lat = (Math.asin((2 * (i + 0.5)) / count - 1) * 180) / pi,
      lon = ((i * 137.507764) % 360) - 180
    let offset = (Math.floor(800 + (lon * 800) / 180) + 1600 * Math.floor(400 - (lat * 400) / 180)) * 4
    if (pixels[offset + 3] > 100) xyz.push(...pt(lon, lat).toArray())
    else if (i % 3 === 0) sea.push(...pt(lon, lat).toArray())
  }
  for (let [arr, c, s] of [
    [xyz, 0x9de2ff, 0.017],
    [sea, 0x335778, 0.01],
  ] as const) {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(arr, 3))
    b.add(new T.Points(geo, new T.PointsMaterial({ color: c, size: s })))
  }
  mesh(
    b,
    new T.SphereGeometry(rad - 0.02, 80, 56),
    new T.ShaderMaterial({
      vertexShader:
        'varying vec3 v; void main(){v=normalMatrix*normal; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:
        'varying vec3 v;void main(){float rim=pow(1.-abs(normalize(v).z),2.6);gl_FragColor=vec4(vec3(.022,.075,.132)+vec3(.03,.41,.61)*rim,1.);}',
    }),
  )
  // Batch lines by coordinate system and material, instead of drawing each arc separately.
  const batches = new Map<string, T.LineSegments>()
  const line = (parent: T.Object3D, points: T.Vector3[], color: number, opacity: number) => {
    const key = parent.id + '-' + color
    let lines = batches.get(key)
    if (!lines) {
      lines = new T.LineSegments(
        new T.BufferGeometry(),
        new T.LineBasicMaterial({ color, transparent: true, opacity }),
      )
      lines.userData.vertices = []
      batches.set(key, lines)
      parent.add(lines)
    }
    const coords = lines.userData.vertices
    for (let i = 1; i < points.length; i++) coords.push(points[i - 1], points[i])
  }
  for (let i = 0; i < 18; i++)
    line(
      b,
      Array.from({ length: 129 }, (_, k) => pt(i * 20, (k * 180) / 128 - 90, rad + 0.006)),
      0x4486a5,
      0.26,
    )
  for (let i = -5; i < 6; i++)
    line(
      b,
      Array.from({ length: 181 }, (_, k) => pt(k * 2, i * 15, rad + 0.005)),
      0x4486a5,
      0.26,
    )
  const hubs: [number, number][] = [
    [37, 55],
    [13, 52],
    [-0.1, 51],
    [55, 25],
    [103, 1],
    [77, 28],
    [139, 35],
    [-74, 40],
    [18, -34],
    [-46, -23],
    [116, 39],
    [28, 41],
    [8, 50],
    [75, 55],
    [101, 56],
    [2, 48],
    [31, 30],
  ]
  const glow = new T.MeshBasicMaterial({ color: 0xd7f9ff })
  const marker = new T.Matrix4(),
    position = new T.Vector3()
  const nodes = new T.InstancedMesh(new T.SphereGeometry(0.041, 10, 8), glow, hubs.length)
  hubs.forEach(([lon, lat], i) => nodes.setMatrixAt(i, marker.makeTranslation(pt(lon, lat, rad + 0.017))))
  b.add(nodes)
  for (let [i, j] of [
    [0, 3],
    [0, 2],
    [0, 4],
    [0, 6],
    [1, 8],
    [4, 3],
    [5, 11],
    [4, 6],
    [5, 10],
    [3, 8],
    [2, 7],
    [9, 15],
    [0, 14],
    [1, 13],
    [15, 11],
    [7, 0],
    [12, 16],
    [2, 5],
    [0, 11],
    [3, 10],
    [10, 14],
    [4, 8],
  ]) {
    const u = pt(...hubs[i]),
      v = pt(...hubs[j]),
      height = u.distanceTo(v) * 0.174
    const path = Array.from({ length: 75 }, (_, n) => {
      let k = n / 74
      return u
        .clone()
        .lerp(v, k)
        .normalize()
        .multiplyScalar(rad + 0.015 + height * Math.sin(pi * k))
    })
    const curve = new T.CatmullRomCurve3(path)
    line(b, path, 0x79d7ff, 0.79)
    travellers.push(curve)
  }
  for (let i = 0; i < 3; i++) {
    const ring = new T.Group()
    a.add(ring)
    ring.rotation.set(1.24 + 0.07 * i, 0.2 * i, -0.3)
    line(
      ring,
      Array.from(
        { length: 200 },
        (_, k) =>
          new T.Vector3(
            Math.cos((k / 199) * TAU) * (3.48 + i * 0.13),
            Math.sin((k / 199) * TAU) * (3.48 + i * 0.13),
            0,
          ),
      ),
      0x9bbacd,
      0.35,
    )
  }

  batches.forEach((lines) => {
    lines.geometry.setFromPoints(lines.userData.vertices)
    delete lines.userData.vertices
  })
  const packets = new T.InstancedMesh(new T.SphereGeometry(0.031, 8, 6), glow, travellers.length)
  packets.instanceMatrix.setUsage(T.DynamicDrawUsage)
  packets.frustumCulled = false
  b.add(packets)
  const renderer = new T.WebGLRenderer({ canvas: context.canvas, context, alpha: true, antialias: true })

  const canvas = renderer.domElement
  host.append(canvas)
  let paused = initialPause,
    far = false,
    visible = false,
    needsResize = true,
    frame = 0,
    last = 0,
    elapsed = 0,
    zoom = 0,
    angle = 0,
    velocity = 0,
    movedAt = 0,
    drag: number | undefined
  function draw(now: number) {
    frame = 0
    if (!visible || document.hidden) return
    // Resizing clears the WebGL buffer. Do it only when the frame will be painted.
    const resizing = needsResize
    if (resizing) {
      const w = host.clientWidth,
        h = host.clientHeight
      if (!w || !h) return
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setDrawingBufferSize(w, h, Math.min(window.devicePixelRatio, 1.5, Math.sqrt(770000 / (w * h))))
      needsResize = false
    }
    const dt = Math.min(0.06, (now - last) / 1000)
    const interacting = drag !== undefined || Math.abs(velocity) > 0.02 || Math.abs(zoom - Number(far)) > 0.01
    if (!resizing && !paused && !interacting && dt < 1 / 35) {
      schedule()
      return
    }
    last = now
    if (!paused && drag === undefined) {
      elapsed += dt
      angle += velocity * dt
      velocity *= Math.exp(-dt * 7)
    }
    zoom = paused ? Number(far) : zoom + (Number(far) - zoom) * (1 - Math.exp(-dt * 5))
    a.rotation.set(0.2, 0.1, -0.28)
    b.rotation.y = -0.71 + angle - elapsed * 0.055
    b.rotation.x = 0.45
    a.scale.setScalar(Math.min(1, camera.aspect * 0.875) * (1.005 - 0.185 * zoom))
    travellers.forEach((curve, i) => {
      curve.getPoint((elapsed * (0.13 + (i % 4) * 0.048) + i * 0.282) % 1, position)
      packets.setMatrixAt(i, marker.makeTranslation(position))
    })
    packets.instanceMatrix.needsUpdate = true
    renderer.render(scene, camera)
    if (!paused) schedule()
  }
  function schedule() {
    if (!frame && visible && !document.hidden) frame = requestAnimationFrame(draw)
  }
  const resize = new ResizeObserver(() => {
    needsResize = true
    schedule()
  })
  const watch = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    schedule()
  })
  watch.observe(host)
  resize.observe(host)
  document.addEventListener('visibilitychange', schedule)
  canvas.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return
    drag = e.clientX
    velocity = 0
    movedAt = e.timeStamp
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onlostpointercapture = () => {
    if (paused || performance.now() - movedAt > 75) velocity = 0
    drag = undefined
  }
  canvas.onpointermove = (e) => {
    if (e.isPrimary && drag !== undefined) {
      const delta = (e.clientX - drag) * Math.min(0.014, 6 / host.clientWidth)
      const speed = (delta * 1000) / Math.max(8, e.timeStamp - movedAt)
      velocity = paused ? 0 : Math.max(-3, Math.min(3, velocity * 0.45 + speed * 0.55))
      movedAt = e.timeStamp
      angle += delta
      drag = e.clientX
      schedule()
    }
  }
  return {
    pause(on: boolean) {
      paused = on
      velocity = 0
      schedule()
    },
    distance(on: boolean) {
      far = on
      schedule()
    },
    dispose() {
      watch.disconnect()
      resize.disconnect()
      document.removeEventListener('visibilitychange', schedule)
      cancelAnimationFrame(frame)
      const resources = new Set<T.BufferGeometry | T.Material>()
      scene.traverse((obj) => {
        if (obj instanceof T.Mesh || obj instanceof T.Points || obj instanceof T.Line) {
          resources.add(obj.geometry)
          resources.add(obj.material)
        }
      })
      for (const resource of resources) resource.dispose()
      nodes.dispose()
      packets.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
