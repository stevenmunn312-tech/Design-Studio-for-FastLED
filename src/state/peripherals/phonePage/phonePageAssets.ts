import type { DisplayDocument } from '../../displays/displayDocument'
import { phoneDocumentControls } from '../../displays/phoneDocument'
import { drawPhonePage, type PhonePageArt } from './phonePageHtml'

/** The pack assets the generated page draws, each once, in the order it first draws them. */
export function phonePageAssetIds(document: DisplayDocument): string[] {
  const ids = new Set<string>()
  // The page's own drawing is asked, so the list cannot disagree with it.
  // A live item draws no image, so it needs no list of them.
  drawPhonePage(document, phoneDocumentControls(document), [], (assetId) => {
    if (typeof assetId !== 'string' || !assetId) return null
    ids.add(assetId)
    return 'none'
  })
  return [...ids]
}

/** Whether `art` holds every image the page draws. Without one the page is smaller than the board's. */
export function phonePageArtComplete(document: DisplayDocument, art: PhonePageArt | undefined): boolean {
  return phonePageAssetIds(document).every((id) => art !== undefined && Object.hasOwn(art, id))
}
