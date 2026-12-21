import { getForUser } from '@/lib/api';

export type ManagedFileKind = 'pdf' | 'xml' | 'cdr' | 'image';

export interface OpenManagedFileParams {
  fileId: number;
  userId: number;
  fileName: string;
  kind: ManagedFileKind;
}

export async function openManagedFileDocument({
  fileId,
  userId,
  fileName,
}: OpenManagedFileParams): Promise<void> {
  const response = await getForUser<Blob>(
    `/GenFiles/${fileId}/preview`,
    userId,
    { responseType: 'blob' },
  );
  const blob =
    response.data instanceof Blob ? response.data : new Blob([response.data]);
  const objectUrl = URL.createObjectURL(blob);
  const opened = window.open(objectUrl, '_blank', 'noopener,noreferrer');
  if (!opened) {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}
