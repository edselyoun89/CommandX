import { feature } from 'topojson-client'
import type { Topology } from 'topojson-specification'
import { geoEquirectangular, geoPath } from 'd3-geo'
import map from 'world-atlas/land-110m.json'

export function landMask() {
  // Sample a land mask once, then rotate the point cloud entirely on the GPU.
  const cv = document.createElement('canvas')
  cv.width = 1600
  cv.height = 800
  const ctx = cv.getContext('2d', { willReadFrequently: true })!
  ctx.beginPath()
  geoPath(
    geoEquirectangular()
      .scale(800 / Math.PI)
      .translate([800, 400]),
    ctx,
  )(feature(map as unknown as Topology, 'land'))
  ctx.fill()
  return ctx.getImageData(0, 0, 1600, 800).data
}
