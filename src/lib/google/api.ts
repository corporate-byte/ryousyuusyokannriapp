import "server-only";

// Google Drive / Sheets の REST API を薄く包む（drive.file スコープ＝アプリが作ったファイルだけ触れる）

async function gfetch<T>(token: string, url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Google API ${res.status}: ${text.slice(0, 300)}`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  sha256Checksum?: string;
  webViewLink?: string;
  trashed?: boolean;
  parents?: string[];
  imageMediaMetadata?: { width?: number; height?: number };
};

export function createFolder(token: string, name: string, parent?: string) {
  return gfetch<DriveFile>(token, "https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink", {
    method: "POST",
    body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", parents: parent ? [parent] : undefined }),
  });
}

export function getFile(token: string, fileId: string) {
  return gfetch<DriveFile>(
    token,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,sha256Checksum,webViewLink,trashed,parents,imageMediaMetadata(width,height)`,
  );
}

export async function createSpreadsheet(token: string, title: string, folderId: string, tabs: string[]) {
  const ss = await gfetch<{ spreadsheetId: string; spreadsheetUrl: string }>(
    token, "https://sheets.googleapis.com/v4/spreadsheets",
    {
      method: "POST",
      body: JSON.stringify({
        properties: { title, locale: "ja_JP", timeZone: "Asia/Tokyo" },
        sheets: tabs.map((t, i) => ({ properties: { title: t, index: i, gridProperties: { frozenRowCount: 1 } } })),
      }),
    },
  );
  // 作ったスプレッドシートを領収書フォルダへ移す
  await gfetch(token,
    `https://www.googleapis.com/drive/v3/files/${ss.spreadsheetId}?addParents=${folderId}&removeParents=root&fields=id`,
    { method: "PATCH", body: "{}" });
  return ss;
}

export async function getSheetTitles(token: string, spreadsheetId: string) {
  const r = await gfetch<{ sheets: { properties: { sheetId: number; title: string } }[] }>(
    token, `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties(sheetId,title)`);
  return r.sheets.map((s) => s.properties);
}

export function batchUpdate(token: string, spreadsheetId: string, requests: unknown[]) {
  return gfetch(token, `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
    method: "POST", body: JSON.stringify({ requests }),
  });
}

export function clearRanges(token: string, spreadsheetId: string, ranges: string[]) {
  return gfetch(token, `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchClear`, {
    method: "POST", body: JSON.stringify({ ranges }),
  });
}

export function writeValues(token: string, spreadsheetId: string, data: { range: string; values: unknown[][] }[]) {
  return gfetch(token, `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`, {
    method: "POST", body: JSON.stringify({ valueInputOption: "USER_ENTERED", data }),
  });
}
