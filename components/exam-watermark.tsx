/**
 * Faint diagonal "satbyusmon.com" watermark — over the exam's question area and on every page of the
 * downloadable test PDF, so screenshots and shared PDFs keep pointing to the site.
 *
 * Real DOM text (not a background picture): a thin, widely tracked Inter Light — the same file on every device,
 * printed into the PDF as crisp vector text and drawn by html2canvas on phones too. It never blocks clicks or
 * selection. The font file is a ~2 KB subset that only contains the letters of the domain (public/fonts, SIL OFL).
 */

export const WATERMARK_TEXT = 'satbyusmon.com'
export const WATERMARK_OPACITY = 0.085
export const WATERMARK_FONT = "'SATWatermark', 'Inter', 'Helvetica Neue', Arial, sans-serif"
export const WATERMARK_FONT_CSS =
  "@font-face{font-family:'SATWatermark';font-style:normal;font-weight:300;font-display:block;src:url(/fonts/inter-light-wm.woff2) format('woff2');}"

const ROWS = 14
const COLS = 6

export function ExamWatermark({
  opacity = WATERMARK_OPACITY,
  fontSize = 24,
  /** Gap between tiles, in px. */
  gapX = 150,
  gapY = 120,
  style,
}: {
  opacity?: number
  fontSize?: number
  gapX?: number
  gapY?: number
  style?: React.CSSProperties
}) {
  return (
    <div
      aria-hidden="true"
      data-watermark
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        zIndex: 10,
        ...style,
      }}
    >
      <style>{WATERMARK_FONT_CSS}</style>
      <div
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          width: COLS * (fontSize * 10 + gapX),
          transform: 'translate(-50%, -50%) rotate(-28deg)',
          display: 'flex',
          flexDirection: 'column',
          gap: gapY,
        }}
      >
        {Array.from({ length: ROWS }, (_, r) => (
          <div
            key={r}
            style={{
              display: 'flex',
              gap: gapX,
              whiteSpace: 'nowrap',
              // every other row shifted by half a tile: a brick pattern, no straight columns to crop along
              marginLeft: r % 2 ? (fontSize * 10 + gapX) / 2 : 0,
            }}
          >
            {Array.from({ length: COLS }, (_, c) => (
              <span
                key={c}
                style={{
                  fontFamily: WATERMARK_FONT,
                  fontWeight: 300,
                  fontSize,
                  lineHeight: 1,
                  letterSpacing: '0.14em',
                  color: `rgba(15, 26, 74, ${opacity})`,
                }}
              >
                {WATERMARK_TEXT}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
