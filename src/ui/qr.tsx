import qrcode from 'qrcode-generator';

/** The dark squares of a QR code as one SVG path, with the quiet zone included in `size`. */
export function qrPath(text: string, quiet = 2) {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  const n = code.getModuleCount();
  let path = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (code.isDark(r, c)) path += `M${c + quiet} ${r + quiet}h1v1h-1z`;
  return { path, size: n + quiet * 2 };
}
export function Qr({ text, label }: { text: string; label: string }) {
  const { path, size } = qrPath(text);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <path d={path} fill="#172021" />
    </svg>
  );
}
