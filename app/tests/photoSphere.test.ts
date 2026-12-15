import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AssetType, KeyType } from '@ipp/core'
import type { Asset, SharedLink } from '@ipp/core'
import type { Response } from 'express-serve-static-core'
import { gallery } from '../src/gallery/builder'
import { buildAssetMetadata } from '../src/gallery/metadata'
import { isPhotoSphere } from '../src/gallery/sizing'

/*
  360° photo spheres: equirectangular images are flagged `sphere` and given a
  `sphereUrl` (full size when the share allows downloads, else the preview),
  unless `ipp.photoSpheres` is off.
*/
const cfg: Record<string, unknown> = {}
vi.mock('@ipp/core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@ipp/core')>(),
  getConfigOption: (path: string, fallback?: unknown) => (path in cfg ? cfg[path] : fallback),
  getNumericConfigOption: (path: string, fallback: number) => (path in cfg ? Number(cfg[path]) : fallback)
}))

const ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'

function asset (overrides: Partial<Asset> = {}): Asset {
  return { id: ID, key: 'share-key', keyType: KeyType.key, type: AssetType.image, isTrashed: false, ...overrides }
}

function share (assets: Asset[], allowDownload = true): SharedLink {
  return { key: 'share-key', keyType: KeyType.key, type: 'INDIVIDUAL', assets, expiresAt: null, allowDownload }
}

async function renderPage (link: SharedLink, openItem?: number, standalone?: boolean) {
  let html = ''
  const res = {
    req: { protocol: 'https', headers: { host: 'example.com' } },
    header: () => {},
    send: (body: string) => { html = body }
  } as unknown as Response
  await gallery(res, link, openItem, standalone)
  const match = html.match(/<script type="application\/json" id="ipp-init">(.*?)<\/script>/s)
  if (!match) throw new Error('No init JSON block in the rendered gallery')
  return { html, init: JSON.parse(match[1]) }
}

async function renderItems (link: SharedLink) {
  return (await renderPage(link)).init.items as Array<Record<string, unknown>>
}

describe('isPhotoSphere', () => {
  it('detects equirectangular images from exif or the timeline bucket', () => {
    expect(isPhotoSphere(asset({ exifInfo: { projectionType: 'EQUIRECTANGULAR' } }))).toBe(true)
    expect(isPhotoSphere(asset({ projectionType: 'EQUIRECTANGULAR' }))).toBe(true)
    expect(isPhotoSphere(asset({ projectionType: 'equirectangular' }))).toBe(true)
  })

  it('ignores ordinary photos and videos', () => {
    expect(isPhotoSphere(asset())).toBe(false)
    expect(isPhotoSphere(asset({ exifInfo: { projectionType: null } }))).toBe(false)
    expect(isPhotoSphere(asset({ type: AssetType.video, projectionType: 'EQUIRECTANGULAR' }))).toBe(false)
  })
})

describe('sphere in the gallery init JSON', () => {
  beforeEach(() => {
    for (const key of Object.keys(cfg)) delete cfg[key]
  })

  it('flags spheres and loads them at full size when downloads are allowed', async () => {
    const [item] = await renderItems(share([asset({ projectionType: 'EQUIRECTANGULAR' })]))
    expect(item.sphere).toBe(true)
    expect(item.sphereUrl).toBe(`/share/photo/share-key/${ID}/fullsize`)
  })

  it('falls back to the preview when the share blocks downloads', async () => {
    const [item] = await renderItems(share([asset({ projectionType: 'EQUIRECTANGULAR' })], false))
    expect(item.sphere).toBe(true)
    expect(item.sphereUrl).toBe(item.previewUrl)
  })

  it('leaves ordinary photos alone', async () => {
    const [item] = await renderItems(share([asset()]))
    expect(item.sphere).toBeUndefined()
    expect(item.sphereUrl).toBeUndefined()
  })

  it('can be switched off with ipp.photoSpheres', async () => {
    cfg['ipp.photoSpheres'] = false
    const [item] = await renderItems(share([asset({ projectionType: 'EQUIRECTANGULAR' })]))
    expect(item.sphere).toBeUndefined()
  })

  it('marks a standalone sphere page for the client and the page styles', async () => {
    const { html, init } = await renderPage(share([asset({ projectionType: 'EQUIRECTANGULAR' })]), 1, true)
    expect(init.standalone).toBe(true)
    expect(init.openItem).toBe(1)
    expect(html).toContain('<html lang="en" class="ipp-standalone">')
    const normal = await renderPage(share([asset()]))
    expect(normal.init.standalone).toBeUndefined()
    expect(normal.html).not.toContain('ipp-standalone')
  })

  it('reports spheres in the lazy album metadata', () => {
    const link = share([asset()])
    expect(buildAssetMetadata(asset({ exifInfo: { projectionType: 'EQUIRECTANGULAR' } }), link).sphere).toBe(true)
    expect(buildAssetMetadata(asset(), link).sphere).toBeUndefined()
  })
})
