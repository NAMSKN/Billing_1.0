export function downloadFile(filename: string, content: string, mimeType = 'application/json') {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8;` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function toCsvLine(cells: (string | number | boolean | null | undefined)[]): string {
  return cells
    .map((c) => {
      const s = String(c ?? '').replace(/"/g, '""');
      return `"${s}"`;
    })
    .join(',');
}
