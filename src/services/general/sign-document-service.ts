import * as FileSystem from 'expo-file-system/legacy';
import { z } from 'zod';

import {
  PagedSignDocumentSchema,
  SignDocumentItemSchema,
  SignDocumentManifestSchema,
  SignDocumentReceiptSchema,
  type SignDocumentItem,
  type SignDocumentManifest,
  type SignDocumentReceipt,
} from '@/contracts/general/sign-document';
import { API_URL, api } from '@/lib/api';
import { getAccessToken } from '@/sync/config';

const wrapResponse = <T extends z.ZodTypeAny>(schema: T) =>
  z.object({
    Succeeded: z.boolean().optional(),
    Message: z.string().nullish(),
    Data: schema,
  });

const cacheDir = () => `${FileSystem.cacheDirectory ?? ''}nova-sign/`;

async function ensureCacheDir(): Promise<string> {
  const dir = cacheDir();
  const info = await FileSystem.getInfoAsync(dir);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  }
  return dir;
}

export const signDocumentService = {
  async listMine(
    scope: 'pending' | 'history',
    page = 1,
    pageSize = 20,
    searchText = '',
  ): Promise<{ items: SignDocumentItem[]; total: number }> {
    const { data } = await api.post('/GenSignDocument/MyPending', {
      Page: page,
      PageSize: pageSize,
      SearchText: searchText,
      Filter: { Scope: scope },
    });
    const parsed = wrapResponse(PagedSignDocumentSchema).parse(data);
    return {
      items: parsed.Data.Data,
      total: parsed.Data.TotalRecords,
    };
  },

  async getByGuid(guid: string): Promise<SignDocumentItem> {
    const { data } = await api.get(`/GenSignDocument/${guid}`);
    return wrapResponse(SignDocumentItemSchema).parse(data).Data;
  },

  async getManifest(guid: string): Promise<SignDocumentManifest> {
    const { data } = await api.get(`/GenSignDocument/${guid}/Manifest`);
    return wrapResponse(SignDocumentManifestSchema).parse(data).Data;
  },

  async downloadTurnPdf(guid: string, turnGuid: string): Promise<string> {
    const dir = await ensureCacheDir();
    const token = await getAccessToken();
    const targetUri = `${dir}input-${turnGuid}.pdf`;
    const result = await FileSystem.downloadAsync(
      `${API_URL}/GenSignDocument/${guid}/Content`,
      targetUri,
      {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          'X-Nova-Client': 'nova-app',
          'X-Client-Platform': 'native',
        },
      },
    );
    if (result.status < 200 || result.status >= 300) {
      await FileSystem.deleteAsync(targetUri, { idempotent: true });
      throw new Error(
        `No se pudo descargar el PDF del documento (HTTP ${result.status}).`,
      );
    }
    return result.uri;
  },

  async signedOutputPath(turnGuid: string): Promise<string> {
    const dir = await ensureCacheDir();
    return `${dir}signed-${turnGuid}.pdf`;
  },

  async hasPendingUpload(turnGuid: string): Promise<string | null> {
    const path = await this.signedOutputPath(turnGuid);
    const info = await FileSystem.getInfoAsync(path);
    return info.exists && (info.size ?? 0) > 0 ? path : null;
  },

  async uploadSignedPdf(
    guid: string,
    turnGuid: string,
    signedFileUri: string,
  ): Promise<SignDocumentReceipt> {
    const token = await getAccessToken();
    const response = await FileSystem.uploadAsync(
      `${API_URL}/GenSignDocument/${guid}/Complete`,
      signedFileUri,
      {
        httpMethod: 'POST',
        uploadType: FileSystem.FileSystemUploadType.MULTIPART,
        fieldName: 'file',
        mimeType: 'application/pdf',
        headers: {
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          'X-Nova-Client': 'nova-app',
          'X-Client-Platform': 'native',
        },
      },
    );

    const parsedJson = response.body ? JSON.parse(response.body) : null;
    if (response.status < 200 || response.status >= 300) {
      const serverMsg =
        typeof parsedJson?.Message === 'string' && parsedJson.Message
          ? parsedJson.Message
          : `Error al entregar PDF firmado (HTTP ${response.status}).`;
      throw new Error(serverMsg);
    }

    const receipt = wrapResponse(SignDocumentReceiptSchema).parse(parsedJson)
      .Data;

    // Clean up local temporary PDFs after server confirms receipt
    const dir = cacheDir();
    await FileSystem.deleteAsync(`${dir}input-${turnGuid}.pdf`, {
      idempotent: true,
    });
    await FileSystem.deleteAsync(`${dir}signed-${turnGuid}.pdf`, {
      idempotent: true,
    });

    return receipt;
  },

  async reject(guid: string, reason: string): Promise<SignDocumentItem> {
    const { data } = await api.post(`/GenSignDocument/${guid}/Reject`, {
      Reason: reason.trim(),
    });
    return wrapResponse(SignDocumentItemSchema).parse(data).Data;
  },
};
