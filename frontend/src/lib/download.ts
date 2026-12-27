import api from '../services/api';

/** Save a file that the page has made or fetched. */
export function saveBlob(blob: Blob, fileName: string) {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

/** Fetch a file and save it. A plain link would not carry the sign-in token. */
export async function downloadFile(path: string, fileName: string) {
  const res = await api.get(path, { responseType: 'blob' });
  saveBlob(new Blob([res.data]), fileName);
}
