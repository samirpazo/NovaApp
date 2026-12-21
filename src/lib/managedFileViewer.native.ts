import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { managedFilePreviewUrl } from '@/lib/fileService';
import type {
  ManagedFileKind,
  OpenManagedFileParams,
} from '@/lib/managedFileViewer';
import { getAccessToken } from '@/sync/config';

const TEMP_DIRECTORY = new Directory(Paths.cache, 'nova-app', 'files');

function metaFor(kind: ManagedFileKind): {
  ext: string;
  mimeType: string;
  uti: string;
} {
  switch (kind) {
    case 'pdf':
      return {
        ext: 'pdf',
        mimeType: 'application/pdf',
        uti: 'com.adobe.pdf',
      };
    case 'xml':
      return {
        ext: 'xml',
        mimeType: 'application/xml',
        uti: 'public.xml',
      };
    case 'cdr':
      return {
        ext: 'zip',
        mimeType: 'application/zip',
        uti: 'public.zip-archive',
      };
    case 'image':
      return {
        ext: 'png',
        mimeType: 'image/png',
        uti: 'public.image',
      };
  }
}

export async function openManagedFileDocument({
  fileId,
  fileName,
  kind,
}: OpenManagedFileParams): Promise<void> {
  const meta = metaFor(kind);
  const safeName = fileName.includes('.') ? fileName : `${fileName}.${meta.ext}`;
  TEMP_DIRECTORY.create({ intermediates: true, idempotent: true });

  const token = await getAccessToken();
  const headers: Record<string, string> = {
    'X-Nova-Client': 'nova-app',
    'X-Client-Platform': 'native',
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const destination = new File(TEMP_DIRECTORY, `file-${fileId}-${safeName}`);
  const downloaded = await File.downloadFileAsync(
    managedFilePreviewUrl(fileId),
    destination,
    { headers, idempotent: true },
  );

  await Sharing.shareAsync(downloaded.uri, {
    mimeType: meta.mimeType,
    UTI: meta.uti,
    dialogTitle: safeName,
  });
}
