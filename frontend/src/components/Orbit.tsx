import { memo, useEffect, useRef, useState } from 'react'
import { MoveHorizontal, Pause, Play, ZoomIn, ZoomOut } from 'lucide-react'
import { tr } from '../locale'
import type { mountOrbit } from './orbitScene'
import './Orbit.css'

export default memo(function Orbit() {
  const host = useRef<HTMLDivElement>(null)
  const controller = useRef<ReturnType<typeof mountOrbit> | null>(null)
  const [ready, setReady] = useState(false)
  const [paused, setPaused] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [far, setFar] = useState(false)
  useEffect(() => {
    const el = host.current!
    let live = true
    const reduce = matchMedia('(prefers-reduced-motion: reduce)')
    const onMotion = () => {
      setPaused(reduce.matches)
      controller.current?.pause(reduce.matches)
    }
    reduce.addEventListener('change', onMotion)
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      const context = document
        .createElement('canvas')
        .getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'default' })
      if (!context) return
      Promise.all([import('./orbitScene'), import('./orbitMap')])
        .then(([{ mountOrbit }, { landMask }]) => {
          if (!live) return
          controller.current = mountOrbit(el, reduce.matches, landMask(), context)
          setReady(true)
        })
        .catch(() => {
          if (live) setReady(false)
        })
    })
    observer.observe(el)
    return () => {
      live = false
      observer.disconnect()
      reduce.removeEventListener('change', onMotion)
      controller.current?.dispose()
      controller.current = null
    }
  }, [])
  const playback = paused
    ? tr('Запустить вращение', 'Start rotation')
    : tr('Остановить вращение', 'Pause rotation')
  return (
    <div className="orbit">
      <div ref={host} className="orbit-stage" aria-hidden="true">
        {!ready && (
          <svg viewBox="-200 -200 400 400" fill="none" stroke="currentColor">
            <g transform="rotate(-18)" strokeWidth="0.9">
              <circle r="137" />
              {[26, 57, 84, 108, 124, 134].map((rx) => (
                <ellipse key={rx} rx={rx} ry="137" opacity=".6" strokeDasharray="1 3" />
              ))}
              {[-120, -100, -80, -60, -40, -20, 0, 20, 40, 60, 80, 100, 120].map((y) => (
                <ellipse key={y} rx={Math.sqrt(137 ** 2 - y ** 2)} ry="10" cy={y} opacity=".45" />
              ))}
              <ellipse rx="186" ry="49" />
              <ellipse rx="174" ry="66" transform="rotate(58)" />
              <circle cx="186" r="4" fill="currentColor" />
              <circle cy="-49" r="3" fill="currentColor" />
            </g>
          </svg>
        )}
      </div>
      {ready && (
        <div className="orbit-actions row">
          <small className="row">
            <MoveHorizontal />
            {tr('Потяните, чтобы повернуть', 'Drag to rotate')}
          </small>
          <button
            className="ghost"
            onClick={() => {
              controller.current?.distance(!far)
              setFar(!far)
            }}
          >
            {far ? <ZoomIn /> : <ZoomOut />}
            {far ? tr('Приблизить', 'Zoom in') : tr('Отдалить', 'Zoom out')}
          </button>
          <button
            className="icon ghost"
            aria-label={playback}
            title={playback}
            onClick={() => {
              controller.current?.pause(!paused)
              setPaused(!paused)
            }}
          >
            {paused ? <Play /> : <Pause />}
          </button>
        </div>
      )}
    </div>
  )
})
