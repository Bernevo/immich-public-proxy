// 360° photo spheres in the lightbox. A sphere slide is an html slide with an
// empty container; Photo Sphere Viewer is mounted into it while the slide is
// current and destroyed when it isn't, so at most one WebGL context is alive.
// The viewer bundle (~630 KB) is only fetched the first time a sphere opens.

import type { GalleryItem } from '../shared/types.js'
import { state } from './state.js'

type LightboxInstance = any // eslint-disable-line @typescript-eslint/no-explicit-any
type PswpInstance = any // eslint-disable-line @typescript-eslint/no-explicit-any
type SphereViewer = { destroy: () => void, addEventListener: (ev: string, cb: () => void) => void }

const PSV_BASE = '/share/static/photo-sphere-viewer/'
// Stopped at the slide wrapper, after the viewer inside it has seen them, so a
// drag turns the view instead of PhotoSwipe swiping, zooming or closing.
const CAPTURED_EVENTS = ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'click', 'dblclick']

const viewers = new WeakMap<HTMLElement, SphereViewer>()
let psvModule: Promise<any> | null = null // eslint-disable-line @typescript-eslint/no-explicit-any

function escapeAttr (s: string): string {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function sphereSlide (item: GalleryItem, idx: number) {
  const src = item.sphereUrl || item.fullUrl || item.previewUrl
  return {
    html:
      '<div class="ipp-sphere" data-src="' + escapeAttr(src) + '">' +
      '<div class="ipp-sphere__viewer"></div>' +
      '<div class="ipp-sphere__hint">360° · drag to look around</div>' +
      '</div>',
    _ippIndex: idx,
    _ippSphere: true
  }
}

function loadViewer () {
  if (!psvModule) {
    if (!document.querySelector('link[data-ipp-psv]')) {
      const link = document.createElement('link')
      link.rel = 'stylesheet'
      link.href = PSV_BASE + 'photo-sphere-viewer.css'
      link.dataset.ippPsv = '1'
      document.head.appendChild(link)
    }
    // @ts-expect-error - runtime URL resolved by Express static
    psvModule = import('/share/static/photo-sphere-viewer/photo-sphere-viewer.esm.js') // eslint-disable-line import/no-absolute-path
    psvModule.catch(() => { psvModule = null })
  }
  return psvModule
}

function sphereWrap (content: { element?: HTMLElement }): HTMLElement | null {
  const el = content.element
  if (!el) return null
  return el.classList.contains('ipp-sphere') ? el : el.querySelector<HTMLElement>('.ipp-sphere')
}

function mountSphere (content: { element?: HTMLElement, slide?: { isActive: boolean } }) {
  const wrap = sphereWrap(content)
  if (!wrap || viewers.has(wrap)) return
  if (!wrap.dataset.ippBound) {
    wrap.dataset.ippBound = '1'
    CAPTURED_EVENTS.forEach(type => wrap.addEventListener(type, e => e.stopPropagation()))
  }
  const container = wrap.querySelector<HTMLElement>('.ipp-sphere__viewer')
  const src = wrap.dataset.src
  if (!container || !src) return

  loadViewer().then(({ Viewer, GyroscopePlugin }) => {
    // The visitor may have moved on while the bundle downloaded
    if (!content.slide?.isActive || viewers.has(wrap) || !wrap.isConnected) return
    // Desktop browsers report orientation support too, so the "move your
    // phone" control is limited to touch screens
    const touch = window.matchMedia('(pointer: coarse)').matches
    const viewer: SphereViewer = new Viewer({
      container,
      panorama: src,
      navbar: touch ? ['zoom', 'gyroscope'] : ['zoom'],
      plugins: touch ? [GyroscopePlugin] : [],
      mousewheelCtrlKey: false,
      touchmoveTwoFingers: false,
      defaultZoomLvl: 30,
      loadingTxt: '',
      lang: { gyroscope: 'Look around by moving your phone' }
    })
    viewers.set(wrap, viewer)
    const hint = wrap.querySelector<HTMLElement>('.ipp-sphere__hint')
    const hideHint = () => hint?.classList.add('ipp-sphere__hint--hidden')
    viewer.addEventListener('position-updated', hideHint)
    setTimeout(hideHint, 6000)
  }).catch((err: unknown) => {
    console.error('Photo sphere viewer failed to load', err)
    wrap.classList.add('ipp-sphere--failed')
  })
}

function unmountSphere (content: { element?: HTMLElement }) {
  const wrap = sphereWrap(content)
  const viewer = wrap && viewers.get(wrap)
  if (!wrap || !viewer) return
  viewers.delete(wrap)
  viewer.destroy()
  const container = wrap.querySelector<HTMLElement>('.ipp-sphere__viewer')
  if (container) container.innerHTML = ''
}

function isSphereContent (content: { data?: { _ippSphere?: boolean } }): boolean {
  return !!content?.data?._ippSphere
}

/** Swap in a sphere slide for an album item that its lazy detail revealed as one. */
export function upgradeToSphere (pswp: PswpInstance, index: number) {
  const item = state.items[index]
  const dataSource = pswp?.options?.dataSource
  if (!item?.sphere || !Array.isArray(dataSource) || dataSource[index]?._ippSphere) return
  dataSource[index] = sphereSlide(item, index)
  pswp.refreshSlideContent(index)
}

export function registerPhotoSpheres (lightbox: LightboxInstance) {
  // A swipe turns the sphere, so the arrows are the only way past it: the
  // class keeps them visible on touch screens and with mobileArrows off.
  const markActive = () => {
    const pswp = lightbox.pswp
    pswp?.element?.classList.toggle('ipp-sphere-active', !!state.items[pswp.currIndex]?.sphere)
  }
  lightbox.on('firstUpdate', markActive)
  lightbox.on('change', markActive)
  lightbox.on('contentActivate', ({ content }: { content: any }) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    markActive()
    if (!isSphereContent(content)) return
    // PhotoSwipe can attach html content after activation (e.g. after the
    // opening animation), so wait briefly for it to be in the DOM.
    let tries = 0
    const attempt = () => {
      if (!content.slide?.isActive) return
      if (sphereWrap(content)?.isConnected) {
        mountSphere(content)
      } else if (tries++ < 40) {
        setTimeout(attempt, 50)
      }
    }
    attempt()
  })
  lightbox.on('contentDeactivate', ({ content }: { content: any }) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (isSphereContent(content)) unmountSphere(content)
  })
  lightbox.on('contentDestroy', ({ content }: { content: any }) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (isSphereContent(content)) unmountSphere(content)
  })
  lightbox.on('close', () => {
    document.querySelectorAll<HTMLElement>('.ipp-sphere').forEach(wrap => unmountSphere({ element: wrap }))
  })
}
