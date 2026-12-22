export interface DriveUploadItem {
  name: string;
  content: string;
  existingFileId?: string;
}

export interface ExistingDriveFileMatch {
  id: string;
  name: string;
}

export interface DriveExportResult {
  folderId: string;
  folderUrl: string;
  uploadedFiles: Array<{
    id: string;
    name: string;
    webViewLink: string;
    updatedExisting: boolean;
  }>;
}

const DEFAULT_DRIVE_FOLDER_NAME = 'Hearth & Crust Exports';

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function extractDriveFolderId(urlOrId: string | null | undefined): string | null {
  if (!urlOrId) return null;
  const trimmed = urlOrId.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'drive.google.com'
    ) {
      const match = parsed.pathname.match(/\/folders\/([a-zA-Z0-9_-]+)/);
      if (match?.[1]) return match[1];
    }
  } catch {
    // Ignore non-URL strings
  }
  return null;
}

async function driveJsonFetch<T>(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(
      res.status === 401 || res.status === 403
        ? 'Google Drive permission expired or missing. Please reconnect Google Drive.'
        : `Google Drive request failed (${res.status}). ${errText.slice(0, 120)}`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return (await res.json()) as T;
}

export async function ensureDriveExportFolder(
  accessToken: string,
  preferredFolderUrl?: string | null
): Promise<{ folderId: string; folderUrl: string }> {
  const preferredId = extractDriveFolderId(preferredFolderUrl);
  if (preferredId) {
    try {
      const folder = await driveJsonFetch<{
        id: string;
        mimeType?: string;
        trashed?: boolean;
        webViewLink?: string;
      }>(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
          preferredId
        )}?fields=id,mimeType,trashed,webViewLink`,
        accessToken
      );
      if (
        folder.id &&
        folder.mimeType === 'application/vnd.google-apps.folder' &&
        !folder.trashed
      ) {
        return {
          folderId: folder.id,
          folderUrl:
            folder.webViewLink && folder.webViewLink.startsWith('https://')
              ? folder.webViewLink
              : `https://drive.google.com/drive/folders/${folder.id}`,
        };
      }
    } catch {
      // With drive.file scope, folders created outside the app aren't accessible; fall back to app folder
    }
  }

  const query = `mimeType='application/vnd.google-apps.folder' and name='${escapeDriveQueryValue(
    DEFAULT_DRIVE_FOLDER_NAME
  )}' and trashed=false`;
  const listRes = await driveJsonFetch<{
    files?: Array<{ id: string; webViewLink?: string }>;
  }>(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
      query
    )}&fields=files(id,webViewLink)&pageSize=5`,
    accessToken
  );

  const existing = listRes.files?.[0];
  if (existing?.id) {
    return {
      folderId: existing.id,
      folderUrl:
        existing.webViewLink && existing.webViewLink.startsWith('https://')
          ? existing.webViewLink
          : `https://drive.google.com/drive/folders/${existing.id}`,
    };
  }

  const created = await driveJsonFetch<{ id: string; webViewLink?: string }>(
    'https://www.googleapis.com/drive/v3/files?fields=id,webViewLink',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: DEFAULT_DRIVE_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );

  return {
    folderId: created.id,
    folderUrl:
      created.webViewLink && created.webViewLink.startsWith('https://')
        ? created.webViewLink
        : `https://drive.google.com/drive/folders/${created.id}`,
  };
}

export async function findExistingDriveFiles(
  accessToken: string,
  folderId: string,
  filenames: string[]
): Promise<ExistingDriveFileMatch[]> {
  if (filenames.length === 0) return [];
  const nameClauses = filenames
    .map((name) => `name='${escapeDriveQueryValue(name)}'`)
    .join(' or ');
  const query = `'${escapeDriveQueryValue(
    folderId
  )}' in parents and (${nameClauses}) and trashed=false`;

  const res = await driveJsonFetch<{
    files?: Array<{ id: string; name: string }>;
  }>(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
      query
    )}&fields=files(id,name)&pageSize=10`,
    accessToken
  );

  return res.files ?? [];
}

function buildMultipartCsvBody(
  boundary: string,
  metadata: Record<string, unknown>,
  csvContent: string
): string {
  return [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: text/csv; charset=UTF-8',
    '',
    csvContent,
    `--${boundary}--`,
  ].join('\r\n');
}

export async function uploadCsvFilesToDrive(
  accessToken: string,
  folderId: string,
  folderUrl: string,
  items: DriveUploadItem[]
): Promise<DriveExportResult> {
  const uploadedFiles: DriveExportResult['uploadedFiles'] = [];

  for (const item of items) {
    const boundary = `crust_export_${Math.random().toString(36).slice(2, 12)}`;
    const isUpdate = Boolean(item.existingFileId);
    const metadata = isUpdate
      ? { name: item.name, mimeType: 'text/csv' }
      : { name: item.name, mimeType: 'text/csv', parents: [folderId] };

    const body = buildMultipartCsvBody(boundary, metadata, item.content);
    const endpoint = isUpdate
      ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
          item.existingFileId!
        )}?uploadType=multipart&fields=id,name,webViewLink`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink';

    const uploaded = await driveJsonFetch<{
      id: string;
      name: string;
      webViewLink?: string;
    }>(endpoint, accessToken, {
      method: isUpdate ? 'PATCH' : 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    });

    uploadedFiles.push({
      id: uploaded.id,
      name: uploaded.name,
      webViewLink:
        uploaded.webViewLink && uploaded.webViewLink.startsWith('https://')
          ? uploaded.webViewLink
          : folderUrl,
      updatedExisting: isUpdate,
    });
  }

  return {
    folderId,
    folderUrl,
    uploadedFiles,
  };
}
