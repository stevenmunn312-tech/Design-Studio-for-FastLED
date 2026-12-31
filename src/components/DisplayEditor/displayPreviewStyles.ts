import type { CSSProperties } from 'react'
import type { DisplayDocument, PlacedDisplayWidget } from '../../state/displays/displayDocument'
import { displayWidgetClip } from '../../state/displays/displayContainerClip'
import { displayAsset, displayAssetUrl } from '../../state/displays/displayAssets'
import { resolveDisplayThemeTokens, type DisplayBackgroundTokens } from '../../state/displays/displayTheme'
import { DISPLAY_CONTROL_TRACK_PX, type DisplayWidgetState } from '../../state/displays/displayRegistry'

/** `cover` keeps a picture's shape and fills the canvas with it, as a phone page
 * does; a panel's picture is made at the panel's own size. */
export function displayBackgroundStyle(background: DisplayBackgroundTokens, cover = false): CSSProperties {
  if (background.kind === 'gradient') {
    return {
      background: `linear-gradient(${background.direction === 'vertical' ? '180deg' : '90deg'}, ${background.startColor}, ${background.endColor})`,
    }
  }
  if (background.kind === 'image') {
    const asset = displayAsset(background.assetId)
    return asset
      ? {
        backgroundColor: background.fallbackColor,
        backgroundImage: `url("${displayAssetUrl(asset)}")`,
        backgroundSize: cover ? 'cover' : '100% 100%',
        ...(cover ? { backgroundPosition: 'center' } : {}),
        backgroundRepeat: 'no-repeat',
      }
      : { backgroundColor: background.fallbackColor }
  }
  return { background: background.color }
}

export function displayThemeVariables(document: DisplayDocument): CSSProperties {
  const tokens = resolveDisplayThemeTokens(document.theme)
  return {
    '--display-surface': document.theme.surfaceColor,
    '--display-text': document.theme.textColor,
    '--display-accent': document.theme.accentColor,
    '--display-warning': document.theme.warningColor,
    '--display-success': document.theme.successColor,
    '--display-inactive': document.theme.inactiveColor,
    '--display-disabled': document.theme.disabledColor,
    '--display-radius': `${tokens.cornerRadius}px`,
    '--display-border': `${tokens.borderWidth}px`,
    '--display-font-size': `${tokens.fontSize}px`,
    '--display-grid': `${document.gridSize}px`,
  } as CSSProperties
}

export function displayWidgetThemeVariables(
  theme: DisplayDocument['theme'], state: DisplayWidgetState,
): CSSProperties {
  const tokens = resolveDisplayThemeTokens(theme).states[state]
  return {
    '--widget-state-surface': tokens.surfaceColor,
    '--widget-state-text': tokens.textColor,
    '--widget-state-border': tokens.borderColor,
    '--widget-state-indicator': tokens.indicatorColor,
    '--widget-state-track': tokens.trackColor,
    '--widget-state-thumb': tokens.thumbColor,
    '--widget-state-opacity': tokens.opacity,
    '--widget-state-offset': `${tokens.pressedOffset}px`,
    '--widget-track-thickness': `${DISPLAY_CONTROL_TRACK_PX}px`,
  } as CSSProperties
}

/** A Container's child cut to the inside of its container's border (`displayWidgetClip`). */
export function displayWidgetClipStyle(document: DisplayDocument, widget: PlacedDisplayWidget): CSSProperties {
  const clip = displayWidgetClip(document, widget)
  return clip ? { clipPath: `inset(${clip.top}px ${clip.right}px ${clip.bottom}px ${clip.left}px)` } : {}
}
