import { DESKTOP_DOWNLOAD_MESSAGE, PUBLIC_SITE_LABEL, servedFromTheWeb } from '../../utils/buildTools'
import { PUBLIC_SITE_URL } from '../../utils/communityUpload'
import { EMBEDDED } from '../../utils/embedMode'
import { useUploadStore } from '../../state/upload/uploadStore'
import styles from './Upload.module.css'

/**
 * The Upload tab's first line wherever there are no build tools to start:
 * where to get the version that has them. An embedded demo never has any. The
 * hosted site has them only while the desktop version is running on the same
 * computer, so it says this until they answer. Nothing is drawn anywhere else.
 * The link opens a new tab, because the demo runs inside a frame on someone
 * else's page and nobody should lose their canvas to a download page.
 */
export default function DesktopDownloadNotice() {
  // `null` is "asked, and nothing answered"; `undefined` is still asking.
  const toolsOffline = useUploadStore((s) => s.helper === null)
  if (!EMBEDDED && !(toolsOffline && servedFromTheWeb())) return null
  return (
    <p className={styles.demoNotice} role="note">
      {DESKTOP_DOWNLOAD_MESSAGE}{' '}
      <a href={PUBLIC_SITE_URL} target="_blank" rel="noopener noreferrer">{PUBLIC_SITE_LABEL}</a>
    </p>
  )
}
