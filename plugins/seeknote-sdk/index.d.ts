export type Precision = 'INT8' | 'FP16' | 'FP32';
export interface Source { kind: 'pdf' | 'doc' | 'docx' | 'pptx' | 'xlsx' | string; page?: number; slide?: number; paragraph?: number; table?: number; row?: number; sheet?: string; range?: string; warning?: string }
export interface Section { sectionPath: string[]; text: string; source?: Source }
export interface RawFile { fileName: string; bytes: Uint8Array | ArrayBuffer }
export type FileInput = File | RawFile;
export interface PluginError { code: string; message: string }
export interface Progress { stage: string; jobId?: string; fileName?: string; spaceId?: string; precision?: Precision; fileIndex?: number; fileCount?: number; chunks?: number; processed?: number; saved?: number; loaded?: number; total?: number; resource?: string; modelEvent?: string; documentId?: string; error?: PluginError }
export interface DocumentInfo { documentId: string; spaceId: string; fileName: string; addedAt: number; chunks: number; warnings: string[] }
export type ImportResult = ({ ok: true; precision: Precision } & DocumentInfo) | { ok: false; fileName: string; spaceId: string; precision: Precision; jobId: string; error: PluginError };
export interface SearchHit { spaceId: string; documentId: string; chunkId: string; fileName: string; sectionPath: string[]; source?: Source; text: string; start: number; end: number; score: number }
export interface Connector { id: string; apiVersion: 1; extensions: string[]; extract(input: RawFile): Promise<{ sections: Section[] }> | { sections: Section[] } }
export interface Embedder { countTokens(text: string): number; encode(text: string): Promise<ArrayLike<number>>; dispose?(): Promise<void> | void }
export interface Options { precision?: Precision; assetBaseURL?: string | URL; modelBaseURL?: string | URL; wasmBaseURL?: string | URL; docEndpoint?: string | URL; docParser?(input: RawFile): Promise<{ sections: Section[] }>; onProgress?(event: Progress): void; embedder?(input: { precision: Precision; onProgress(event: Progress): void }): Promise<Embedder> | Embedder }
export interface SeekNotePlugin {
  supportedFormats(): string[];
  registerConnector(connector: Connector): this;
  parse(file: FileInput): Promise<Section[]>;
  importFiles(input: { files: Iterable<FileInput>; spaceId?: string; precision?: Precision; onProgress?(event: Progress): void }): Promise<ImportResult[]>;
  search(input: { query: string; spaceId?: string; precision?: Precision; limit?: number }): Promise<SearchHit[]>;
  listDocuments(input?: { spaceId?: string; precision?: Precision }): DocumentInfo[];
  removeDocument(input: { documentId: string; spaceId?: string; precision?: Precision }): void;
  deleteSpace(spaceId: string): void;
  dispose(): Promise<void>;
}
export class KnowledgeError extends Error { code: string; constructor(code: string, message: string, options?: ErrorOptions) }
export const apiVersion: 1;
export function createSeekNote(options?: Options): SeekNotePlugin;
